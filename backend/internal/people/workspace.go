package people

import (
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/gofiber/fiber/v3"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackymean-del/revu/internal/api"
	"github.com/jackymean-del/revu/internal/audit"
	"github.com/jackymean-del/revu/internal/auth/policy"
	"github.com/jackymean-del/revu/internal/httpx"
	"github.com/jackymean-del/revu/internal/problem"
	"github.com/jackymean-del/revu/internal/records"
	"github.com/jackymean-del/revu/internal/tenant"
	"github.com/jackymean-del/revu/internal/terminology"
	"github.com/xuri/excelize/v2"
)

// The students workspace: what an administrator does to many students at
// once (move them, mark them left or back, remove or restore them), roll
// numbers for a whole section, and the list as a workbook.

const maxBulk = 2000

type bulkIn struct {
	IDs       []string `json:"ids"`
	Action    string   `json:"action"` // move, status, remove, restore
	SectionID string   `json:"sectionId,omitempty"`
	Status    string   `json:"status,omitempty"`
}

// bulkStudents applies one action to the students chosen; administrators
// only. It answers with how many changed.
func bulkStudents(c fiber.Ctx) error {
	tx, err := tenant.Tx(c)
	if err != nil {
		return err
	}
	actor, err := tenant.Teaching(c)
	if err != nil {
		return err
	}
	if err := policy.Check(actor, policy.StructureWrite, policy.Target{}); err != nil {
		return err
	}
	var in bulkIn
	if err := httpx.Decode(c, &in); err != nil {
		return err
	}
	if len(in.IDs) == 0 || len(in.IDs) > maxBulk {
		return problem.Invalid(api.FieldError{Field: "ids", Code: "invalid", Message: "Choose from 1 to 2000 students."})
	}
	for _, id := range in.IDs {
		if !records.UUIDShape.MatchString(id) {
			return problem.Invalid(api.FieldError{Field: "ids", Code: "unknown", Message: "Not an id."})
		}
	}
	slices.Sort(in.IDs)
	in.IDs = slices.Compact(in.IDs)
	ctx := c.Context()
	var tag pgconn.CommandTag
	switch in.Action {
	case "move":
		if !records.UUIDShape.MatchString(in.SectionID) {
			return problem.Invalid(api.FieldError{Field: "sectionId", Code: "required", Message: "Choose where to move them."})
		}
		var year string
		err := tx.QueryRow(ctx, `SELECT year_id::text FROM sections WHERE id = $1::uuid AND deleted_at IS NULL`, in.SectionID).Scan(&year)
		if errors.Is(err, pgx.ErrNoRows) {
			return problem.Invalid(api.FieldError{Field: "sectionId", Code: "unknown", Message: "No such section."})
		}
		if err != nil {
			return err
		}
		// Within the section's year: those placed elsewhere move, keeping no
		// roll number from the old section; the rest are placed.
		moved, err := tx.Exec(ctx, `UPDATE enrolments SET section_id = $1::uuid, roll_no = NULL, updated_at = now()
			 WHERE student_id = ANY($2::uuid[]) AND year_id = $3::uuid AND deleted_at IS NULL AND section_id <> $1::uuid`, in.SectionID, in.IDs, year)
		if err != nil {
			return err
		}
		placed, err := tx.Exec(ctx, `INSERT INTO enrolments (org_id, student_id, section_id, year_id)
			SELECT app_org_id(), s.id, $1::uuid, $3::uuid FROM students s
			 WHERE s.id = ANY($2::uuid[]) AND s.deleted_at IS NULL
			   AND NOT EXISTS (SELECT 1 FROM enrolments e WHERE e.student_id = s.id AND e.year_id = $3::uuid AND e.deleted_at IS NULL)`, in.SectionID, in.IDs, year)
		if err != nil {
			return err
		}
		tag = pgconn.NewCommandTag("UPDATE " + strconv.FormatInt(moved.RowsAffected()+placed.RowsAffected(), 10))
	case "status":
		if in.Status != "active" && in.Status != "left" && in.Status != "graduated" {
			return problem.Invalid(api.FieldError{Field: "status", Code: "invalid", Message: "Use active, left or graduated."})
		}
		tag, err = tx.Exec(ctx, `UPDATE students SET status = $1, updated_at = now() WHERE id = ANY($2::uuid[]) AND deleted_at IS NULL AND status <> $1`, in.Status, in.IDs)
	case "remove":
		tag, err = tx.Exec(ctx, `UPDATE students SET deleted_at = now(), updated_at = now() WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`, in.IDs)
	case "restore":
		tag, err = tx.Exec(ctx, `UPDATE students SET deleted_at = NULL, updated_at = now() WHERE id = ANY($1::uuid[]) AND deleted_at IS NOT NULL`, in.IDs)
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			return problem.New(http.StatusConflict, "student.admission_taken", "Someone in use already has the admission number of one of these. Change theirs first, then restore.")
		}
	default:
		return problem.Invalid(api.FieldError{Field: "action", Code: "invalid", Message: "Use move, status, remove or restore."})
	}
	if err != nil {
		return err
	}
	if err := audit.Record(c, audit.Entry{Action: "bulk_" + in.Action, Entity: "students",
		After: map[string]any{"students": len(in.IDs), "changed": tag.RowsAffected(), "sectionId": in.SectionID, "status": in.Status}}); err != nil {
		return err
	}
	return c.JSON(map[string]int64{"changed": tag.RowsAffected()})
}

