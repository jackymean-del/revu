package scholar

import "testing"

func f64(x float64) *float64 { return &x }

// The rules match a hand working of the sheet schools keep: a scholar of
// last year who stays at the mark with full marks every time is eligible on
// both counts; a missing exam leaves the cumulative average unknown.
func TestRules(t *testing.T) {
	s := defaultSettings()
	both := s.apply(facts{previous: f64(96), previousPerfect: []string{"Science"}, exams: map[int]mark{
		0: {pct: 98, perfect: []string{"Mathematics"}},
		1: {pct: 95.5, perfect: []string{"Mathematics", "Science"}},
	}}, 3, 1)
	if *both.Average != 96.75 || *both.Change != 0.75 || both.Trend != "Improved" || !both.Scholar || !both.Starred {
		t.Fatalf("average 96.75, up 0.75 on 96: %+v", both)
	}
	if *both.Cumulative[0] != 97 || *both.Cumulative[1] != 96.5 || both.Cumulative[2] != nil {
		t.Fatalf("cumulative (96+98)/2, (96+98+95.5)/3: %v", both.Cumulative)
	}
	if both.Consistent != "Consistent" || both.Eligible != "Consistent + Perfect 100" || both.Exams[0].Grade != "A+" || both.Exams[2].Perfect == nil {
		t.Fatalf("eligible on both counts: %+v", both)
	}

	gap := s.apply(facts{previous: f64(97), exams: map[int]mark{1: {pct: 99}}}, 2, 1)
	if gap.Consistent != "No data" || gap.Cumulative[0] != nil || gap.Cumulative[1] != nil || gap.Eligible != "" {
		t.Fatalf("a missed first exam leaves no cumulative average: %+v", gap)
	}
	low := s.apply(facts{previous: f64(80), exams: map[int]mark{0: {pct: 80}}}, 1, 0)
	if low.Consistent != "" || low.Trend != "Maintained" || low.Scholar || low.Exams[0].Grade != "A" {
		t.Fatalf("not a scholar last year, so not judged: %+v", low)
	}
	none := s.apply(facts{exams: map[int]mark{0: {pct: 39.99}}}, 1, 0)
	if none.Consistent != "No data" || none.Change != nil || none.Exams[0].Grade != "D" {
		t.Fatalf("no figures from last year: %+v", none)
	}

	g := s.glance([]Row{both, gap}, []Exam{{Name: "Pre-mid", Held: true}, {Name: "Mid-term", Held: true}, {Name: "Annual"}})
	if len(g) != 3 || g[0].Scholars != 2 || g[0].Perfect != 1 {
		t.Fatalf("last year: two scholars, one with full marks: %+v", g)
	}
	if g[1].Scholars != 1 || g[1].Consistent != 1 || g[1].Perfect != 1 || g[1].Both != 1 || g[1].Eligible != 1 {
		t.Fatalf("first exam: %+v", g[1])
	}
	if g[2].Scholars != 2 || g[2].Consistent != 1 || g[2].Eligible != 1 {
		t.Fatalf("second exam: %+v", g[2])
	}
	if tp := toppers([]Row{both, gap, low}); len(tp) != 1 || len(tp[0].Exams[1]) != 2 {
		t.Fatalf("one topper, two subjects in the second exam: %+v", tp)
	}
}
