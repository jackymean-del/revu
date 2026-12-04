package people

import (
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"

	"github.com/gofiber/fiber/v3"
	"github.com/jackc/pgx/v5"
	"github.com/jackymean-del/revu/internal/api"
	"github.com/jackymean-del/revu/internal/audit"
	"github.com/jackymean-del/revu/internal/auth/policy"
	"github.com/jackymean-del/revu/internal/httpx"
	"github.com/jackymean-del/revu/internal/problem"
	"github.com/jackymean-del/revu/internal/records"
	"github.com/jackymean-del/revu/internal/tables"
	"github.com/jackymean-del/revu/internal/tenant"
	"github.com/xuri/excelize/v2"
)

// The staff workspace: a staff list in from a spreadsheet (checked first,
// then applied), out as a workbook, and many removed or restored at once.
// Administrators only.

const maxStaffRows = 2000

var staffHeadings = map[string][]string{
	"name":        {"name", "staff name", "full name", "teacher name", "employee name", "teacher", "staff"},
	"designation": {"designation", "role", "post", "position", "title", "job title"},
	"employeeNo":  {"employee number", "employee no", "emp no", "employee id", "emp id", "staff id", "staff number", "staff no", "employee code"},
	"email":       {"email", "email address", "e-mail", "mail"},
	"phone":       {"phone", "mobile", "phone number", "mobile number", "contact", "contact number"},
}

var staffOrder = []string{"name", "designation", "employeeNo", "email", "phone"}

type staffRecord struct {
	id, name, designation, employeeNo, email, phone string
}

func admin(c fiber.Ctx) error {
	actor, err := tenant.Teaching(c)
	if err != nil {
		return err
	}
	return policy.Check(actor, policy.StructureWrite, policy.Target{})
}

