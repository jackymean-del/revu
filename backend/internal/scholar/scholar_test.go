package scholar_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/jackymean-del/revu/internal/config"
	"github.com/jackymean-del/revu/internal/db/dbtest"
	"github.com/jackymean-del/revu/internal/scholar"
	"github.com/jackymean-del/revu/internal/server"
)

type headerAuth struct{}

func (headerAuth) UserID(c fiber.Ctx) (string, error) { return c.Get("X-Test-User"), nil }

type caller struct {
	t         *testing.T
	app       *fiber.App
	user, org string
}

func (c caller) raw(method, path string, body any) (int, []byte, string) {
	c.t.Helper()
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Test-User", c.user)
	req.Header.Set("X-Org-Id", c.org)
	res, err := c.app.Test(req, fiber.TestConfig{Timeout: 0})
	if err != nil {
		c.t.Fatal(err)
	}
	b, _ := io.ReadAll(res.Body)
	return res.StatusCode, b, res.Header.Get("Content-Type")
}

func (c caller) json(code int, method, path string, body any, into any) {
	c.t.Helper()
	got, b, _ := c.raw(method, path, body)
	if got != code {
		c.t.Fatalf("%s %s: %d, want %d: %s", method, path, got, code, b)
	}
	if into != nil {
		if err := json.Unmarshal(b, into); err != nil {
			c.t.Fatalf("%s %s: %v", method, path, err)
		}
	}
}

