package people_test

import (
	"bytes"
	"context"
	"mime/multipart"
	"testing"

	"github.com/jackymean-del/revu/internal/api"
	"github.com/xuri/excelize/v2"
)

// staffUpload sends a staff list, checked only or applied.
func (c caller) staffUpload(code int, csv string, apply bool) api.StaffImport {
	c.t.Helper()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	part, _ := w.CreateFormFile("file", "staff.csv")
	_, _ = part.Write([]byte(csv))
	if apply {
		_ = w.WriteField("apply", "true")
	}
	_ = w.Close()
	r := c.send("POST", "/v1/staff/import", w.FormDataContentType(), &buf)
	if r.code != code {
		c.t.Fatalf("staff import: status %d, want %d: %s", r.code, code, r.body)
	}
	var out api.StaffImport
	r.into(&out)
	return out
}

// A staff list comes in from a spreadsheet, checked first; rows match who
// is here by employee number, email or a name only one person has.
func TestStaffWorkspace(t *testing.T) {
	owner, a, admin, app := setup(t)
	ctx := context.Background()

	list := "Name,Designation,Emp ID,Email,Mobile,Blood group\n" +
		"Asha Rao,Principal,,asha@example.test,,\n" + // matches the seeded Asha by email
		"Binod Das,TGT,E-1,binod@example.test,+91 90000 22222,\n" +
		"Chitra Sen,PRT,E-2,,,\n" +
		"Dinesh,PGT,E-1,,,\n" + // employee number given twice
		"Esha,PRT,,not-an-email,,\n" +
		",,,,,\n"
	out := admin.staffUpload(200, list, false)
	if out.Rows != 5 || out.Create != 2 || out.Update != 1 || out.Rejected != 2 || out.Applied {
		t.Fatalf("check %+v", out)
	}
	if len(out.UnknownColumns) != 1 || out.UnknownColumns[0] != "Blood group" {
		t.Fatalf("unknown %v", out.UnknownColumns)
	}
	if n := count(t, owner, `SELECT count(*) FROM staff WHERE org_id = $1`, a.ID); n != 1 {
		t.Fatalf("checking changed something: %d", n)
	}
	out = admin.staffUpload(200, list, true)
	if !out.Applied || count(t, owner, `SELECT count(*) FROM staff WHERE org_id = $1 AND deleted_at IS NULL`, a.ID) != 3 {
		t.Fatalf("apply %+v", out)
	}
	if count(t, owner, `SELECT count(*) FROM staff WHERE id = $1 AND designation = 'Principal' AND clerk_user_id IS NOT NULL`, a.StaffID) != 1 {
		t.Fatal("the match is updated and keeps its sign-in")
	}
	// Again: nothing new, and blank cells keep what is there.
	again := admin.staffUpload(200, "Name,Employee number,Phone\nBinod Das,E-1,\nChitra Sen,E-2,+91 90000 33333\n", false)
	if again.Unchanged != 1 || again.Update != 1 || again.Create != 0 {
		t.Fatalf("again %+v", again)
	}
	admin.staffUpload(422, "Designation\nTGT\n", false)

	var facts []api.StaffFact
	admin.must(200, "GET", "/v1/staff/facts", nil).into(&facts)
	for _, f := range facts {
		if f.StaffId == a.StaffID && (!f.SignsIn || f.Teaches != 1) {
			t.Fatalf("facts %+v", f)
		}
	}

	var staff []api.Staff
	admin.must(200, "GET", "/v1/staff", nil).into(&staff)
	ids := []string{}
	for _, s := range staff {
		ids = append(ids, s.Id)
	}
	var changed api.Changed
	admin.must(200, "POST", "/v1/staff/bulk", map[string]any{"ids": ids, "action": "remove"}).into(&changed)
	if changed.Changed != 2 || changed.Skipped != 1 {
		t.Fatalf("remove %+v: Asha still teaches", changed)
	}
	admin.must(200, "POST", "/v1/staff/bulk", map[string]any{"ids": ids, "action": "restore"}).into(&changed)
	if changed.Changed != 2 {
		t.Fatalf("restore %+v", changed)
	}
	admin.must(422, "POST", "/v1/staff/bulk", map[string]any{"ids": ids, "action": "move"})

	r := admin.send("GET", "/v1/staff.xlsx", "", nil)
	f, err := excelize.OpenReader(bytes.NewReader(r.body))
	if err != nil {
		t.Fatal(err)
	}
	rows, _ := f.GetRows("Staff")
	if len(rows) != 4 || rows[1][0] != "Asha Rao" || rows[1][5] != "Yes" || rows[1][6] != "1" {
		t.Fatalf("workbook %v", rows)
	}

	if _, err := owner.Exec(ctx, `INSERT INTO memberships (org_id, clerk_user_id, role) VALUES ($1, $2, 'viewer')`, a.ID, a.UserID+"_s"); err != nil {
		t.Fatal(err)
	}
	viewer := caller{t, app, a.UserID + "_s", a.ID}
	viewer.staffUpload(403, list, false)
	viewer.must(403, "POST", "/v1/staff/bulk", map[string]any{"ids": ids, "action": "remove"})
	if r := viewer.send("GET", "/v1/staff.xlsx", "", nil); r.code != 403 {
		t.Fatalf("viewer export %d", r.code)
	}
}