// importStaff reads a staff list. Each row matches someone already here by
// employee number, then email, then a name only one person has; a match
// is updated with what the row gives, anyone else is added. With
// apply=true the rows are written; otherwise nothing changes.
func importStaff(c fiber.Ctx) error {
	tx, err := tenant.Tx(c)
	if err != nil {
		return err
	}
	if err := admin(c); err != nil {
		return err
	}
	ctx := c.Context()
	fh, err := c.FormFile("file")
	if err != nil {
		return problem.Invalid(api.FieldError{Field: "file", Code: "required", Message: "Choose a .csv or .xlsx file."})
	}
	file, err := fh.Open()
	if err != nil {
		return err
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, 5<<20))
	if err != nil {
		return err
	}
	table, err := tables.Read(fh.Filename, data)
	if err != nil {
		return problem.Invalid(api.FieldError{Field: "file", Code: "format", Message: err.Error() + "."})
	}
	if len(table) == 0 {
		return problem.Invalid(api.FieldError{Field: "file", Code: "empty", Message: "The file is empty."})
	}
	accepts := map[string]string{}
	for field, list := range staffHeadings {
		for _, h := range list {
			accepts[tables.Norm(h)] = field
		}
	}
	col := map[string]int{}
	out := api.StaffImport{Columns: []string{}, UnknownColumns: []string{}, Problems: []api.StaffImportProblem{}}
	for i, h := range table[0] {
		field, ok := accepts[tables.Norm(h)]
		switch {
		case strings.TrimSpace(h) == "":
		case !ok:
			out.UnknownColumns = append(out.UnknownColumns, strings.TrimSpace(h))
		default:
			if _, taken := col[field]; !taken {
				col[field] = i
			}
		}
	}
	if _, ok := col["name"]; !ok {
		return problem.Invalid(api.FieldError{Field: "file", Code: "heading", Message: "The first row needs a heading for Name. Found: " + strings.Join(table[0], ", ") + "."})
	}
	for _, f := range staffOrder {
		if i, ok := col[f]; ok {
			out.Columns = append(out.Columns, strings.TrimSpace(table[0][i]))
		}
	}
	body := table[1:]
	if len(body) > maxStaffRows {
		return problem.New(http.StatusUnprocessableEntity, "import.too_large", fmt.Sprintf("This file has %d rows. Import up to %d at a time.", len(body), maxStaffRows))
	}

	// Everyone here now, to match against.
	rows, err := tx.Query(ctx, `SELECT id::text, name, coalesce(designation, ''), coalesce(employee_no, ''), coalesce(email, ''), coalesce(phone, '') FROM staff WHERE deleted_at IS NULL`)
	if err != nil {
		return err
	}
	have, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (s staffRecord, err error) {
		return s, r.Scan(&s.id, &s.name, &s.designation, &s.employeeNo, &s.email, &s.phone)
	})
	if err != nil {
		return err
	}
	byEmp, byEmail, byName := map[string]*staffRecord{}, map[string]*staffRecord{}, map[string][]*staffRecord{}
	for i := range have {
		s := &have[i]
		if s.employeeNo != "" {
			byEmp[strings.ToLower(s.employeeNo)] = s
		}
		if s.email != "" {
			byEmail[strings.ToLower(s.email)] = s
		}
		byName[strings.ToLower(s.name)] = append(byName[strings.ToLower(s.name)], s)
	}

	cell := func(r []string, field string) string {
		i, ok := col[field]
		if !ok || i >= len(r) {
			return ""
		}
		return strings.TrimSpace(r[i])
	}
	type change struct {
		id string // empty for someone new
		s  staffRecord
	}
	var writes []change
	seenEmp, seenEmail := map[string]int{}, map[string]int{}
	for n, r := range body {
		rowNo := n + 2
		s := staffRecord{name: cell(r, "name"), designation: cell(r, "designation"), employeeNo: cell(r, "employeeNo"), email: cell(r, "email"), phone: cell(r, "phone")}
		if s == (staffRecord{}) {
			continue
		}
		out.Rows++
		var why []string
		if s.name == "" {
			why = append(why, "name is empty")
		} else if len([]rune(s.name)) > 120 {
			why = append(why, "name is longer than 120 characters")
		}
		if s.email != "" && !emailShape.MatchString(s.email) {
			why = append(why, fmt.Sprintf("email %q is not an email address", s.email))
		}
		if s.phone != "" && !phoneShape.MatchString(s.phone) {
			why = append(why, fmt.Sprintf("phone %q is not a phone number", s.phone))
		}
		if len([]rune(s.employeeNo)) > 40 {
			why = append(why, "employee number is longer than 40 characters")
		}
		if len([]rune(s.designation)) > 80 {
			why = append(why, "designation is longer than 80 characters")
		}
		emp, mail := strings.ToLower(s.employeeNo), strings.ToLower(s.email)
		if emp != "" {
			if first, dup := seenEmp[emp]; dup {
				why = append(why, fmt.Sprintf("employee number %s is also on row %d", s.employeeNo, first))
			} else {
				seenEmp[emp] = rowNo
			}
		}
		if mail != "" {
			if first, dup := seenEmail[mail]; dup {
				why = append(why, fmt.Sprintf("email %s is also on row %d", s.email, first))
			} else {
				seenEmail[mail] = rowNo
			}
		}
		// Who this row is.
		var match *staffRecord
		switch {
		case emp != "" && byEmp[emp] != nil:
			match = byEmp[emp]
		case mail != "" && byEmail[mail] != nil:
			match = byEmail[mail]
		case emp == "" && mail == "" && len(byName[strings.ToLower(s.name)]) == 1:
			match = byName[strings.ToLower(s.name)][0]
		}
		if other := byEmail[mail]; mail != "" && other != nil && other != match {
			why = append(why, fmt.Sprintf("email %s belongs to %s", s.email, other.name))
		}
		if other := byEmp[emp]; emp != "" && other != nil && other != match {
			why = append(why, fmt.Sprintf("employee number %s belongs to %s", s.employeeNo, other.name))
		}
		if len(why) > 0 {
			out.Rejected++
			if len(out.Problems) < 200 {
				out.Problems = append(out.Problems, api.StaffImportProblem{Row: rowNo, Name: s.name, Reasons: why})
			}
			continue
		}
		if match == nil {
			out.Create++
			writes = append(writes, change{s: s})
			continue
		}
		// A match keeps what the row leaves blank.
		next := *match
		next.name = s.name
		for _, p := range []struct{ from, to *string }{{&s.designation, &next.designation}, {&s.employeeNo, &next.employeeNo}, {&s.email, &next.email}, {&s.phone, &next.phone}} {
			if *p.from != "" {
				*p.to = *p.from
			}
		}
		if next == *match {
			out.Unchanged++
			continue
		}
		out.Update++
		writes = append(writes, change{id: match.id, s: next})
	}

	if c.FormValue("apply") != "true" {
		return c.JSON(out)
	}
	if out.Create+out.Update == 0 {
		return problem.Invalid(api.FieldError{Field: "file", Code: "nothing", Message: "Nothing in this file would change."})
	}
	var b pgx.Batch
	for _, w := range writes {
		v := []any{w.s.name, nullIfEmpty(w.s.designation), nullIfEmpty(w.s.employeeNo), nullIfEmpty(w.s.email), nullIfEmpty(w.s.phone)}
		if w.id == "" {
			b.Queue(`INSERT INTO staff (org_id, name, designation, employee_no, email, phone) VALUES (app_org_id(), $1, $2, $3, $4, $5)`, v...)
		} else {
			b.Queue(`UPDATE staff SET name = $1, designation = $2, employee_no = $3, email = $4, phone = $5, updated_at = now() WHERE id = $6::uuid`, append(v, w.id)...)
		}
	}
	if err := tx.SendBatch(ctx, &b).Close(); err != nil {
		return err
	}
	if err := audit.Record(c, audit.Entry{Action: "import", Entity: "staff", After: map[string]any{"file": fh.Filename, "created": out.Create, "updated": out.Update}}); err != nil {
		return err
	}
	out.Applied = true
	return c.JSON(out)
}