type rollIn struct {
	SectionID string `json:"sectionId"`
	Rolls     []struct {
		StudentID string `json:"studentId"`
		RollNo    string `json:"rollNo"`
	} `json:"rolls"`
}

// putRollNumbers sets the roll numbers of a section's students in one go;
// a blank one clears it. Two students cannot share one.
func putRollNumbers(c fiber.Ctx) error {
	tx, err := tenant.Tx(c)
	if err != nil {
		return err
	}
	var in rollIn
	if err := httpx.Decode(c, &in); err != nil {
		return err
	}
	if !records.UUIDShape.MatchString(in.SectionID) {
		return problem.Invalid(api.FieldError{Field: "sectionId", Code: "required", Message: "Choose the section."})
	}
	var branch string
	err = tx.QueryRow(c.Context(), `SELECT branch_id::text FROM sections WHERE id = $1::uuid AND deleted_at IS NULL`, in.SectionID).Scan(&branch)
	if errors.Is(err, pgx.ErrNoRows) {
		return problem.Invalid(api.FieldError{Field: "sectionId", Code: "unknown", Message: "No such section."})
	}
	if err != nil {
		return err
	}
	actor, err := tenant.Teaching(c)
	if err != nil {
		return err
	}
	if err := policy.Check(actor, policy.StructureWrite, policy.Target{BranchID: branch}); err != nil {
		return err
	}
	if len(in.Rolls) == 0 || len(in.Rolls) > 500 {
		return problem.Invalid(api.FieldError{Field: "rolls", Code: "invalid", Message: "Send from 1 to 500 roll numbers."})
	}
	seen := map[string]bool{}
	ids := make([]string, len(in.Rolls))
	rolls := make([]string, len(in.Rolls))
	for i, r := range in.Rolls {
		field := "rolls[" + strconv.Itoa(i) + "]"
		if !records.UUIDShape.MatchString(r.StudentID) {
			return problem.Invalid(api.FieldError{Field: field + ".studentId", Code: "unknown", Message: "Not an id."})
		}
		v := strings.TrimSpace(r.RollNo)
		if len(v) > 20 {
			return problem.Invalid(api.FieldError{Field: field + ".rollNo", Code: "invalid", Message: "Up to 20 characters."})
		}
		if v != "" && seen[strings.ToLower(v)] {
			return problem.Invalid(api.FieldError{Field: field + ".rollNo", Code: "duplicate", Message: "Roll number " + v + " is given twice."})
		}
		seen[strings.ToLower(v)] = true
		ids[i], rolls[i] = r.StudentID, v
	}
	tag, err := tx.Exec(c.Context(), `UPDATE enrolments e SET roll_no = nullif(x.roll, ''), updated_at = now()
		  FROM unnest($2::uuid[], $3::text[]) AS x(student, roll)
		 WHERE e.student_id = x.student AND e.section_id = $1::uuid AND e.deleted_at IS NULL AND coalesce(e.roll_no, '') <> x.roll`, in.SectionID, ids, rolls)
	if err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			return problem.New(http.StatusConflict, "enrolment.roll_taken", "Someone else in this section already has one of these roll numbers.")
		}
		return err
	}
	// No two in the section share one, counting those not sent.
	var clash string
	err = tx.QueryRow(c.Context(), `SELECT min(roll_no) FROM enrolments WHERE section_id = $1::uuid AND deleted_at IS NULL AND roll_no IS NOT NULL
		 GROUP BY lower(roll_no) HAVING count(*) > 1 LIMIT 1`, in.SectionID).Scan(&clash)
	if err == nil {
		return problem.New(http.StatusConflict, "enrolment.roll_taken", "Roll number "+clash+" would be shared by two in this section. Change the other one too.")
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if err := audit.Record(c, audit.Entry{Action: "roll_numbers", Entity: "enrolments", EntityID: in.SectionID, After: map[string]int64{"changed": tag.RowsAffected()}}); err != nil {
		return err
	}
	return c.JSON(map[string]int64{"changed": tag.RowsAffected()})
}

