package people_test

import (
	"bytes"
	"context"
	"testing"

	"github.com/jackymean-del/revu/internal/api"
	"github.com/xuri/excelize/v2"
)

// The students workspace: filters and the total, bulk moves and marks, a
// section's roll numbers in one go, and the list as a workbook.
func TestStudentsWorkspace(t *testing.T) {
	owner, a, admin, app := setup(t)
	ctx := context.Background()
	var sectionB string
	if err := owner.QueryRow(ctx, `INSERT INTO sections (org_id, branch_id, level_id, year_id, name) VALUES ($1, $2, $3, $4, 'B') RETURNING id::text`,
		a.ID, a.BranchID, a.LevelID, a.YearID).Scan(&sectionB); err != nil {
		t.Fatal(err)
	}
	ids := map[string]string{}
	for _, n := range []string{"Asha", "Bina", "Chandra"} {
		var s api.Student
		admin.must(201, "POST", "/v1/students", api.StudentInput{AdmissionNo: "W-" + n, Name: n}).into(&s)
		ids[n] = s.Id
	}
	admin.must(201, "POST", "/v1/guardians", api.GuardianInput{StudentId: ids["Asha"], Name: "Kamala", Phone: "+91 90000 11111", IsPrimary: true})
	all := count(t, owner, `SELECT count(*) FROM students WHERE org_id = $1 AND deleted_at IS NULL`, a.ID)
	list := func(query string) api.StudentPage {
		t.Helper()
		var p api.StudentPage
		admin.must(200, "GET", "/v1/students?"+query, nil).into(&p)
		return p
	}

	t.Run("the first page says how many match, with the first contact", func(t *testing.T) {
		if p := list("limit=1"); p.Total != all || len(p.Items) != 1 {
			t.Fatalf("total %d of %d", p.Total, all)
		}
		p := list("q=W-Asha")
		if p.Total != 1 || p.Items[0].GuardianName != "Kamala" || p.Items[0].GuardianPhone != "+91 90000 11111" {
			t.Fatalf("%+v", p)
		}
	})

	t.Run("those not placed this year", func(t *testing.T) {
		if p := list("unplaced=true&yearId=" + a.YearID); p.Total != 3 {
			t.Fatalf("unplaced %d", p.Total)
		}
		admin.must(422, "GET", "/v1/students?unplaced=true", nil)
		admin.must(422, "GET", "/v1/students?status=gone", nil)
	})

	move := []string{ids["Asha"], ids["Bina"], ids["Chandra"], a.StudentID}
	t.Run("moving places the new and moves the placed, dropping the old roll number", func(t *testing.T) {
		if _, err := owner.Exec(ctx, `UPDATE enrolments SET roll_no = '7' WHERE student_id = $1`, a.StudentID); err != nil {
			t.Fatal(err)
		}
		var out api.Changed
		admin.must(200, "POST", "/v1/students/bulk", map[string]any{"ids": move, "action": "move", "sectionId": sectionB}).into(&out)
		if out.Changed != 4 {
			t.Fatalf("changed %d", out.Changed)
		}
		if p := list("sectionId=" + sectionB); p.Total != 4 {
			t.Fatalf("in B: %d", p.Total)
		}
		if p := list("levelId=" + a.LevelID + "&yearId=" + a.YearID); p.Total != 4 {
			t.Fatalf("in the level: %d", p.Total)
		}
		if n := count(t, owner, `SELECT count(*) FROM enrolments WHERE student_id = $1 AND roll_no IS NULL AND section_id = $2`, a.StudentID, sectionB); n != 1 {
			t.Fatal("the old roll number stays behind")
		}
		admin.must(200, "POST", "/v1/students/bulk", map[string]any{"ids": move, "action": "move", "sectionId": sectionB}).into(&out)
		if out.Changed != 0 {
			t.Fatalf("moving again changed %d", out.Changed)
		}
		admin.must(422, "POST", "/v1/students/bulk", map[string]any{"ids": move, "action": "move"})
	})

	t.Run("a section's roll numbers in one go", func(t *testing.T) {
		rolls := []map[string]string{{"studentId": ids["Asha"], "rollNo": "1"}, {"studentId": ids["Bina"], "rollNo": "2"}, {"studentId": ids["Chandra"], "rollNo": "3"}, {"studentId": a.StudentID, "rollNo": ""}}
		var out api.Changed
		admin.must(200, "PUT", "/v1/students/roll-numbers", map[string]any{"sectionId": sectionB, "rolls": rolls}).into(&out)
		if out.Changed != 3 {
			t.Fatalf("changed %d", out.Changed)
		}
		if n := count(t, owner, `SELECT count(*) FROM enrolments WHERE section_id = $1 AND roll_no IN ('1','2','3')`, sectionB); n != 3 {
			t.Fatalf("saved %d", n)
		}
		// Swapping two is fine; giving one twice is not.
		swap := []map[string]string{{"studentId": ids["Asha"], "rollNo": "2"}, {"studentId": ids["Bina"], "rollNo": "1"}}
		admin.must(200, "PUT", "/v1/students/roll-numbers", map[string]any{"sectionId": sectionB, "rolls": swap})
		twice := []map[string]string{{"studentId": ids["Asha"], "rollNo": "5"}, {"studentId": ids["Bina"], "rollNo": "5"}}
		admin.must(422, "PUT", "/v1/students/roll-numbers", map[string]any{"sectionId": sectionB, "rolls": twice})
		taken := []map[string]string{{"studentId": ids["Chandra"], "rollNo": "1"}}
		if p := admin.must(409, "PUT", "/v1/students/roll-numbers", map[string]any{"sectionId": sectionB, "rolls": taken}).problem(); p.Code != "enrolment.roll_taken" {
			t.Fatalf("%+v", p)
		}
	})

	t.Run("marking, removing and restoring many", func(t *testing.T) {
		var out api.Changed
		admin.must(200, "POST", "/v1/students/bulk", map[string]any{"ids": []string{ids["Asha"]}, "action": "status", "status": "left"}).into(&out)
		if out.Changed != 1 || list("status=left").Total != 1 {
			t.Fatalf("left: %d", out.Changed)
		}
		gone := []string{ids["Bina"], ids["Chandra"]}
		admin.must(200, "POST", "/v1/students/bulk", map[string]any{"ids": gone, "action": "remove"}).into(&out)
		if out.Changed != 2 || list("status=removed").Total != 2 || list("sectionId="+sectionB).Total != 2 {
			t.Fatalf("removed %d", out.Changed)
		}
		admin.must(200, "POST", "/v1/students/bulk", map[string]any{"ids": gone, "action": "restore"}).into(&out)
		if out.Changed != 2 || list("sectionId="+sectionB).Total != 4 {
			t.Fatalf("restored %d", out.Changed)
		}
		admin.must(422, "POST", "/v1/students/bulk", map[string]any{"ids": gone, "action": "explode"})
		admin.must(422, "POST", "/v1/students/bulk", map[string]any{"ids": []string{}, "action": "remove"})
	})

	t.Run("the list as a workbook", func(t *testing.T) {
		r := admin.send("GET", "/v1/students.xlsx?sectionId="+sectionB, "", nil)
		if r.code != 200 {
			t.Fatalf("status %d: %s", r.code, r.body)
		}
		f, err := excelize.OpenReader(bytes.NewReader(r.body))
		if err != nil {
			t.Fatal(err)
		}
		rows, err := f.GetRows(f.GetSheetName(0))
		if err != nil || len(rows) != 5 {
			t.Fatalf("%d rows, %v", len(rows), err)
		}
		if rows[0][0] != "Admission number" || rows[0][len(rows[0])-1] != "Family sign-in" {
			t.Fatalf("headings %v", rows[0])
		}
		found := false
		for _, row := range rows[1:] {
			if row[1] == "Asha" && row[4] == "Grade 6 B" && row[5] == "2" && row[6] == "Left" {
				found = true
			}
		}
		if !found {
			t.Fatalf("rows %v", rows)
		}
	})

	t.Run("a viewer sees the list but changes nothing", func(t *testing.T) {
		if _, err := owner.Exec(ctx, `INSERT INTO memberships (org_id, clerk_user_id, role) VALUES ($1, $2, 'viewer')`, a.ID, a.UserID+"_w"); err != nil {
			t.Fatal(err)
		}
		viewer := caller{t, app, a.UserID + "_w", a.ID}
		viewer.must(403, "POST", "/v1/students/bulk", map[string]any{"ids": move, "action": "remove"})
		viewer.must(403, "PUT", "/v1/students/roll-numbers", map[string]any{"sectionId": sectionB, "rolls": []map[string]string{{"studentId": ids["Asha"], "rollNo": "9"}}})
		viewer.must(200, "GET", "/v1/students?sectionId="+sectionB, nil)
	})
}

