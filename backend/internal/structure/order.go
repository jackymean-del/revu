package structure

import (
	"net/http"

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

// orderPeriods numbers the terms of a year in the order given, so they are
// moved up and down rather than numbered by hand. The list must hold every
// live term of the year once.
func orderPeriods(c fiber.Ctx) error {
	tx, err := tenant.Tx(c)
	if err != nil {
		return err
	}
	m, _ := tenant.MemberFrom(c)
	if err := policy.Check(m.Actor(), policy.StructureWrite, policy.Target{}); err != nil {
		return err
	}
	var in api.PeriodOrder
	if err := httpx.Decode(c, &in); err != nil {
		return err
	}
	ctx := c.Context()
	if !records.UUIDShape.MatchString(in.YearId) {
		return problem.Invalid(api.FieldError{Field: "yearId", Code: "unknown", Message: "Not an id."})
	}
	var live []string
	rows, err := tx.Query(ctx, `SELECT id::text FROM periods WHERE year_id = $1::uuid AND deleted_at IS NULL`, in.YearId)
	if err != nil {
		return err
	}
	live, err = pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	seen := map[string]bool{}
	for _, id := range in.Ids {
		seen[id] = true
	}
	ok := len(seen) == len(in.Ids) && len(in.Ids) == len(live)
	for _, id := range live {
		ok = ok && seen[id]
	}
	if !ok {
		return problem.New(http.StatusConflict, "structure.order_stale", "The terms changed meanwhile. Reload and try again.")
	}
	// Out of the way first, so no two share a number on the way.
	if _, err := tx.Exec(ctx, `UPDATE periods SET seq = seq + 1000 WHERE year_id = $1::uuid AND deleted_at IS NULL`, in.YearId); err != nil {
		return err
	}
	for i, id := range in.Ids {
		if _, err := tx.Exec(ctx, `UPDATE periods SET seq = $2, updated_at = now() WHERE id = $1::uuid`, id, i+1); err != nil {
			return err
		}
	}
	if err := audit.Record(c, audit.Entry{Action: "update", Entity: "periods", EntityID: "", After: in}); err != nil {
		return err
	}
	rows, err = tx.Query(ctx, `SELECT id::text, year_id::text, name, seq, kind, coalesce(starts_on::text, ''), coalesce(ends_on::text, ''), ''
		FROM periods WHERE year_id = $1::uuid AND deleted_at IS NULL ORDER BY seq`, in.YearId)
	if err != nil {
		return err
	}
	list, err := pgx.CollectRows(rows, periods.Scan)
	if err != nil {
		return err
	}
	return c.JSON(list)
}
