package scholar

import (
	"errors"
	"net/http"
	"slices"

	"github.com/gofiber/fiber/v3"
	"github.com/jackc/pgx/v5"
	"github.com/jackymean-del/revu/internal/api"
	"github.com/jackymean-del/revu/internal/auth/policy"
	"github.com/jackymean-del/revu/internal/problem"
	"github.com/jackymean-del/revu/internal/records"
	"github.com/jackymean-del/revu/internal/tenant"
)

type section struct{ id, name, branchID string }

// scored is a student's marks in one subject's assessment: the year, the
// exam's title, the subject, what they got and the most they could.
type scored struct {
	student, year, title, subject string
	got, max                      float64
}

// build reads a class, or one section of it, for a year and applies the
// rules. The viewer sees the sections whose results they may read.
func build(c fiber.Ctx) (Tracker, error) {
	t := Tracker{Latest: -1, Exams: []Exam{}, Students: []Row{}, Toppers: []Topper{}}
	tx, err := tenant.Tx(c)
	if err != nil {
		return t, err
	}
	ctx := c.Context()
	t.YearID, t.LevelID = c.Query("yearId"), c.Query("levelId")
	only := c.Query("sectionId")
	for f, v := range map[string]string{"yearId": t.YearID, "levelId": t.LevelID} {
		if !records.UUIDShape.MatchString(v) {
			return t, problem.Invalid(api.FieldError{Field: f, Code: "unknown", Message: "Not an id."})
		}
	}
	if only != "" && !records.UUIDShape.MatchString(only) {
		return t, problem.Invalid(api.FieldError{Field: "sectionId", Code: "unknown", Message: "Not an id."})
	}
	if t.Settings, err = loadSettings(c, tx); err != nil {
		return t, err
	}

	// The year, the one before it, the class and its sections.
	var previousID string
	var secs []section
	var b pgx.Batch
	b.Queue(`SELECT y.label, coalesce(p.id::text, ''), coalesce(p.label, '')
		  FROM academic_years y
		  LEFT JOIN LATERAL (SELECT id, label FROM academic_years q WHERE q.deleted_at IS NULL AND q.starts_on < y.starts_on ORDER BY q.starts_on DESC LIMIT 1) p ON true
		 WHERE y.id = $1::uuid AND y.deleted_at IS NULL`, t.YearID).QueryRow(func(r pgx.Row) error {
		err := r.Scan(&t.Year, &previousID, &t.PreviousYear)
		if errors.Is(err, pgx.ErrNoRows) {
			return problem.New(http.StatusNotFound, "year.not_found", "No such year.")
		}
		return err
	})
	b.Queue(`SELECT name FROM levels WHERE id = $1::uuid AND deleted_at IS NULL`, t.LevelID).QueryRow(func(r pgx.Row) error {
		err := r.Scan(&t.Level)
		if errors.Is(err, pgx.ErrNoRows) {
			return problem.New(http.StatusNotFound, "level.not_found", "No such class.")
		}
		return err
	})
	b.Queue(`SELECT s.id::text, l.name || ' ' || s.name, s.branch_id::text FROM sections s JOIN levels l ON l.id = s.level_id
		 WHERE s.level_id = $1::uuid AND s.year_id = $2::uuid AND s.deleted_at IS NULL AND ($3 = '' OR s.id::text = $3)
		 ORDER BY s.name`, t.LevelID, t.YearID, only).Query(func(rows pgx.Rows) error {
		for rows.Next() {
			var s section
			if err := rows.Scan(&s.id, &s.name, &s.branchID); err != nil {
				return err
			}
			secs = append(secs, s)
		}
		return rows.Err()
	})
	if err := tx.SendBatch(ctx, &b).Close(); err != nil {
		return t, err
	}
	actor, err := tenant.Teaching(c)
	if err != nil {
		return t, err
	}
	t.CanEdit = policy.Check(actor, policy.StructureWrite, policy.Target{}) == nil
	ids := []string{}
	names := map[string]string{}
	for _, s := range secs {
		tg := policy.Target{BranchID: s.branchID, SectionID: s.id}
		if policy.Decide(actor, policy.ResultsRead, tg) == policy.Full || policy.Decide(actor, policy.RemarksApprove, tg) == policy.Full {
			ids = append(ids, s.id)
			names[s.id] = s.name
		}
	}
	if len(secs) > 0 && len(ids) == 0 {
		return t, problem.New(http.StatusForbidden, "auth.forbidden", "Only the teachers of these sections, their class teachers and those who approve reports see the scholar tracker.")
	}
	if len(ids) == 0 {
		return t, nil
	}

	// The students, the exams, every subject's marks this year and last,
	// and last year's figures where they were entered, in one more trip.
	var marks []scored
	years := []string{t.YearID}
	if previousID != "" {
		years = append(years, previousID)
	}
	entered := map[string]facts{}
	b = pgx.Batch{}
	b.Queue(`SELECT st.id::text, st.name, st.admission_no, coalesce(e.roll_no, ''), e.section_id::text
		  FROM enrolments e JOIN students st ON st.id = e.student_id AND st.deleted_at IS NULL
		 WHERE e.section_id = ANY($1::uuid[]) AND e.deleted_at IS NULL
		 ORDER BY e.section_id, coalesce(e.roll_no, '') = '', length(coalesce(e.roll_no, '')), e.roll_no, st.name`, ids).Query(func(rows pgx.Rows) error {
		for rows.Next() {
			var r Row
			if err := rows.Scan(&r.StudentID, &r.Name, &r.AdmissionNo, &r.RollNo, &r.SectionID); err != nil {
				return err
			}
			r.Section = names[r.SectionID]
			t.Students = append(t.Students, r)
		}
		return rows.Err()
	})
	// An exam is a title the class's assessments share, in the order first
	// held; it is held once some mark is in.
	b.Queue(`SELECT a.title, bool_or(EXISTS (SELECT 1 FROM evidence e WHERE e.assessment_id = a.id AND e.state = 'scored'))
		  FROM assessments a JOIN subjects sj ON sj.id = a.subject_id AND sj.kind <> 'co_curricular'
		 WHERE a.year_id = $1::uuid AND a.level_id = $2::uuid AND a.deleted_at IS NULL
		 GROUP BY a.title ORDER BY min(coalesce(a.held_on, a.created_at::date)), min(a.created_at)`, t.YearID, t.LevelID).Query(func(rows pgx.Rows) error {
		for rows.Next() {
			var e Exam
			if err := rows.Scan(&e.Name, &e.Held); err != nil {
				return err
			}
			t.Exams = append(t.Exams, e)
		}
		return rows.Err()
	})
	// Each student's total in each subject's assessment against its full
	// marks; a child excused from the whole assessment is left out of it.
	b.Queue(`WITH kids AS (SELECT student_id FROM enrolments WHERE section_id = ANY($1::uuid[]) AND deleted_at IS NULL),
		whole AS (SELECT p.assessment_id, sum(p.max_marks)::float8 AS max FROM assessment_parts p
		          WHERE p.deleted_at IS NULL AND p.kind = 'main' AND p.counts_in_total GROUP BY p.assessment_id)
		SELECT e.student_id::text, a.year_id::text, a.title, sj.name, sum(e.value)::float8, whole.max
		  FROM evidence e
		  JOIN assessment_parts p ON p.id = e.part_id AND p.deleted_at IS NULL AND p.kind = 'main' AND p.counts_in_total
		  JOIN assessments a ON a.id = e.assessment_id AND a.deleted_at IS NULL AND a.year_id = ANY($2::uuid[])
		  JOIN subjects sj ON sj.id = a.subject_id AND sj.kind <> 'co_curricular'
		  JOIN whole ON whole.assessment_id = a.id AND whole.max > 0
		 WHERE e.student_id IN (SELECT student_id FROM kids) AND e.state = 'scored' AND e.value IS NOT NULL
		   AND NOT EXISTS (SELECT 1 FROM assessment_participation ap WHERE ap.assessment_id = e.assessment_id AND ap.student_id = e.student_id)
		 GROUP BY e.student_id, a.year_id, a.title, sj.name, a.id, whole.max`, ids, years).Query(func(rows pgx.Rows) error {
		for rows.Next() {
			var m scored
			if err := rows.Scan(&m.student, &m.year, &m.title, &m.subject, &m.got, &m.max); err != nil {
				return err
			}
			marks = append(marks, m)
		}
		return rows.Err()
	})
	b.Queue(`SELECT student_id::text, pct::float8, perfect FROM scholar_previous
		 WHERE year_id = $2::uuid AND student_id IN (SELECT student_id FROM enrolments WHERE section_id = ANY($1::uuid[]) AND deleted_at IS NULL)`, ids, t.YearID).Query(func(rows pgx.Rows) error {
		for rows.Next() {
			var id string
			var f facts
			if err := rows.Scan(&id, &f.previous, &f.previousPerfect); err != nil {
				return err
			}
			entered[id] = f
		}
		return rows.Err()
	})
	if err := tx.SendBatch(ctx, &b).Close(); err != nil {
		return t, err
	}

	for i, e := range t.Exams {
		if e.Held {
			t.Latest = i
		}
	}
	all := gather(marks, t.YearID, t.Exams)
	for i, r := range t.Students {
		f := all[r.StudentID]
		if e, ok := entered[r.StudentID]; ok {
			if e.previous != nil {
				f.previous, f.previousFrom = e.previous, "entered"
			}
			if len(e.previousPerfect) > 0 {
				f.previousPerfect = e.previousPerfect
			}
		}
		row := t.Settings.apply(f, len(t.Exams), t.Latest)
		row.StudentID, row.Name, row.RollNo, row.AdmissionNo, row.SectionID, row.Section = r.StudentID, r.Name, r.RollNo, r.AdmissionNo, r.SectionID, r.Section
		t.Students[i] = row
	}
	t.Glance = t.Settings.glance(t.Students, t.Exams)
	if t.Toppers = toppers(t.Students); t.Toppers == nil {
		t.Toppers = []Topper{}
	}
	return t, nil
}

