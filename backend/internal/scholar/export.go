package scholar

import (
	"fmt"
	"strings"

	"github.com/gofiber/fiber/v3"
	"github.com/jackc/pgx/v5"
	"github.com/jackymean-del/revu/internal/audit"
	"github.com/jackymean-del/revu/internal/tenant"
	"github.com/jackymean-del/revu/internal/terminology"
	"github.com/xuri/excelize/v2"
)

// exportTracker writes the tracker as a workbook laid out like the sheet
// schools keep by hand: the counts, every student, and the subject
// toppers. The export is logged without its contents.
func exportTracker(c fiber.Ctx) error {
	t, err := build(c)
	if err != nil {
		return err
	}
	tx, err := tenant.Tx(c)
	if err != nil {
		return err
	}
	var b pgx.Batch
	get := terminology.QueueWords(&b)
	if err := tx.SendBatch(c.Context(), &b).Close(); err != nil {
		return err
	}
	out, err := workbook(t, get())
	if err != nil {
		return err
	}
	if err := audit.Record(c, audit.Entry{Action: "export", Entity: "scholar_tracker", EntityID: t.LevelID,
		After: map[string]string{"yearId": t.YearID, "sectionId": c.Query("sectionId")}}); err != nil {
		return err
	}
	c.Set(fiber.HeaderContentType, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	c.Set(fiber.HeaderContentDisposition, `attachment; filename="scholar-tracker.xlsx"`)
	return c.Send(out)
}

func pctText(p *float64) any {
	if p == nil {
		return ""
	}
	return *p
}

func signed(p *float64) any {
	if p == nil {
		return ""
	}
	return fmt.Sprintf("%+.2f", *p)
}

func workbook(t Tracker, words func(string, int) string) ([]byte, error) {
	f := excelize.NewFile()
	defer f.Close()
	fill := func(color string, bold bool) int {
		s, _ := f.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: bold}, Fill: excelize.Fill{Type: "pattern", Color: []string{color}, Pattern: 1}})
		return s
	}
	head := fill("F1EFFC", true)
	title, _ := f.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: true, Size: 13}})
	scholar := fill("C6EFCE", false)  // at the scholar mark
	above := fill("DDEBF7", false)    // above last year
	near := fill("FFF2CC", false)     // below last year, still above 90
	below := fill("FCE4D6", false)    // under 90
	starred := fill("C6EFCE", true)   // the name, when some exam reached the mark
	set := func(sheet string, col, row int, v any, style int) {
		cell, _ := excelize.CoordinatesToCellName(col, row)
		_ = f.SetCellValue(sheet, cell, v)
		if style != 0 {
			_ = f.SetCellStyle(sheet, cell, cell, style)
		}
	}
	mark := fmt.Sprintf("%g", t.Settings.Threshold)
	heading := t.Level + ", " + t.Year

	// The counts.
	sheet := "At a glance"
	_ = f.SetSheetName("Sheet1", sheet)
	set(sheet, 1, 1, "Scholar tracker: "+heading, title)
	for i, h := range []string{"", "Scholars (" + mark + "%+)", "Consistent scholars", "Perfect 100 every time", "Both", "Eligible scholars"} {
		set(sheet, i+1, 3, h, head)
	}
	for r, g := range t.Glance {
		set(sheet, 1, r+4, g.Label, head)
		set(sheet, 2, r+4, g.Scholars, 0)
		set(sheet, 4, r+4, g.Perfect, 0)
		if g.Exam {
			set(sheet, 3, r+4, g.Consistent, 0)
			set(sheet, 5, r+4, g.Both, 0)
			set(sheet, 6, r+4, g.Eligible, 0)
		}
	}
	_ = f.SetColWidth(sheet, "A", "A", 22)
	_ = f.SetColWidth(sheet, "B", "F", 20)

	// Every student.
	sheet = "Students"
	if _, err := f.NewSheet(sheet); err != nil {
		return nil, err
	}
	set(sheet, 1, 1, "Scholar tracker: "+heading, title)
	header := []string{words("person.roll_no", 1), words("person.admission_no", 1), words("person.student", 1), words("group.section", 1), "Last year %"}
	for _, e := range t.Exams {
		header = append(header, e.Name+" %", e.Name+" grade")
	}
	header = append(header, "Average %", "Change", "Trend", "Scholar", "Consistent scholar", "Eligible")
	for _, e := range t.Exams {
		header = append(header, "Perfect 100: "+e.Name)
	}
	header = append(header, "Perfect 100: last year")
	for i, h := range header {
		set(sheet, i+1, 3, h, head)
	}
	for r, s := range t.Students {
		row := r + 4
		nameStyle := 0
		if s.Starred {
			nameStyle = starred
		}
		set(sheet, 1, row, s.RollNo, 0)
		set(sheet, 2, row, s.AdmissionNo, 0)
		set(sheet, 3, row, s.Name, nameStyle)
		set(sheet, 4, row, s.Section, 0)
		prevStyle := 0
		if s.Previous != nil && *s.Previous >= t.Settings.Threshold {
			prevStyle = scholar
		}
		set(sheet, 5, row, pctText(s.Previous), prevStyle)
		col := 6
		for _, e := range s.Exams {
			style := 0
			if e.Pct != nil {
				switch {
				case *e.Pct >= t.Settings.Threshold:
					style = scholar
				case s.Previous != nil && *e.Pct > *s.Previous:
					style = above
				case *e.Pct > 90:
					style = near
				default:
					style = below
				}
			}
			set(sheet, col, row, pctText(e.Pct), style)
			set(sheet, col+1, row, e.Grade, 0)
			col += 2
		}
		avgStyle := 0
		if s.Scholar {
			avgStyle = scholar
		}
		set(sheet, col, row, pctText(s.Average), avgStyle)
		set(sheet, col+1, row, signed(s.Change), 0)
		set(sheet, col+2, row, s.Trend, 0)
		word := "Non-scholar"
		if s.Scholar {
			word = "Scholar"
		}
		if s.Average == nil {
			word = ""
		}
		set(sheet, col+3, row, word, 0)
		set(sheet, col+4, row, s.Consistent, 0)
		set(sheet, col+5, row, s.Eligible, 0)
		col += 6
		for _, e := range s.Exams {
			set(sheet, col, row, strings.Join(e.Perfect, ", "), 0)
			col++
		}
		set(sheet, col, row, strings.Join(s.PreviousPerfect, ", "), 0)
	}
	_ = f.SetColWidth(sheet, "C", "C", 26)
	top, _ := excelize.CoordinatesToCellName(4, 4)
	_ = f.SetPanes(sheet, &excelize.Panes{Freeze: true, XSplit: 3, YSplit: 3, TopLeftCell: top, ActivePane: "bottomRight"})

	// Subject toppers.
	sheet = "Subject toppers"
	if _, err := f.NewSheet(sheet); err != nil {
		return nil, err
	}
	set(sheet, 1, 1, "Full marks in a "+strings.ToLower(words("course.subject", 1))+": "+heading, title)
	header = []string{words("person.roll_no", 1), words("person.student", 1), words("group.section", 1), "Last year"}
	for _, e := range t.Exams {
		header = append(header, e.Name)
	}
	for i, h := range header {
		set(sheet, i+1, 3, h, head)
	}
	for r, x := range t.Toppers {
		row := r + 4
		set(sheet, 1, row, x.RollNo, 0)
		set(sheet, 2, row, x.Name, 0)
		set(sheet, 3, row, x.Section, 0)
		set(sheet, 4, row, strings.Join(x.Previous, ", "), 0)
		for i, e := range x.Exams {
			set(sheet, 5+i, row, strings.Join(e, ", "), 0)
		}
	}
	_ = f.SetColWidth(sheet, "B", "B", 26)
	f.SetActiveSheet(1)
	buf, err := f.WriteToBuffer()
	if err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