// An import fills the institution's own fields from columns headed with
// their labels, holding each value to its field.
func TestImportOwnFields(t *testing.T) {
	owner, _, admin, _ := setup(t)
	var s struct {
		Fields []map[string]any `json:"fields"`
		User   string           `json:"usernameField"`
	}
	admin.must(200, "GET", "/v1/student-fields", nil).into(&s)
	s.Fields = append(s.Fields, map[string]any{"key": "busRoute", "label": "Bus route", "type": "choice", "options": []string{"North", "South"}, "area": "other", "custom": true})
	admin.must(200, "PUT", "/v1/student-fields", map[string]any{"fields": s.Fields, "usernameField": s.User})

	csv := "Admission number,Name,Bus route\nI-1,Indu,north\nI-2,Isha,East\nI-3,Ivan,\n"
	var p api.ImportPreview
	admin.upload(201, "own.csv", []byte(csv), "").into(&p)
	if p.Create != 2 || p.Rejected != 1 {
		t.Fatalf("preview %+v", p)
	}
	admin.must(200, "POST", "/v1/import-jobs/"+p.Id+"/apply", nil)
	if n := count(t, owner, `SELECT count(*) FROM students WHERE admission_no = 'I-1' AND details ->> 'busRoute' = 'North'`); n != 1 {
		t.Fatal("the choice is kept in its own spelling")
	}

	// Changing only the field counts as an update, and leaves the rest.
	admin.upload(201, "again.csv", []byte("Admission number,Name,Bus route\nI-1,Indu,South\nI-3,Ivan,\n"), "").into(&p)
	if p.Update != 1 || p.Unchanged != 1 {
		t.Fatalf("again %+v", p)
	}
	admin.must(200, "POST", "/v1/import-jobs/"+p.Id+"/apply", nil)
	if n := count(t, owner, `SELECT count(*) FROM students WHERE admission_no = 'I-1' AND details ->> 'busRoute' = 'South'`); n != 1 {
		t.Fatal("the field is updated")
	}
}