// gather turns subject marks into each student's facts: this year's by exam
// position, and last year's as the average of that year's exams.
func gather(marks []scored, yearID string, exams []Exam) map[string]facts {
	type sum struct {
		got, max float64
		perfect  []string
	}
	pos := map[string]int{}
	for i, e := range exams {
		pos[e.Name] = i
	}
	this := map[string]map[int]*sum{}    // student, exam
	last := map[string]map[string]*sum{} // student, title
	for _, m := range marks {
		var s *sum
		if m.year == yearID {
			k, ok := pos[m.title]
			if !ok {
				continue
			}
			if this[m.student] == nil {
				this[m.student] = map[int]*sum{}
			}
			if s = this[m.student][k]; s == nil {
				s = &sum{}
				this[m.student][k] = s
			}
		} else {
			if last[m.student] == nil {
				last[m.student] = map[string]*sum{}
			}
			if s = last[m.student][m.title]; s == nil {
				s = &sum{}
				last[m.student][m.title] = s
			}
		}
		s.got += m.got
		s.max += m.max
		if m.got >= m.max && m.got > 0 {
			s.perfect = append(s.perfect, m.subject)
		}
	}
	out := map[string]facts{}
	for student, byExam := range this {
		f := facts{exams: map[int]mark{}}
		for k, s := range byExam {
			f.exams[k] = mark{pct: s.got * 100 / s.max, perfect: s.perfect}
		}
		out[student] = f
	}
	for student, byTitle := range last {
		f := out[student]
		total, n := 0.0, 0
		var perfect []string
		for _, s := range byTitle {
			total += s.got * 100 / s.max
			n++
			perfect = append(perfect, s.perfect...)
		}
		p := round2(total / float64(n))
		f.previous, f.previousFrom = &p, "revu"
		slices.Sort(perfect)
		f.previousPerfect = slices.Compact(perfect)
		out[student] = f
	}
	return out
}