// bulkStaff removes or restores many staff at once. Someone who still
// teaches is not removed; the answer says how many were left.
func bulkStaff(c fiber.Ctx) error {
	tx, err := tenant.Tx(c)
	if err != nil {
		return err
	}
	if err := admin(c); err != nil {
		return err
	}
	var in bulkIn
	if err := httpx.Decode(c, &in); err != nil {
		return err
	}
	if len(in.IDs) == 0 || len(in.IDs) > maxBulk {
		return problem.Invalid(api.FieldError{Field: "ids", Code: "invalid", Message: "Choose from 1 to 2000."})
	}
	for _, id := range in.IDs {
		if !records.UUIDShape.MatchString(id) {
			return problem.Invalid(api.FieldError{Field: "ids", Code: "unknown", Message: "Not an id."})
		}
	}
	slices.Sort(in.IDs)
	in.IDs = slices.Compact(in.IDs)
	ctx := c.Context()
	out := api.Changed{}
	switch in.Action {
	case "remove":
		tag, err := tx.Exec(ctx, `UPDATE staff s SET deleted_at = now(), updated_at = now() WHERE s.id = ANY($1::uuid[]) AND s.deleted_at IS NULL
			   AND NOT EXISTS (SELECT 1 FROM teaching_assignments a WHERE a.staff_id = s.id AND a.deleted_at IS NULL)`, in.IDs)
		if err != nil {
			return err
		}
		out.Changed = int(tag.RowsAffected())
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM staff WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`, in.IDs).Scan(&out.Skipped); err != nil {
			return err
		}
	case "restore":
		tag, err := tx.Exec(ctx, `UPDATE staff s SET deleted_at = NULL, updated_at = now() WHERE s.id = ANY($1::uuid[]) AND s.deleted_at IS NOT NULL
			   AND NOT EXISTS (SELECT 1 FROM staff o WHERE o.deleted_at IS NULL AND o.id <> s.id
			                   AND ((o.email IS NOT NULL AND lower(o.email) = lower(s.email)) OR (o.employee_no IS NOT NULL AND o.employee_no = s.employee_no)))`, in.IDs)
		if err != nil {
			return err
		}
		out.Changed = int(tag.RowsAffected())
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM staff WHERE id = ANY($1::uuid[]) AND deleted_at IS NOT NULL`, in.IDs).Scan(&out.Skipped); err != nil {
			return err
		}
	default:
		return problem.Invalid(api.FieldError{Field: "action", Code: "invalid", Message: "Use remove or restore."})
	}
	if err := audit.Record(c, audit.Entry{Action: "bulk_" + in.Action, Entity: "staff", After: map[string]int{"staff": len(in.IDs), "changed": out.Changed, "skipped": out.Skipped}}); err != nil {
		return err
	}
	return c.JSON(out)
}