// The tracker matches a hand working: each exam's percentage over every
// subject, last year's from that year's marks or as entered, the change,
// the cumulative average, and the counts; only those who may read a
// section's results see it.
func TestScholarTracker(t *testing.T) {
	owner, appPool := dbtest.Open(t)
	a := dbtest.SeedOrg(t, owner, "Org A")
	b := dbtest.SeedOrg(t, owner, "Org B")
	app := server.New(config.Config{Version: "test"}, server.Deps{DB: appPool, Auth: headerAuth{}})
	admin := caller{t, app, a.UserID, a.ID}
	other := caller{t, app, b.UserID, b.ID}
	ctx := context.Background()
	one := func(sql string, args ...any) string {
		t.Helper()
		var v string
		if err := owner.QueryRow(ctx, sql, args...).Scan(&v); err != nil {
			t.Fatalf("%v\n%s", err, sql)
		}
		return v
	}
	staff := one(`INSERT INTO staff (org_id, name) VALUES ($1, 'Tina') RETURNING id`, a.ID)
	one(`INSERT INTO memberships (org_id, clerk_user_id, role, staff_id) VALUES ($1, $2, 'teacher', $3) RETURNING id`, a.ID, "tina-"+a.UserID, staff)
	t.Cleanup(func() { _, _ = owner.Exec(ctx, `DELETE FROM memberships WHERE clerk_user_id = $1`, "tina-"+a.UserID) })
	teacher := caller{t, app, "tina-" + a.UserID, a.ID}

	// The seeded unit test is left out; Science joins Mathematics.
	one(`UPDATE assessments SET deleted_at = now() WHERE id = $1 RETURNING id`, a.AssessmentID)
	science := one(`INSERT INTO subjects (org_id, name) VALUES ($1, 'Science') RETURNING id`, a.ID)
	mina := one(`INSERT INTO students (org_id, admission_no, name) VALUES ($1, 'A-002', 'Mina Das') RETURNING id`, a.ID)
	one(`INSERT INTO enrolments (org_id, student_id, section_id, year_id, roll_no) VALUES ($1, $2, $3, $4, '2') RETURNING id`, a.ID, mina, a.SectionID, a.YearID)
	exam := func(year, period, level, subject, title, held string, max int, marks map[string]float64) {
		id := one(`INSERT INTO assessments (org_id, year_id, period_id, level_id, subject_id, title, entry_mode, held_on) VALUES ($1, $2, $3, $4, $5, $6, 'total', $7) RETURNING id`,
			a.ID, year, period, level, subject, title, held)
		part := one(`INSERT INTO assessment_parts (org_id, assessment_id, seq, name, max_marks) VALUES ($1, $2, 1, 'Total', $3) RETURNING id`, a.ID, id, max)
		for student, v := range marks {
			one(`INSERT INTO evidence (org_id, student_id, assessment_id, part_id, value, state, source) VALUES ($1, $2, $3, $4, $5, 'scored', 'grid') RETURNING id`, a.ID, student, id, part, v)
		}
	}
	// Last year, Ravi was in Grade 5: 50 of 50 and 48 of 50 in the annual exam, 98%.
	lastYear := one(`INSERT INTO academic_years (org_id, label, starts_on, ends_on) VALUES ($1, '2025-26', '2025-04-01', '2026-03-31') RETURNING id`, a.ID)
	lastTerm := one(`INSERT INTO periods (org_id, year_id, name, seq, starts_on, ends_on) VALUES ($1, $2, 'Term 2', 2, '2025-10-01', '2026-03-31') RETURNING id`, a.ID, lastYear)
	grade5 := one(`INSERT INTO levels (org_id, name, seq) VALUES ($1, 'Grade 5', 5) RETURNING id`, a.ID)
	sec5 := one(`INSERT INTO sections (org_id, branch_id, level_id, year_id, name) VALUES ($1, $2, $3, $4, 'A') RETURNING id`, a.ID, a.BranchID, grade5, lastYear)
	one(`INSERT INTO enrolments (org_id, student_id, section_id, year_id, roll_no) VALUES ($1, $2, $3, $4, '1') RETURNING id`, a.ID, a.StudentID, sec5, lastYear)
	exam(lastYear, lastTerm, grade5, a.SubjectID, "Annual", "2026-03-01", 50, map[string]float64{a.StudentID: 50})
	exam(lastYear, lastTerm, grade5, science, "Annual", "2026-03-02", 50, map[string]float64{a.StudentID: 48})
	// This year: the pre-mid term (Ravi 40/40 + 57/60 = 97%, Mina 30 + 50 = 80%), then
	// the mid-term (Ravi 36 + 54 = 90%; Mina absent from both), and an
	// annual exam not held yet.
	exam(a.YearID, a.PeriodID, a.LevelID, a.SubjectID, "Pre-mid term", "2026-05-10", 40, map[string]float64{a.StudentID: 40, mina: 30})
	exam(a.YearID, a.PeriodID, a.LevelID, science, "Pre-mid term", "2026-05-11", 60, map[string]float64{a.StudentID: 57, mina: 50})
	exam(a.YearID, a.PeriodID, a.LevelID, a.SubjectID, "Mid-term", "2026-09-10", 40, map[string]float64{a.StudentID: 36})
	exam(a.YearID, a.PeriodID, a.LevelID, science, "Mid-term", "2026-09-11", 60, map[string]float64{a.StudentID: 54})
	exam(a.YearID, a.PeriodID, a.LevelID, a.SubjectID, "Annual", "2027-03-01", 40, nil)
	q := "/v1/scholar/tracker?yearId=" + a.YearID + "&levelId=" + a.LevelID

	t.Run("hand-worked, with last year as entered", func(t *testing.T) {
		admin.t = t
		var tr scholar.Tracker
		admin.json(200, "GET", q, nil, &tr)
		if len(tr.Exams) != 3 || tr.Exams[0].Name != "Pre-mid term" || tr.Exams[1].Name != "Mid-term" || tr.Exams[2].Held || tr.Latest != 1 || tr.PreviousYear != "2025-26" || !tr.CanEdit {
			t.Fatalf("exams %+v latest %d previous %q", tr.Exams, tr.Latest, tr.PreviousYear)
		}
		if len(tr.Students) != 2 {
			t.Fatalf("students %+v", tr.Students)
		}
		r := tr.Students[0]
		// The seeded entry of 96.5 with Mathematics wins over revU's 98.
		if r.Name != "Ravi Kumar" || *r.Previous != 96.5 || r.PreviousFrom != "entered" || *r.Exams[0].Pct != 97 || r.Exams[0].Grade != "A+" || *r.Exams[1].Pct != 90 {
			t.Fatalf("ravi %+v", r)
		}
		if len(r.Exams[0].Perfect) != 1 || r.Exams[0].Perfect[0] != "Mathematics" || len(r.Exams[1].Perfect) != 0 {
			t.Fatalf("full marks in Mathematics in the pre-mid term only: %+v", r.Exams)
		}
		if *r.Average != 93.5 || *r.Change != -3 || r.Trend != "Declined" || r.Scholar || !r.Starred {
			t.Fatalf("average 93.5, down 3 on 96.5: %+v", r)
		}
		if *r.Cumulative[0] != 96.75 || *r.Cumulative[1] != 94.5 || r.Consistent != "Not retained" || r.Eligible != "" {
			t.Fatalf("cumulative 96.75 then 94.5, so not retained: %+v", r)
		}
		m := tr.Students[1]
		if *m.Exams[0].Pct != 80 || m.Exams[1].Pct != nil || m.Previous != nil || m.Consistent != "No data" || m.Starred {
			t.Fatalf("mina %+v", m)
		}
		if len(tr.Glance) != 3 || tr.Glance[0].Scholars != 1 || tr.Glance[0].Perfect != 1 {
			t.Fatalf("last year %+v", tr.Glance)
		}
		if g := tr.Glance[1]; g.Scholars != 1 || g.Consistent != 1 || g.Perfect != 1 || g.Both != 1 || g.Eligible != 1 {
			t.Fatalf("pre-mid term %+v", g)
		}
		if g := tr.Glance[2]; g.Scholars != 0 || g.Consistent != 0 || g.Eligible != 0 {
			t.Fatalf("mid-term %+v", g)
		}
		if len(tr.Toppers) != 1 || tr.Toppers[0].Name != "Ravi Kumar" {
			t.Fatalf("toppers %+v", tr.Toppers)
		}
	})

	t.Run("last year from revU once the entry is cleared, and a lower mark", func(t *testing.T) {
		admin.t = t
		admin.json(204, "PUT", "/v1/scholar/previous", map[string]any{"yearId": a.YearID, "entries": []map[string]any{{"studentId": a.StudentID, "pct": nil}}}, nil)
		admin.json(200, "PUT", "/v1/scholar/settings", scholar.Settings{Threshold: 93, Grades: []scholar.Grade{{Name: "Below", Min: 0}, {Name: "Good", Min: 85}}}, nil)
		admin.json(422, "PUT", "/v1/scholar/settings", scholar.Settings{Threshold: 93, Grades: []scholar.Grade{{Name: "Only", Min: 10}}}, nil)
		var tr scholar.Tracker
		admin.json(200, "GET", q+"&sectionId="+a.SectionID, nil, &tr)
		r := tr.Students[0]
		if *r.Previous != 98 || r.PreviousFrom != "revu" || len(r.PreviousPerfect) != 1 || r.PreviousPerfect[0] != "Mathematics" {
			t.Fatalf("98%% from last year's marks: %+v", r)
		}
		if !r.Scholar || r.Exams[1].Grade != "Good" || *r.Cumulative[1] != 95 || r.Consistent != "Consistent" || r.Eligible != "Consistent" {
			t.Fatalf("at 93%%, a consistent scholar: %+v", r)
		}
		admin.json(200, "PUT", "/v1/scholar/settings", scholar.Settings{Threshold: 95, Grades: []scholar.Grade{{Name: "D", Min: 0}, {Name: "A+", Min: 90}}}, nil)
	})

	t.Run("workbook", func(t *testing.T) {
		admin.t = t
		code, body, kind := admin.raw("GET", "/v1/scholar/tracker.xlsx?yearId="+a.YearID+"&levelId="+a.LevelID, nil)
		if code != 200 || kind != "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" || !bytes.HasPrefix(body, []byte("PK")) {
			t.Fatalf("workbook %d %s", code, kind)
		}
	})

	t.Run("who sees it", func(t *testing.T) {
		teacher.t, other.t, admin.t = t, t, t
		teacher.json(403, "GET", q, nil, nil)
		teacher.json(403, "PUT", "/v1/scholar/previous", map[string]any{"yearId": a.YearID, "entries": []map[string]any{{"studentId": mina, "pct": 90}}}, nil)
		other.json(404, "GET", q, nil, nil)
		admin.json(422, "GET", "/v1/scholar/tracker?yearId=x&levelId="+a.LevelID, nil, nil)
	})
}
