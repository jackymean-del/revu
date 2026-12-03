// Package scholar is the scholar tracker: each student's percentage in every
// exam of the year beside last year's, whether they are a scholar, whether a
// scholar of last year kept it, and the subjects they got full marks in.
// Worked out from marks; nothing here is typed except last year's figures
// when that year's marks are not in revU.
package scholar

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"

	"github.com/gofiber/fiber/v3"
	"github.com/jackc/pgx/v5"
	"github.com/jackymean-del/revu/internal/api"
	"github.com/jackymean-del/revu/internal/audit"
	"github.com/jackymean-del/revu/internal/auth/policy"
	"github.com/jackymean-del/revu/internal/httpx"
	"github.com/jackymean-del/revu/internal/problem"
	"github.com/jackymean-del/revu/internal/records"
	"github.com/jackymean-del/revu/internal/tenant"
)

// Routes serves the tracker, its workbook, its settings and last year's
// figures.
func Routes(g fiber.Router) {
	g.Get("/scholar/settings", getSettings)
	g.Put("/scholar/settings", putSettings)
	g.Get("/scholar/tracker", tracker)
	g.Get("/scholar/tracker.xlsx", exportTracker)
	g.Put("/scholar/previous", putPrevious)
}

// Grade is one grade and the percentage it starts at.
type Grade struct {
	Name string  `json:"name"`
	Min  float64 `json:"min"`
}

// Settings are the scholar mark and the grades, lowest first.
type Settings struct {
	Threshold float64 `json:"threshold"`
	Grades    []Grade `json:"grades"`
}

func defaultSettings() Settings {
	return Settings{Threshold: 95, Grades: []Grade{{"D", 0}, {"C", 40}, {"B", 60}, {"A", 80}, {"A+", 90}}}
}

func loadSettings(c fiber.Ctx, tx pgx.Tx) (Settings, error) {
	s := defaultSettings()
	var raw []byte
	if err := tx.QueryRow(c.Context(), `SELECT settings -> 'scholar' FROM orgs WHERE id = app_org_id()`).Scan(&raw); err != nil {
		return s, err
	}
	var got Settings
	if len(raw) > 0 && json.Unmarshal(raw, &got) == nil && got.Threshold > 0 && len(got.Grades) >= 2 {
		s = got
	}
	return s, nil
}

func getSettings(c fiber.Ctx) error {
	tx, err := tenant.Tx(c)
	if err != nil {
		return err
	}
	s, err := loadSettings(c, tx)
	if err != nil {
		return err
	}
	return c.JSON(s)
}

// putSettings moves the scholar mark or changes the grades; administrators
// only.
func putSettings(c fiber.Ctx) error {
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
	var in Settings
	if err := httpx.Decode(c, &in); err != nil {
		return err
	}
	if in.Threshold <= 0 || in.Threshold > 100 {
		return problem.Invalid(api.FieldError{Field: "threshold", Code: "invalid", Message: "The scholar mark is a percentage above 0 and up to 100."})
	}
	ok := len(in.Grades) >= 2 && len(in.Grades) <= 10 && in.Grades[0].Min == 0
	for i, g := range in.Grades {
		in.Grades[i].Name = strings.TrimSpace(g.Name)
		if in.Grades[i].Name == "" || len(in.Grades[i].Name) > 12 || g.Min < 0 || g.Min > 100 || (i > 0 && g.Min <= in.Grades[i-1].Min) {
			ok = false
		}
	}
	if !ok {
		return problem.Invalid(api.FieldError{Field: "grades", Code: "invalid", Message: "Give 2 to 10 grades with names of up to 12 characters; the lowest starts at 0% and each starts higher than the one before."})
	}
	raw, _ := json.Marshal(in)
	if _, err := tx.Exec(c.Context(), `UPDATE orgs SET settings = jsonb_set(settings, '{scholar}', $1::jsonb) WHERE id = app_org_id()`, string(raw)); err != nil {
		return err
	}
	if err := audit.Record(c, audit.Entry{Action: "update", Entity: "scholar_settings", After: in}); err != nil {
		return err
	}
	return c.JSON(in)
}

// Exam is one exam of the year: the assessments of the class that share a
// title, one per subject, in the order they were held.
type Exam struct {
	Name string `json:"name"`
	Held bool   `json:"held"` // some marks are in
}

// Cell is a student's figures in one exam.
type Cell struct {
	Pct     *float64 `json:"pct,omitempty"`
	Grade   string   `json:"grade,omitempty"`
	Perfect []string `json:"perfect"` // subjects with full marks
}

// Row is one student across the year.
type Row struct {
	StudentID       string     `json:"studentId"`
	Name            string     `json:"name"`
	RollNo          string     `json:"rollNo,omitempty"`
	AdmissionNo     string     `json:"admissionNo,omitempty"`
	SectionID       string     `json:"sectionId"`
	Section         string     `json:"section"`
	Previous        *float64   `json:"previous,omitempty"`
	PreviousFrom    string     `json:"previousFrom,omitempty"` // revu or entered
	PreviousPerfect []string   `json:"previousPerfect"`
	Exams           []Cell     `json:"exams"`
	Average         *float64   `json:"average,omitempty"`
	Change          *float64   `json:"change,omitempty"` // percentage points against last year
	Trend           string     `json:"trend,omitempty"`  // Improved, Declined or Maintained
	Scholar         bool       `json:"scholar"`
	Cumulative      []*float64 `json:"cumulative"`           // last year and the exams so far, by exam
	Consistent      string     `json:"consistent,omitempty"` // Consistent, Not retained or No data
	Eligible        string     `json:"eligible,omitempty"`
	Starred         bool       `json:"starred"` // at the scholar mark in some exam
}