// exportStaff writes everyone on the staff as a workbook, with whether they
// sign in and how many classes they teach.
func exportStaff(c fiber.Ctx) error {
	tx, err := tenant.Tx(c)
	if err != nil {
		return err
	}
	if err := admin(c); err != nil {
		return err
	}
	ctx := c.Context()
	removed := c.Query("includeRemoved") == "true"
	rows, err := tx.Query(ctx, `SELECT s.name, coalesce(s.designation, ''), coalesce(s.employee_no, ''), coalesce(s.email, ''), coalesce(s.phone, ''),
		       s.clerk_user_id IS NOT NULL, (SELECT count(*) FROM teaching_assignments a WHERE a.staff_id = s.id AND a.deleted_at IS NULL), s.deleted_at IS NOT NULL
		  FROM staff s WHERE $1 OR s.deleted_at IS NULL ORDER BY lower(s.name), s.id`, removed)
	if err != nil {
		return err
	}
	f := excelize.NewFile()
	defer f.Close()
	const sheet = "Staff"
	if err := f.SetSheetName("Sheet1", sheet); err != nil {
		return err
	}
	put := func(row int, values []any) {
		cell, _ := excelize.CoordinatesToCellName(1, row)
		_ = f.SetSheetRow(sheet, cell, &values)
	}
	head := []any{"Name", "Designation", "Employee number", "Email", "Phone", "Signs in", "Teaching assignments", "Status"}
	put(1, head)
	bold, _ := f.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: true}, Fill: excelize.Fill{Type: "pattern", Color: []string{"EDE9FF"}, Pattern: 1}})
	last, _ := excelize.CoordinatesToCellName(len(head), 1)
	_ = f.SetCellStyle(sheet, "A1", last, bold)
	n := 1
	for rows.Next() {
		var name, desig, emp, email, phone string
		var signs, gone bool
		var teaches int
		if err := rows.Scan(&name, &desig, &emp, &email, &phone, &signs, &teaches, &gone); err != nil {
			return err
		}
		n++
		put(n, []any{name, desig, emp, email, phone, yesNo(signs), teaches, map[bool]string{false: "Active", true: "Removed"}[gone]})
	}
	if err := rows.Err(); err != nil {
		return err
	}
	_ = f.SetPanes(sheet, &excelize.Panes{Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft"})
	_ = f.SetColWidth(sheet, "A", "A", 28)
	_ = f.SetColWidth(sheet, "D", "D", 28)
	buf, err := f.WriteToBuffer()
	if err != nil {
		return err
	}
	if err := audit.Record(c, audit.Entry{Action: "export", Entity: "staff", After: map[string]int{"staff": n - 1}}); err != nil {
		return err
	}
	c.Set(fiber.HeaderContentType, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	c.Set(fiber.HeaderContentDisposition, `attachment; filename="staff.xlsx"`)
	return c.Send(buf.Bytes())
}

// staffFacts are what the list shows beside each person: whether they sign
// in and how many teaching assignments they have.
func staffFacts(c fiber.Ctx) error {
	tx, err := tenant.Tx(c)
	if err != nil {
		return err
	}
	if err := admin(c); err != nil {
		return err
	}
	rows, err := tx.Query(c.Context(), `SELECT s.id::text, s.clerk_user_id IS NOT NULL,
		       (SELECT count(*) FROM teaching_assignments a WHERE a.staff_id = s.id AND a.deleted_at IS NULL)
		  FROM staff s`)
	if err != nil {
		return err
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (f api.StaffFact, err error) {
		return f, r.Scan(&f.StaffId, &f.SignsIn, &f.Teaches)
	})
	if err != nil {
		return err
	}
	return c.JSON(nonNil(out))
}

func yesNo(b bool) string {
	if b {
		return "Yes"
	}
	return ""
}

