package people

import (
	"encoding/base64"
	"fmt"
	"slices"
	"strconv"
	"strings"

	"github.com/gofiber/fiber/v3"
	"github.com/jackc/pgx/v5"
	"github.com/jackymean-del/revu/internal/api"
	"github.com/jackymean-del/revu/internal/auth/policy"
	"github.com/jackymean-del/revu/internal/problem"
	"github.com/jackymean-del/revu/internal/records"
	"github.com/jackymean-del/revu/internal/tenant"
)

// The cursor is the last row's sort key: its lower-case name and id.
func encodeCursor(name, id string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(strings.ToLower(name) + "\x1f" + id))
}

func decodeCursor(c string) (string, string, bool) {
	b, err := base64.RawURLEncoding.DecodeString(c)
	if err != nil {
		return "", "", false
	}
	name, id, ok := strings.Cut(string(b), "\x1f")
	return name, id, ok && records.UUIDShape.MatchString(id)
}

func likePattern(q string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return "%" + r.Replace(q) + "%"
}

// studentFilter is the filters a list or an export asks for, as SQL over
// students s: search, section, class in a year, not placed in a year, and
// status. Removed students are left out unless asked for.
func studentFilter(c fiber.Ctx) (where []string, args []any, err error) {
	arg := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}
	id := func(field string) (string, error) {
		v := c.Query(field)
		if v != "" && !records.UUIDShape.MatchString(v) {
			return "", problem.Invalid(api.FieldError{Field: field, Code: "unknown", Message: "Not an id."})
		}
		return v, nil
	}
	if c.Query("includeRemoved") != "true" {
		where = append(where, "s.deleted_at IS NULL")
	}
	if q := strings.TrimSpace(c.Query("q")); q != "" {
		p := arg(likePattern(q))
		where = append(where, fmt.Sprintf("(s.name ILIKE %s OR s.admission_no ILIKE %s OR s.preferred_name ILIKE %s)", p, p, p))
	}
	section, err := id("sectionId")
	if err != nil {
		return nil, nil, err
	}
	level, err := id("levelId")
	if err != nil {
		return nil, nil, err
	}
	year, err := id("yearId")
	if err != nil {
		return nil, nil, err
	}
	if section != "" {
		where = append(where, fmt.Sprintf("EXISTS (SELECT 1 FROM enrolments x WHERE x.student_id = s.id AND x.section_id = %s::uuid AND x.deleted_at IS NULL)", arg(section)))
	}
	if level != "" {
		yearCheck := ""
		if year != "" {
			yearCheck = fmt.Sprintf(" AND x.year_id = %s::uuid", arg(year))
		}
		where = append(where, fmt.Sprintf("EXISTS (SELECT 1 FROM enrolments x JOIN sections y ON y.id = x.section_id WHERE x.student_id = s.id AND x.deleted_at IS NULL AND y.level_id = %s::uuid%s)", arg(level), yearCheck))
	}
	if c.Query("unplaced") == "true" {
		if year == "" {
			return nil, nil, problem.Invalid(api.FieldError{Field: "yearId", Code: "required", Message: "Choose the year to look for those not placed in."})
		}
		where = append(where, fmt.Sprintf("NOT EXISTS (SELECT 1 FROM enrolments x WHERE x.student_id = s.id AND x.year_id = %s::uuid AND x.deleted_at IS NULL)", arg(year)))
	}
	switch v := c.Query("status"); v {
	case "":
	case "active", "left", "graduated":
		where = append(where, "s.status = "+arg(v))
	case "removed":
		where = append(where, "s.deleted_at IS NOT NULL")
	default:
		return nil, nil, problem.Invalid(api.FieldError{Field: "status", Code: "unknown", Message: "Use active, left, graduated or removed."})
	}
	if c.Query("status") == "removed" {
		where = slices.DeleteFunc(where, func(w string) bool { return w == "s.deleted_at IS NULL" })
	}
	return where, args, nil
}

