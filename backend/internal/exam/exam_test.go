package exam_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/jackymean-del/revu/internal/api"
	"github.com/jackymean-del/revu/internal/config"
	"github.com/jackymean-del/revu/internal/db/dbtest"
	"github.com/jackymean-del/revu/internal/server"
)

type headerAuth struct{}

func (headerAuth) UserID(c fiber.Ctx) (string, error) { return c.Get("X-Test-User"), nil }

type caller struct {
	t         *testing.T
	app       *fiber.App
	user, org string
}

func (c caller) do(method, path string, body any) (int, []byte) {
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
	return res.StatusCode, b
}

func (c caller) must(code int, method, path string, body, out any) {
	c.t.Helper()
	got, b := c.do(method, path, body)
	if got != code {
		c.t.Fatalf("%s %s: status %d, want %d: %s", method, path, got, code, b)
	}
	if out != nil {
		if err := json.Unmarshal(b, out); err != nil {
			c.t.Fatalf("%s %s: %v", method, path, err)
		}
	}
}

func (c caller) code(method, path string, body any) string {
	c.t.Helper()
	_, b := c.do(method, path, body)
	var p api.Problem
	_ = json.Unmarshal(b, &p)
	return p.Code
}

func TestExams(t *testing.T) {
	owner, appPool := dbtest.Open(t)
	a := dbtest.SeedOrg(t, owner, "Org A")
	b := dbtest.SeedOrg(t, owner, "Org B")
	app := server.New(config.Config{Version: "test"}, server.Deps{DB: appPool, Auth: headerAuth{}})
	ctx := context.Background()
	one := func(sql string, args ...any) string {
		t.Helper()
		var id string
		if err := owner.QueryRow(ctx, sql, args...).Scan(&id); err != nil {
			t.Fatalf("%v\n%s", err, sql)
		}
		return id
	}
	t.Cleanup(func() { _, _ = owner.Exec(ctx, `DELETE FROM memberships WHERE clerk_user_id = $1`, "omar-"+a.UserID) })
	omar := one(`INSERT INTO staff (org_id, name) VALUES ($1, 'Omar') RETURNING id`, a.ID)
	one(`INSERT INTO teaching_assignments (org_id, staff_id, section_id, subject_id) VALUES ($1, $2, $3, $4) RETURNING id`, a.ID, omar, a.SectionID, a.SubjectID)
	one(`INSERT INTO memberships (org_id, clerk_user_id, role, staff_id) VALUES ($1, $2, 'teacher', $3) RETURNING id`, a.ID, "omar-"+a.UserID, omar)
	admin, teacher, other := caller{t, app, a.UserID, a.ID}, caller{t, app, "omar-" + a.UserID, a.ID}, caller{t, app, b.UserID, b.ID}

	var ex api.Exam
	t.Run("an exam has a term, a name and a kind of the institution's own", func(t *testing.T) {
		if code := admin.code("POST", "/v1/exams", api.ExamInput{PeriodId: a.PeriodID, Name: "Unit test 1", Kind: "weekly", KindName: "Weekly test"}); code != "validation.failed" {
			t.Fatalf("a kind no scheme reads: %q", code)
		}
		if code := teacher.code("POST", "/v1/exams", api.ExamInput{PeriodId: a.PeriodID, Name: "Unit test 1", Kind: "periodic_test", KindName: "Weekly test"}); code != "auth.forbidden" {
			t.Fatalf("a teacher creating an exam: %q", code)
		}
		admin.must(201, "POST", "/v1/exams", api.ExamInput{PeriodId: a.PeriodID, Name: "Unit test 1", Kind: "periodic_test", KindName: "Weekly test"}, &ex)
		if ex.KindName != "Weekly test" || ex.Papers != 0 {
			t.Fatalf("created %+v", ex)
		}
	})

	var papers []api.SchedulePaper
	t.Run("a paper on the schedule is a draft for every section of the level", func(t *testing.T) {
		row := api.SchedulePaperInput{LevelId: a.LevelID, SubjectId: a.SubjectID, HeldOn: "2026-07-14", MaxMarks: "80"}
		if code := admin.code("PUT", "/v1/exams/"+ex.Id+"/schedule", api.ScheduleInput{Papers: []api.SchedulePaperInput{{LevelId: a.LevelID, SubjectId: a.SubjectID, MaxMarks: "0"}}}); code != "validation.failed" {
			t.Fatalf("total marks of 0: %q", code)
		}
		admin.must(200, "PUT", "/v1/exams/"+ex.Id+"/schedule", api.ScheduleInput{Papers: []api.SchedulePaperInput{row}}, &papers)
		if len(papers) != 1 || papers[0].Status != "draft" || papers[0].MaxMarks != "80" || papers[0].HeldOn != "2026-07-14" {
			t.Fatalf("schedule %+v", papers)
		}
		var as api.Assessment
		var list []api.Assessment
		admin.must(200, "GET", "/v1/assessments?examId="+ex.Id, nil, &list)
		if len(list) != 1 {
			t.Fatalf("papers listed: %d", len(list))
		}
		as = list[0]
		if as.Title != "Unit test 1" || as.Kind != "periodic_test" || as.ExamId != ex.Id || len(as.SectionIds) != 1 || as.SectionIds[0] != a.SectionID {
			t.Fatalf("paper %+v", as)
		}
		// Set again: the same paper takes the new day, total and plan.
		row.MaxMarks, row.HeldOn, row.MarksPlan = "50", "2026-07-15", "sections"
		admin.must(200, "PUT", "/v1/exams/"+ex.Id+"/schedule", api.ScheduleInput{Papers: []api.SchedulePaperInput{row}}, &papers)
		if len(papers) != 1 || papers[0].MaxMarks != "50" || papers[0].MarksPlan != "sections" || papers[0].AssessmentId != as.Id {
			t.Fatalf("set again %+v", papers)
		}
		var exams []api.Exam
		admin.must(200, "GET", "/v1/exams", nil, &exams)
		if len(exams) != 2 { // the seeded Half yearly and this one
			t.Fatalf("exams: %d", len(exams))
		}
		for _, e := range exams {
			if e.Id == ex.Id && (e.Papers != 1 || e.Drafts != 1) {
				t.Fatalf("counts %+v", e)
			}
		}
	})

	t.Run("a draft is published one by one or all at once, by those who lead", func(t *testing.T) {
		id := papers[0].AssessmentId
		if code := teacher.code("POST", "/v1/assessments/"+id+"/publish", nil); code != "auth.forbidden" {
			t.Fatalf("a teacher publishing: %q", code)
		}
		var ch api.Changed
		admin.must(200, "POST", "/v1/assessments/"+id+"/publish", nil, &ch)
		if ch.Changed != 1 {
			t.Fatalf("published %d", ch.Changed)
		}
		if code := admin.code("POST", "/v1/assessments/"+id+"/publish", nil); code != "assessment.status" {
			t.Fatalf("published twice: %q", code)
		}
		admin.must(200, "POST", "/v1/exams/"+ex.Id+"/publish", nil, &ch)
		if ch.Changed != 0 {
			t.Fatalf("nothing left to publish, yet %d", ch.Changed)
		}
		admin.must(200, "GET", "/v1/exams/"+ex.Id+"/schedule", nil, &papers)
		if papers[0].Status != "open" {
			t.Fatalf("status %q", papers[0].Status)
		}
	})

	t.Run("a new name reaches the papers; an exam with papers stays", func(t *testing.T) {
		admin.must(200, "PUT", "/v1/exams/"+ex.Id, api.ExamInput{PeriodId: a.PeriodID, Name: "Unit test I", Kind: "periodic_test", KindName: "Weekly test"}, nil)
		var list []api.Assessment
		admin.must(200, "GET", "/v1/assessments?examId="+ex.Id, nil, &list)
		if list[0].Title != "Unit test I" {
			t.Fatalf("title %q", list[0].Title)
		}
		if code := admin.code("DELETE", "/v1/exams/"+ex.Id, nil); code == "" {
			t.Fatal("removed an exam with papers")
		}
	})

	t.Run("another organisation sees none of it", func(t *testing.T) {
		var exams []api.Exam
		other.must(200, "GET", "/v1/exams", nil, &exams)
		for _, e := range exams {
			if e.Id == ex.Id {
				t.Fatal("org B sees org A's exam")
			}
		}
		if code := other.code("GET", "/v1/exams/"+ex.Id+"/schedule", nil); code != "exam.not_found" {
			t.Fatalf("org B reading the schedule: %q", code)
		}
	})

	t.Run("the choice overview counts every section and elective for leaders", func(t *testing.T) {
		var ov api.ChoiceOverview
		admin.must(200, "GET", "/v1/subject-choices/overview?yearId="+a.YearID, nil, &ov)
		var students, hindi int
		for _, s := range ov.Sections {
			if s.SectionId == a.SectionID {
				students = s.Students
			}
		}
		for _, x := range ov.Taking {
			if x.SectionId == a.SectionID {
				hindi += x.Students
			}
		}
		if students < 1 || hindi != 1 {
			t.Fatalf("overview %+v", ov)
		}
		if code := teacher.code("GET", "/v1/subject-choices/overview?yearId="+a.YearID, nil); code != "auth.forbidden" {
			t.Fatalf("a teacher reading the overview: %q", code)
		}
	})
}
