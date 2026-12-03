// Package org serves the organisations a person belongs to. Creating and
// editing an organisation arrives with the setup wizard (v1.10).
package org

import (
	"slices"

	"github.com/gofiber/fiber/v3"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackymean-del/revu/internal/api"
	"github.com/jackymean-del/revu/internal/edu"
	"github.com/jackymean-del/revu/internal/platform"
)

// Me answers who is signed in and lists their organisations through
// revu_my_orgs, which returns only their own memberships. First it claims
// any invitation for an address the sign-in service says this person has
// verified, so an invited person lands in their organisation on first
// sign-in.
func Me(pool *pgxpool.Pool, o platform.Options) fiber.Handler {
	return func(c fiber.Ctx) error {
		who, err := platform.Who(c, o)
		if err != nil {
			return err
		}
		user := who.User
		ctx := c.Context()
		claim := func() error {
			if len(who.Emails) == 0 {
				return nil
			}
			var n int
			return pool.QueryRow(ctx, `SELECT revu_claim_invitations($1, $2)`, user, who.Emails).Scan(&n)
		}
		list := func() ([]api.MyOrg, error) {
			rows, err := pool.Query(ctx, `SELECT id::text, name, preset, roles, coalesce(staff_id::text, ''), setup_done FROM revu_my_orgs($1)`, user)
			if err != nil {
				return nil, err
			}
			orgs, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (api.MyOrg, error) {
				var o api.MyOrg
				var roles []string
				err := row.Scan(&o.Id, &o.Name, &o.Preset, &roles, &o.StaffId, &o.SetupDone)
				for _, ro := range roles {
					o.Roles = append(o.Roles, api.MyOrgRoles(ro))
				}
				return o, err
			})
			if orgs == nil {
				orgs = []api.MyOrg{}
			}
			return orgs, err
		}
		if err := claim(); err != nil {
			return err
		}
		orgs, err := list()
		if err != nil {
			return err
		}
		// Someone given an organization's edU pack on bhusku.com finds its
		// institution here: made for its administrator, joined by its users.
		adminOrg := ""
		for _, mo := range orgs {
			if slices.Contains(mo.Roles, api.MyOrgRoles("admin")) {
				adminOrg = mo.Id
				break
			}
		}
		if edu.Place(ctx, o.Owner, c.Get(fiber.HeaderAuthorization), user, who.Emails, len(orgs) > 0, adminOrg) {
			if err := claim(); err != nil {
				return err
			}
			if orgs, err = list(); err != nil {
				return err
			}
		}
		groups, err := platform.GroupsOf(c.Context(), o.Owner, who.Emails)
		if err != nil {
			return err
		}
		return c.JSON(api.Me{UserId: user, Orgs: orgs, PlatformOwner: platform.IsOwner(who, o.Owners), Groups: groups})
	}
}
