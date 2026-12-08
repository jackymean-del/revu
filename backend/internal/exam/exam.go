// Package exam serves exams: one name, such as Unit test 1, held in a term
// for many levels and subjects. Each paper of an exam is an assessment with
// its own day and total marks. Papers are set as drafts on the exam's
// schedule and published one by one, or all at once, when the institution
// is ready; only then can marks be entered and do they count in results.
package exam

import (
	"context"
	"net/http"
	"slices"
	"strings"

	"github.com/gofiber/fiber/v3"
	"github.com/jackc/pgx/v5"
	"github.com/jackymean-del/revu/internal/api"
	"github.com/jackymean-del/revu/internal/audit"
	"github.com/jackymean-del/revu/internal/auth/policy"
	"github.com/jackymean-del/revu/internal/evidence"
	"github.com/jackymean-del/revu/internal/httpx"
	"github.com/jackymean-del/revu/internal/problem"
	"github.com/jackymean-del/revu/internal/records"
	"github.com/jackymean-del/revu/internal/scheme"
	"github.com/jackymean-del/revu/internal/stale"
	"github.com/jackymean-del/revu/internal/tenant"
)

// Routes serves exams, their schedule and publishing.
func Routes(g fiber.Router) {
	exams.Routes(g)
	g.Get("/exams/:id/schedule", getSchedule)
	g.Put("/exams/:id/schedule", putSchedule)
	g.Post("/exams/:id/publish", publishExam)
	g.Post("/assessments/:id/publish", publishPaper)
}

