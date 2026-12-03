package scholar

import (
	"math"
	"slices"
)

// The tracker's rules, kept apart from the database so they can be checked
// by hand. A student's figures for one exam are the percentage over every
// subject they sat and the subjects they got full marks in.

// mark is what a student got in one exam: the percentage, and the subjects
// with full marks.
type mark struct {
	pct     float64
	perfect []string
}

// facts are one student's marks before the rules are applied: last year's
// percentage and full-mark subjects, and this year's, by exam position.
type facts struct {
	previous        *float64
	previousFrom    string // revu, entered, or empty
	previousPerfect []string
	exams           map[int]mark
}

func round2(x float64) float64 { return math.Round(x*100) / 100 }

// gradeOf is the grade a percentage reaches; grades are lowest first.
func (s Settings) gradeOf(pct float64) string {
	g := ""
	for _, x := range s.Grades {
		if pct >= x.Min {
			g = x.Name
		}
	}
	return g
}

// apply works out one student's row from their facts. n is how many exams
// the year has, latest the position of the latest one held so far (or -1).
func (s Settings) apply(f facts, n, latest int) Row {
	r := Row{Previous: f.previous, PreviousFrom: f.previousFrom, PreviousPerfect: nonNil(f.previousPerfect), Exams: make([]Cell, n), Cumulative: make([]*float64, n)}
	sum, count := 0.0, 0
	for i := range n {
		m, ok := f.exams[i]
		if !ok {
			r.Exams[i].Perfect = []string{}
			continue
		}
		p := round2(m.pct)
		r.Exams[i] = Cell{Pct: &p, Grade: s.gradeOf(p), Perfect: nonNil(m.perfect)}
		if p >= s.Threshold {
			r.Starred = true
		}
		sum += p
		count++
	}
	if count > 0 {
		avg := round2(sum / float64(count))
		r.Average = &avg
		r.Scholar = avg >= s.Threshold
		if f.previous != nil {
			ch := round2(avg - *f.previous)
			r.Change = &ch
			switch {
			case ch > 0:
				r.Trend = "Improved"
			case ch < 0:
				r.Trend = "Declined"
			default:
				r.Trend = "Maintained"
			}
		}
	}
	// The cumulative average after each exam: last year and every exam up
	// to it, only when none is missing.
	if f.previous != nil {
		total := *f.previous
		for i := range n {
			if r.Exams[i].Pct == nil {
				break
			}
			total += *r.Exams[i].Pct
			c := round2(total / float64(i+2))
			r.Cumulative[i] = &c
		}
	}
	r.Consistent = s.consistent(r, latest)
	perfect := perfectThrough(r, latest)
	switch {
	case r.Consistent == "Consistent" && perfect:
		r.Eligible = "Consistent + Perfect 100"
	case r.Consistent == "Consistent":
		r.Eligible = "Consistent"
	case perfect:
		r.Eligible = "Perfect 100"
	}
	return r
}

// consistent says whether a scholar of last year kept it: their cumulative
// average as of the latest exam held is still at the threshold.
func (s Settings) consistent(r Row, latest int) string {
	switch {
	case r.Previous == nil:
		return "No data"
	case *r.Previous < s.Threshold:
		return ""
	case latest < 0:
		return "Consistent"
	case r.Cumulative[latest] == nil:
		return "No data"
	case *r.Cumulative[latest] >= s.Threshold:
		return "Consistent"
	}
	return "Not retained"
}

// consistentAfter is consistent as of exam k, for the glance.
func (s Settings) consistentAfter(r Row, k int) bool {
	return r.Previous != nil && *r.Previous >= s.Threshold && r.Cumulative[k] != nil && *r.Cumulative[k] >= s.Threshold
}

// perfectThrough says whether a student had a full-marks subject last year
// and in every exam up to k.
func perfectThrough(r Row, k int) bool {
	if len(r.PreviousPerfect) == 0 {
		return false
	}
	for i := 0; i <= k && i < len(r.Exams); i++ {
		if len(r.Exams[i].Perfect) == 0 {
			return false
		}
	}
	return true
}

// glance counts, for last year and then each exam held, the scholars, those
// who stayed scholars, those with full marks every time, and both.
func (s Settings) glance(rows []Row, exams []Exam) []Glance {
	prev := Glance{Label: "Last year"}
	for _, r := range rows {
		if r.Previous != nil && *r.Previous >= s.Threshold {
			prev.Scholars++
		}
		if len(r.PreviousPerfect) > 0 {
			prev.Perfect++
		}
	}
	out := []Glance{prev}
	for k, e := range exams {
		if !e.Held {
			continue
		}
		g := Glance{Label: e.Name, Exam: true}
		for _, r := range rows {
			if p := r.Exams[k].Pct; p != nil && *p >= s.Threshold {
				g.Scholars++
			}
			c, p := s.consistentAfter(r, k), perfectThrough(r, k)
			if c {
				g.Consistent++
			}
			if p {
				g.Perfect++
			}
			if c && p {
				g.Both++
			}
		}
		g.Eligible = g.Consistent + g.Perfect - g.Both
		out = append(out, g)
	}
	return out
}

// toppers are the students with full marks in any subject, last year or in
// an exam this year.
func toppers(rows []Row) []Topper {
	var out []Topper
	for _, r := range rows {
		t := Topper{StudentID: r.StudentID, Name: r.Name, RollNo: r.RollNo, Section: r.Section, Previous: r.PreviousPerfect, Exams: make([][]string, len(r.Exams))}
		any := len(r.PreviousPerfect) > 0
		for i, c := range r.Exams {
			t.Exams[i] = c.Perfect
			if len(c.Perfect) > 0 {
				any = true
			}
		}
		if any {
			out = append(out, t)
		}
	}
	return out
}

func nonNil(x []string) []string {
	if x == nil {
		return []string{}
	}
	x = slices.Clone(x)
	slices.Sort(x)
	return slices.Compact(x)
}