// exportStudents writes the students that match the list's filters as a
// workbook: every field, the class, the first contact and the family
// sign-in name. Fields kept to administrators go only to administrators.
func exportStudents(c fiber.Ctx) error {
	tx, err := tenant.Tx(c)
	if err != nil {
		return err
	}
	ctx := c.Context()
	where, args, err := studentFilter(c)
	if err != nil {
		return err
	}
	sql := studentColumns
	if len(where) > 0 {
		sql += ` WHERE ` + strings.Join(where, ` AND `)
	}
	sql += ` ORDER BY lower(s.name), s.id LIMIT 20000`
	rows, err := tx.Query(ctx, sql, args...)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, scanStudent)
	if err != nil {
		return err
	}
	actor, err := tenant.Teaching(c)
	if err != nil {
		return err
	}
	admin := policy.Decide(actor, policy.StructureWrite, policy.Target{}) != policy.None
	settings, err := loadFields(ctx, tx)
	if err != nil {
		return err
	}
	// Section names, and the institution's words for the headings.
	names := map[string]string{}
	var b pgx.Batch
	b.Queue(`SELECT s.id::text, l.name || ' ' || s.name FROM sections s JOIN levels l ON l.id = s.level_id`).Query(func(rows pgx.Rows) error {
		for rows.Next() {
			var id, n string
			if err := rows.Scan(&id, &n); err != nil {
				return err
			}
			names[id] = n
		}
		return rows.Err()
	})
	getWords := terminology.QueueWords(&b)
	if err := tx.SendBatch(ctx, &b).Close(); err != nil {
		return err
	}
	words := getWords()

	var extra []Field
	for _, f := range settings.Fields {
		if !f.Hidden && (admin || !f.AdminOnly) {
			extra = append(extra, f)
		}
	}
	head := []any{words("person.admission_no", 1), "Name", "Preferred name", "Date of birth", words("group.section", 1), words("person.roll_no", 1), "Status"}
	for _, f := range extra {
		head = append(head, f.Label)
	}
	head = append(head, words("person.guardian", 1), "Phone")
	if admin {
		head = append(head, "Family sign-in")
	}
	status := map[string]string{"active": "Active", "left": "Left", "graduated": "Completed"}

	f := excelize.NewFile()
	defer f.Close()
	sheet := words("person.student", 2)
	if len(sheet) > 31 || sheet == "" {
		sheet = "List"
	}
	if err := f.SetSheetName("Sheet1", sheet); err != nil {
		return err
	}
	bold, _ := f.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: true}, Fill: excelize.Fill{Type: "pattern", Color: []string{"EDE9FF"}, Pattern: 1}})
	put := func(row int, values []any) {
		cell, _ := excelize.CoordinatesToCellName(1, row)
		_ = f.SetSheetRow(sheet, cell, &values)
	}
	put(1, head)
	last, _ := excelize.CoordinatesToCellName(len(head), 1)
	_ = f.SetCellStyle(sheet, "A1", last, bold)
	for i, s := range items {
		sec, roll := "", ""
		if s.Placement != nil {
			sec, roll = names[s.Placement.SectionId], s.Placement.RollNo
		}
		st := status[string(s.Status)]
		if s.RemovedAt != "" {
			st = "Removed"
		}
		row := []any{s.AdmissionNo, s.Name, s.PreferredName, s.Dob, sec, roll, st}
		for _, x := range extra {
			row = append(row, s.Details[x.Key])
		}
		row = append(row, s.GuardianName, s.GuardianPhone)
		if admin {
			row = append(row, s.FamilyUsername)
		}
		put(i+2, row)
	}
	_ = f.SetPanes(sheet, &excelize.Panes{Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft"})
	_ = f.SetColWidth(sheet, "B", "B", 28)
	buf, err := f.WriteToBuffer()
	if err != nil {
		return err
	}
	if err := audit.Record(c, audit.Entry{Action: "export", Entity: "students", After: map[string]int{"students": len(items)}}); err != nil {
		return err
	}
	c.Set(fiber.HeaderContentType, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	c.Set(fiber.HeaderContentDisposition, `attachment; filename="students.xlsx"`)
	return c.Send(buf.Bytes())
}