var exams = records.Resource[api.Exam, api.ExamInput]{
	Path: "exams", Table: "exams", Audited: "exams",
	SelectList: `id::text, period_id::text, name, kind, kind_name,
		(SELECT count(*) FROM assessments a WHERE a.exam_id = exams.id AND a.deleted_at IS NULL)::int,
		(SELECT count(*) FROM assessments a WHERE a.exam_id = exams.id AND a.deleted_at IS NULL AND a.status = 'draft')::int`,
	Scan: func(r pgx.CollectableRow) (e api.Exam, err error) {
		return e, r.Scan(&e.Id, &e.PeriodId, &e.Name, &e.Kind, &e.KindName, &e.Papers, &e.Drafts, &e.RemovedAt)
	},
	Order:   `(SELECT seq FROM periods p WHERE p.id = period_id), created_at`,
	Filters: map[string]string{"periodId": "period_id"},
	Columns: []records.Column{{Name: "period_id", Cast: "::uuid"}, {Name: "name", Cast: ""}, {Name: "kind", Cast: ""}, {Name: "kind_name", Cast: ""}},
	Values:  func(in api.ExamInput) []any { return []any{in.PeriodId, in.Name, string(in.Kind), in.KindName} },
	Check: func(ctx context.Context, tx pgx.Tx, in *api.ExamInput) ([]api.FieldError, error) {
		var f records.Fields
		f.Text("name", &in.Name, 1, 80)
		f.Text("kindName", &in.KindName, 1, 40)
		if !slices.Contains(scheme.Kinds, string(in.Kind)) {
			f.Add("kind", "unknown", "Choose how it counts in results.")
		}
		if err := f.Live(ctx, tx, "periodId", "periods", in.PeriodId); err != nil {
			return nil, err
		}
		return f, nil
	},
	// A change of name or kind reaches every paper; papers stay in their term.
	BeforeWrite: func(ctx context.Context, tx pgx.Tx, in *api.ExamInput, id string) error {
		if id == "" {
			return nil
		}
		var moved bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM assessments WHERE exam_id = $1::uuid AND deleted_at IS NULL AND period_id <> $2::uuid)`, id, in.PeriodId).Scan(&moved); err != nil {
			return err
		}
		if moved {
			return problem.Invalid(api.FieldError{Field: "periodId", Code: "fixed", Message: "This exam has papers, so it stays in its term."})
		}
		_, err := tx.Exec(ctx, `UPDATE assessments SET title = $2, kind = $3, updated_at = now() WHERE exam_id = $1::uuid AND deleted_at IS NULL`, id, in.Name, string(in.Kind))
		return err
	},
	Dependants: []records.Dependant{{Table: "assessments", Column: "exam_id", Word: func(_ records.Words, n int) string {
		if n == 1 {
			return "paper"
		}
		return "papers"
	}}},
	Parents: []records.Parent{{Column: "period_id", Table: "periods", Word: func(w records.Words) string { return strings.ToLower(w("period.term", 1)) }}},
}

var errNotFound = problem.New(http.StatusNotFound, "exam.not_found", "No exam has this id.")

type examRow struct{ id, periodID, yearID, name, kind string }

func loadExam(ctx context.Context, tx pgx.Tx, id string) (examRow, error) {
	var e examRow
	if !records.UUIDShape.MatchString(id) {
		return e, errNotFound
	}
	err := tx.QueryRow(ctx, `SELECT e.id::text, e.period_id::text, p.year_id::text, e.name, e.kind FROM exams e JOIN periods p ON p.id = e.period_id
		WHERE e.id = $1::uuid AND e.deleted_at IS NULL`, id).Scan(&e.id, &e.periodID, &e.yearID, &e.name, &e.kind)
	if err == pgx.ErrNoRows {
		return e, errNotFound
	}
	return e, err
}

const scheduleSelect = `
	SELECT a.id::text, a.level_id::text, a.subject_id::text, coalesce(a.held_on::text, ''), a.status::text, a.entry_mode,
	       trim_scale(coalesce((SELECT sum(max_marks) FROM assessment_parts p WHERE p.assessment_id = a.id AND p.deleted_at IS NULL AND p.counts_in_total), 0))::text,
	       coalesce(a.marks_by, ''), coalesce(a.marks_plan, ''),
	       EXISTS (SELECT 1 FROM papers pp WHERE pp.assessment_id = a.id AND pp.status = 'final'),
	       EXISTS (SELECT 1 FROM evidence ev WHERE ev.assessment_id = a.id AND ev.state <> 'pending')
	  FROM assessments a
	  LEFT JOIN levels l ON l.id = a.level_id
	  LEFT JOIN subjects s ON s.id = a.subject_id
	 WHERE a.exam_id = $1::uuid AND a.deleted_at IS NULL
	 ORDER BY a.held_on NULLS LAST, l.seq, lower(s.name)`

func schedule(ctx context.Context, tx pgx.Tx, examID string) ([]api.SchedulePaper, error) {
	rows, err := tx.Query(ctx, scheduleSelect, examID)
	if err != nil {
		return nil, err
	}
	list, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (p api.SchedulePaper, err error) {
		return p, r.Scan(&p.AssessmentId, &p.LevelId, &p.SubjectId, &p.HeldOn, &p.Status, &p.EntryMode, &p.MaxMarks, &p.MarksBy, &p.MarksPlan, &p.PaperFinal, &p.Marked)
	})
	if list == nil {
		list = []api.SchedulePaper{}
	}
	return list, err
}

func getSchedule(c fiber.Ctx) error {
	tx, err := tenant.Tx(c)
	if err != nil {
		return err
	}
	e, err := loadExam(c.Context(), tx, c.Params("id"))
	if err != nil {
		return err
	}
	list, err := schedule(c.Context(), tx, e.id)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

// sectionsOf are the live sections of a level in a year, each with its branch.
func sectionsOf(ctx context.Context, tx pgx.Tx, levelID, yearID string) (ids, branches []string, err error) {
	rows, err := tx.Query(ctx, `SELECT id::text, branch_id::text FROM sections WHERE level_id = $1::uuid AND year_id = $2::uuid AND deleted_at IS NULL ORDER BY id`, levelID, yearID)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id, b string
		if err := rows.Scan(&id, &b); err != nil {
			return nil, nil, err
		}
		ids, branches = append(ids, id), append(branches, b)
	}
	return ids, branches, rows.Err()
}

// mayAll checks an action for the subject in every section given.
func mayAll(a policy.Actor, act policy.Action, subjectID string, sections, branches []string) error {
	for i, s := range sections {
		if err := policy.Check(a, act, policy.Target{BranchID: branches[i], SectionID: s, SubjectID: subjectID}); err != nil {
			return err
		}
	}
	return nil
}

var plans = []string{"questions", "bits", "sections", "total"}

// putSchedule sets papers of the exam: a new level and subject becomes a
// draft paper for every section of the level; one already there takes the
// new day, total marks and how marks will be entered. Papers left out stay.
func putSchedule(c fiber.Ctx) error {
	tx, err := tenant.Tx(c)
	if err != nil {
		return err
	}
	ctx := c.Context()
	e, err := loadExam(ctx, tx, c.Params("id"))
	if err != nil {
		return err
	}
	var in api.ScheduleInput
	if err := httpx.Decode(c, &in); err != nil {
		return err
	}
	if len(in.Papers) > 500 {
		return problem.Invalid(api.FieldError{Field: "papers", Code: "length", Message: "Set at most 500 papers at once."})
	}
	a, err := tenant.Teaching(c)
	if err != nil {
		return err
	}
	m, _ := tenant.MemberFrom(c)
	for i, p := range in.Papers {
		var f records.Fields
		if err := f.Live(ctx, tx, "levelId", "levels", p.LevelId); err != nil {
			return err
		}
		if err := f.Live(ctx, tx, "subjectId", "subjects", p.SubjectId); err != nil {
			return err
		}
		if !evidence.Decimal.MatchString(p.MaxMarks) || evidence.Hundredths(p.MaxMarks) == 0 {
			f.Add("maxMarks", "decimal", "Use total marks above 0, with up to 2 decimals.")
		}
		if p.MarksPlan != "" && !slices.Contains(plans, string(p.MarksPlan)) {
			f.Add("marksPlan", "unknown", "Choose by question, by section or the total only.")
		}
		if len(f) > 0 {
			for j := range f {
				f[j].Field = "papers." + f[j].Field
			}
			return problem.Invalid(f...)
		}
		in.Papers[i] = p
		sections, branches, err := sectionsOf(ctx, tx, p.LevelId, e.yearID)
		if err != nil {
			return err
		}
		if len(sections) == 0 {
			return problem.Invalid(api.FieldError{Field: "papers.levelId", Code: "no_sections", Message: "A level on the schedule has no sections this year. Add them first."})
		}
		if err := mayAll(a, policy.AssessmentEdit, p.SubjectId, sections, branches); err != nil {
			return err
		}
		var id, status string
		var final bool
		err = tx.QueryRow(ctx, `SELECT id::text, status::text, EXISTS (SELECT 1 FROM papers pp WHERE pp.assessment_id = a.id AND pp.status = 'final')
			FROM assessments a WHERE exam_id = $1::uuid AND level_id = $2::uuid AND subject_id = $3::uuid AND deleted_at IS NULL`, e.id, p.LevelId, p.SubjectId).Scan(&id, &status, &final)
		if err != nil && err != pgx.ErrNoRows {
			return err
		}
		if err == pgx.ErrNoRows {
			if err := tx.QueryRow(ctx, `
				INSERT INTO assessments (org_id, year_id, period_id, level_id, subject_id, title, kind, entry_mode, status, held_on, exam_id, marks_plan, created_by)
				VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, $7, 'total', 'draft', nullif($8, '')::date, $9::uuid, nullif($10, ''), $11) RETURNING id::text`,
				m.OrgID, e.yearID, e.periodID, p.LevelId, p.SubjectId, e.name, e.kind, p.HeldOn, e.id, string(p.MarksPlan), m.UserID).Scan(&id); err != nil {
				return records.DBProblem(err)
			}
			for _, s := range sections {
				if _, err := tx.Exec(ctx, `INSERT INTO assessment_scopes (org_id, assessment_id, section_id) VALUES ($1, $2::uuid, $3::uuid)`, m.OrgID, id, s); err != nil {
					return err
				}
			}
			if _, err := tx.Exec(ctx, `INSERT INTO assessment_parts (org_id, assessment_id, seq, name, max_marks) VALUES ($1, $2::uuid, 1, 'Total', $3::numeric)`, m.OrgID, id, p.MaxMarks); err != nil {
				return err
			}
			if err := audit.Record(c, audit.Entry{Action: "create", Entity: "assessments", EntityID: id, After: p}); err != nil {
				return err
			}
			continue
		}
		if status == "locked" {
			continue // a locked paper keeps its day and marks
		}
		if _, err := tx.Exec(ctx, `UPDATE assessments SET held_on = nullif($2, '')::date, marks_plan = nullif($3, ''), updated_at = now() WHERE id = $1::uuid`, id, p.HeldOn, string(p.MarksPlan)); err != nil {
			return err
		}
		// The total is the paper's own until a final question set gives it.
		if !final {
			var part, highest string
			var n int
			if err := tx.QueryRow(ctx, `SELECT count(*)::int, coalesce(min(id::text), ''),
				trim_scale(coalesce((SELECT max(value) FROM evidence WHERE assessment_id = $1::uuid), 0))::text
				FROM assessment_parts WHERE assessment_id = $1::uuid AND deleted_at IS NULL`, id).Scan(&n, &part, &highest); err != nil {
				return err
			}
			if n == 1 {
				if evidence.Hundredths(highest) > evidence.Hundredths(p.MaxMarks) {
					return problem.Invalid(api.FieldError{Field: "papers.maxMarks", Code: "below_marks", Message: "A paper already has a mark of " + highest + "; keep its total at least that."})
				}
				if _, err := tx.Exec(ctx, `UPDATE assessment_parts SET max_marks = $2::numeric WHERE id = $1::uuid`, part, p.MaxMarks); err != nil {
					return err
				}
			}
		}
		if err := stale.Assessment(ctx, tx, id); err != nil {
			return err
		}
		if err := audit.Record(c, audit.Entry{Action: "update", Entity: "assessments", EntityID: id, After: p}); err != nil {
			return err
		}
	}
	list, err := schedule(ctx, tx, e.id)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

// publish opens draft papers for marks; it returns how many it opened.
func publish(c fiber.Ctx, tx pgx.Tx, where string, arg string) (int, error) {
	ctx := c.Context()
	a, err := tenant.Teaching(c)
	if err != nil {
		return 0, err
	}
	rows, err := tx.Query(ctx, `SELECT id::text, level_id::text, subject_id::text, year_id::text FROM assessments WHERE deleted_at IS NULL AND status = 'draft' AND `+where, arg)
	if err != nil {
		return 0, err
	}
	type paper struct{ id, level, subject, year string }
	list, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (p paper, err error) {
		return p, r.Scan(&p.id, &p.level, &p.subject, &p.year)
	})
	if err != nil {
		return 0, err
	}
	for _, p := range list {
		var sections, branches []string
		if err := tx.QueryRow(ctx, `SELECT coalesce(array_agg(s.id::text ORDER BY s.id), '{}'), coalesce(array_agg(s.branch_id::text ORDER BY s.id), '{}')
			FROM assessment_scopes sc JOIN sections s ON s.id = sc.section_id WHERE sc.assessment_id = $1::uuid`, p.id).Scan(&sections, &branches); err != nil {
			return 0, err
		}
		if err := mayAll(a, policy.AssessmentLock, p.subject, sections, branches); err != nil {
			return 0, err
		}
		if _, err := tx.Exec(ctx, `UPDATE assessments SET status = 'open', updated_at = now() WHERE id = $1::uuid`, p.id); err != nil {
			return 0, err
		}
		if err := stale.Assessment(ctx, tx, p.id); err != nil {
			return 0, err
		}
		if err := audit.Record(c, audit.Entry{Action: "update", Entity: "assessments", EntityID: p.id, Before: map[string]string{"status": "draft"}, After: map[string]string{"status": "open"}}); err != nil {
			return 0, err
		}
	}
	return len(list), nil
}

func publishExam(c fiber.Ctx) error {
	tx, err := tenant.Tx(c)
	if err != nil {
		return err
	}
	e, err := loadExam(c.Context(), tx, c.Params("id"))
	if err != nil {
		return err
	}
	n, err := publish(c, tx, `exam_id = $1::uuid`, e.id)
	if err != nil {
		return err
	}
	return c.JSON(api.Changed{Changed: n})
}

func publishPaper(c fiber.Ctx) error {
	tx, err := tenant.Tx(c)
	if err != nil {
		return err
	}
	id := c.Params("id")
	if !records.UUIDShape.MatchString(id) {
		return problem.New(http.StatusNotFound, "assessment.not_found", "No assessment has this id.")
	}
	var status string
	if err := tx.QueryRow(c.Context(), `SELECT status::text FROM assessments WHERE id = $1::uuid AND deleted_at IS NULL`, id).Scan(&status); err == pgx.ErrNoRows {
		return problem.New(http.StatusNotFound, "assessment.not_found", "No assessment has this id.")
	} else if err != nil {
		return err
	}
	if status != "draft" {
		return problem.New(http.StatusConflict, "assessment.status", "This paper is already published.")
	}
	n, err := publish(c, tx, `id = $1::uuid`, id)
	if err != nil {
		return err
	}
	return c.JSON(api.Changed{Changed: n})
}