// Glance is one line of the counts at the top.
type Glance struct {
	Label      string `json:"label"`
	Exam       bool   `json:"exam"`
	Scholars   int    `json:"scholars"`
	Consistent int    `json:"consistent"`
	Perfect    int    `json:"perfect"`
	Both       int    `json:"both"`
	Eligible   int    `json:"eligible"`
}

// Topper is a student with full marks in some subject.
type Topper struct {
	StudentID string     `json:"studentId"`
	Name      string     `json:"name"`
	RollNo    string     `json:"rollNo,omitempty"`
	Section   string     `json:"section"`
	Previous  []string   `json:"previous"`
	Exams     [][]string `json:"exams"`
}

// Tracker is the whole tracker for a class, or one section of it, in a year.
type Tracker struct {
	YearID       string   `json:"yearId"`
	Year         string   `json:"year"`
	PreviousYear string   `json:"previousYear,omitempty"`
	LevelID      string   `json:"levelId"`
	Level        string   `json:"level"`
	Settings     Settings `json:"settings"`
	Exams        []Exam   `json:"exams"`
	Latest       int      `json:"latest"` // the latest exam held, or -1
	Students     []Row    `json:"students"`
	Glance       []Glance `json:"glance"`
	Toppers      []Topper `json:"toppers"`
	CanEdit      bool     `json:"canEdit"` // may enter last year's figures
}

func tracker(c fiber.Ctx) error {
	t, err := build(c)
	if err != nil {
		return err
	}
	return c.JSON(t)
}

// PreviousEntry is last year's figures for one student; no percentage
// clears what was entered.
type PreviousEntry struct {
	StudentID string   `json:"studentId"`
	Pct       *float64 `json:"pct"`
	Perfect   []string `json:"perfect"`
}

type previousIn struct {
	YearID  string          `json:"yearId"`
	Entries []PreviousEntry `json:"entries"`
}

// putPrevious keeps last year's figures for students whose marks from that
// year are not in revU; administrators only.
func putPrevious(c fiber.Ctx) error {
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
	m, _ := tenant.MemberFrom(c)
	var in previousIn
	if err := httpx.Decode(c, &in); err != nil {
		return err
	}
	if !records.UUIDShape.MatchString(in.YearID) {
		return problem.Invalid(api.FieldError{Field: "yearId", Code: "unknown", Message: "Not an id."})
	}
	if len(in.Entries) == 0 || len(in.Entries) > 3000 {
		return problem.Invalid(api.FieldError{Field: "entries", Code: "invalid", Message: "Send from 1 to 3000 students."})
	}
	var b pgx.Batch
	for i, e := range in.Entries {
		field := func(f string) string { return "entries[" + strconv.Itoa(i) + "]." + f }
		if !records.UUIDShape.MatchString(e.StudentID) {
			return problem.Invalid(api.FieldError{Field: field("studentId"), Code: "unknown", Message: "Not an id."})
		}
		if e.Pct != nil && (*e.Pct < 0 || *e.Pct > 100) {
			return problem.Invalid(api.FieldError{Field: field("pct"), Code: "invalid", Message: "A percentage from 0 to 100."})
		}
		perfect := []string{}
		for _, p := range e.Perfect {
			if p = strings.TrimSpace(p); p != "" && len(p) <= 80 {
				perfect = append(perfect, p)
			}
		}
		if len(perfect) > 30 {
			return problem.Invalid(api.FieldError{Field: field("perfect"), Code: "invalid", Message: "Up to 30 subjects."})
		}
		if e.Pct == nil && len(perfect) == 0 {
			b.Queue(`DELETE FROM scholar_previous WHERE student_id = $1::uuid AND year_id = $2::uuid`, e.StudentID, in.YearID)
			continue
		}
		b.Queue(`INSERT INTO scholar_previous (org_id, student_id, year_id, pct, perfect, updated_by)
			SELECT app_org_id(), st.id, y.id, $3, $4, $5 FROM students st, academic_years y
			 WHERE st.id = $1::uuid AND st.deleted_at IS NULL AND y.id = $2::uuid AND y.deleted_at IS NULL
			ON CONFLICT (student_id, year_id) DO UPDATE SET pct = EXCLUDED.pct, perfect = EXCLUDED.perfect, updated_by = EXCLUDED.updated_by, updated_at = now()`,
			e.StudentID, in.YearID, e.Pct, perfect, m.UserID)
	}
	if err := tx.SendBatch(c.Context(), &b).Close(); err != nil {
		return err
	}
	if err := audit.Record(c, audit.Entry{Action: "update", Entity: "scholar_previous", EntityID: in.YearID, After: map[string]int{"students": len(in.Entries)}}); err != nil {
		return err
	}
	return c.SendStatus(http.StatusNoContent)
}

