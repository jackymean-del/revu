package choices

import (
	"net/http"

	"github.com/gofiber/fiber/v3"
	"github.com/jackc/pgx/v5"
	"github.com/jackymean-del/revu/internal/api"
	"github.com/jackymean-del/revu/internal/auth/policy"
	"github.com/jackymean-del/revu/internal/problem"
	"github.com/jackymean-del/revu/internal/tenant"
)

// overview counts, for every section of a year that the leader sees, its
// students and how many of them take each chosen subject today, so one grid
// can show every level, section and subject at once.
func overview(c fiber.Ctx) error {
	tx, err := tenant.Tx(c)
	if err != nil {
		return err
	}
	a, err := actor(c, tx)
	if err != nil {
		return err
	}
	all, branches := false, []string{}
	for _, r := range a.Roles {
		if r.Role == policy.Admin || r.Role == policy.Principal || r.Role == policy.Coordinator {
			if r.BranchID == "" {
				all = true
			}
			branches = append(branches, r.BranchID)
		}
	}
	if !all && len(branches) == 0 {
		return problem.New(http.StatusForbidden, "auth.forbidden", "Your role does not allow this here.")
	}
	ctx := c.Context()
	year := c.Query("yearId")
	rows, err := tx.Query(ctx, `
		SELECT s.id::text, count(e.id)::int
		  FROM sections s
		  LEFT JOIN enrolments e ON e.section_id = s.id AND e.deleted_at IS NULL
		  LEFT JOIN students st ON st.id = e.student_id AND st.deleted_at IS NULL
		 WHERE s.deleted_at IS NULL AND s.year_id::text = $1 AND ($2 OR s.branch_id::text = ANY($3))
		   AND (e.id IS NULL OR st.id IS NOT NULL)
		 GROUP BY s.id`, year, all, branches)
	if err != nil {
		return err
	}
	sections, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (s api.SectionCount, err error) {
		return s, r.Scan(&s.SectionId, &s.Students)
	})
	if err != nil {
		return err
	}
	rows, err = tx.Query(ctx, `
		SELECT s.id::text, c.subject_id::text, count(DISTINCT c.student_id)::int
		  FROM student_subject_choices c
		  JOIN enrolments e ON e.student_id = c.student_id AND e.year_id = c.year_id AND e.deleted_at IS NULL
		  JOIN sections s ON s.id = e.section_id AND s.deleted_at IS NULL
		  JOIN academic_years y ON y.id = c.year_id
		 WHERE c.year_id::text = $1 AND ($2 OR s.branch_id::text = ANY($3))
		   AND c.effective_from <= greatest(least(current_date, y.ends_on), y.starts_on)
		   AND (c.effective_to IS NULL OR c.effective_to >= greatest(least(current_date, y.ends_on), y.starts_on))
		 GROUP BY s.id, c.subject_id`, year, all, branches)
	if err != nil {
		return err
	}
	taking, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (t api.SubjectCount, err error) {
		return t, r.Scan(&t.SectionId, &t.SubjectId, &t.Students)
	})
	if err != nil {
		return err
	}
	if sections == nil {
		sections = []api.SectionCount{}
	}
	if taking == nil {
		taking = []api.SubjectCount{}
	}
	return c.JSON(api.ChoiceOverview{Sections: sections, Taking: taking})
}