// studentColumns reads a student with their latest placement, first
// contact and family sign-in name.
const studentColumns = `
		SELECT s.id::text, s.admission_no, s.name, coalesce(s.preferred_name, ''), coalesce(s.dob::text, ''), s.status, s.details,
		       coalesce(to_char(s.deleted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), ''),
		       coalesce(p.id::text, ''), coalesce(p.section_id::text, ''), coalesce(p.year_id::text, ''), coalesce(p.roll_no, ''),
		       coalesce(g.name, ''), coalesce(g.phone, ''), coalesce(f.username, '')
		  FROM students s
		  LEFT JOIN LATERAL (
		    SELECT e.id, e.section_id, e.year_id, e.roll_no
		      FROM enrolments e JOIN academic_years y ON y.id = e.year_id
		     WHERE e.student_id = s.id AND e.deleted_at IS NULL
		     ORDER BY y.starts_on DESC LIMIT 1) p ON true
		  LEFT JOIN LATERAL (
		    SELECT name, phone FROM guardians WHERE student_id = s.id AND deleted_at IS NULL
		     ORDER BY is_primary DESC, created_at LIMIT 1) g ON true
		  LEFT JOIN family_accounts f ON f.student_id = s.id`

func scanStudent(r pgx.CollectableRow) (api.Student, error) {
	var s api.Student
	var p api.Placement
	err := r.Scan(&s.Id, &s.AdmissionNo, &s.Name, &s.PreferredName, &s.Dob, &s.Status, &s.Details, &s.RemovedAt, &p.EnrolmentId, &p.SectionId, &p.YearId, &p.RollNo,
		&s.GuardianName, &s.GuardianPhone, &s.FamilyUsername)
	if p.EnrolmentId != "" {
		s.Placement = &p
	}
	return s, err
}

// listStudents returns one page of students by name, each with where they
// are placed in the latest year they are enrolled; the first page also
// says how many match in all.
func listStudents(c fiber.Ctx) error {
	tx, err := tenant.Tx(c)
	if err != nil {
		return err
	}
	limit := 50
	if v := c.Query("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 200 {
			return problem.Invalid(api.FieldError{Field: "limit", Code: "range", Message: "Use 1 to 200."})
		}
		limit = n
	}
	where, args, err := studentFilter(c)
	if err != nil {
		return err
	}
	total := -1
	if c.Query("cursor") == "" {
		sql := `SELECT count(*) FROM students s`
		if len(where) > 0 {
			sql += ` WHERE ` + strings.Join(where, ` AND `)
		}
		if err := tx.QueryRow(c.Context(), sql, args...).Scan(&total); err != nil {
			return err
		}
	}
	if v := c.Query("cursor"); v != "" {
		name, id, ok := decodeCursor(v)
		if !ok {
			return problem.Invalid(api.FieldError{Field: "cursor", Code: "unknown", Message: "Start again from the first page."})
		}
		args = append(args, name, id)
		where = append(where, fmt.Sprintf("(lower(s.name), s.id) > ($%d, $%d::uuid)", len(args)-1, len(args)))
	}
	sql := studentColumns
	if len(where) > 0 {
		sql += ` WHERE ` + strings.Join(where, ` AND `)
	}
	sql += ` ORDER BY lower(s.name), s.id LIMIT ` + strconv.Itoa(limit+1)
	rows, err := tx.Query(c.Context(), sql, args...)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, scanStudent)
	if err != nil {
		return err
	}
	// Fields kept to administrators leave everyone else's copy.
	actor, err := tenant.Teaching(c)
	if err != nil {
		return err
	}
	admin := policy.Decide(actor, policy.StructureWrite, policy.Target{}) != policy.None
	for i := range items {
		if items[i].Details, err = visibleDetails(c.Context(), tx, actor, items[i].Details); err != nil {
			return err
		}
		if !admin {
			items[i].FamilyUsername = "" // the sign-in name stays with administrators
		}
	}
	page := api.StudentPage{Items: items}
	if total >= 0 {
		page.Total = total
	}
	if len(items) > limit {
		page.Items = items[:limit]
		last := page.Items[limit-1]
		page.NextCursor = encodeCursor(last.Name, last.Id)
	}
	if page.Items == nil {
		page.Items = []api.Student{}
	}
	return c.JSON(page)
}
