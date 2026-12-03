// Package edu places people given an organization's edU pack (bhusku's one
// subscription for every app, run from bhusku.com) into revU.
//
// bhusku's server says, for the signed-in person, whether an edU pack covers
// them, for which organization, and whether they are its administrator or
// one of its users. The first time the administrator opens revU, revU makes
// the institution for them, named as on the pack, with them as its
// administrator. Users of the pack join that institution as teachers when
// they open revU. Both arrive through ordinary invitations, claimed on
// sign-in, so revU's own rules and audit apply.
package edu

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackymean-del/revu/internal/seed"
)

// Status is what bhusku's server says about the person's edU pack.
type Status struct {
	Active      bool     `json:"active"`
	Source      string   `json:"source"` // team, owner, member, trial
	Role        string   `json:"role"`   // admin or member
	Kind        string   `json:"kind"`   // institution or personal
	Institution string   `json:"institution"`
	PackID      string   `json:"packId"`
	Apps        []string `json:"apps"`
}

func statusURL() string {
	if v := strings.TrimSpace(os.Getenv("EDU_STATUS_URL")); v != "" {
		return v
	}
	return "https://schedu-production.up.railway.app/api/v1/edu/status"
}

var client = &http.Client{Timeout: 5 * time.Second}

// Fetch asks bhusku's server about the person, with their own sign-in token
// (the same bhusku account signs in to both). A variable so tests can stand
// in for it.
var Fetch = func(ctx context.Context, authorization string) (Status, error) {
	var st Status
	if !strings.HasPrefix(authorization, "Bearer ") {
		return st, errors.New("no sign-in token")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, statusURL(), nil)
	if err != nil {
		return st, err
	}
	req.Header.Set("Authorization", authorization)
	res, err := client.Do(req)
	if err != nil {
		return st, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return st, errors.New("edU status: " + res.Status)
	}
	return st, json.NewDecoder(res.Body).Decode(&st)
}

// Covers says whether a status gives a place in an organization's revU
// institution: an active institution pack that includes revU. Pure.
func Covers(st Status) bool {
	if !st.Active || st.Kind != "institution" || st.PackID == "" || strings.TrimSpace(st.Institution) == "" {
		return false
	}
	if st.Role != "admin" && st.Role != "member" {
		return false
	}
	return st.Apps == nil || slices.Contains(st.Apps, "revu")
}

// checked remembers, for people who already belong to an institution, that
// their pack was looked at recently, so bhusku's server is not asked on
// every page.
var checked sync.Map // user id -> time.Time

const recheck = 30 * time.Minute

// Place makes sure the person has their place in the institution for their
// edU pack, and reports whether it added an invitation to claim. hasOrgs
// says whether they already belong to some institution; myAdminOrg is one
// they administer ("" if none). Failures are logged, never returned: revU
// works as before without bhusku's server.
func Place(ctx context.Context, owner *pgxpool.Pool, authorization, user string, emails []string, hasOrgs bool, myAdminOrg string) bool {
	if len(emails) == 0 {
		return false
	}
	if hasOrgs {
		if t, ok := checked.Load(user); ok && time.Since(t.(time.Time)) < recheck {
			return false
		}
		checked.Store(user, time.Now())
	}
	st, err := Fetch(ctx, authorization)
	if err != nil {
		slog.Debug("edU status not read", "err", err)
		return false
	}
	if !Covers(st) {
		return false
	}
	added, err := place(ctx, owner, st, user, emails, hasOrgs, myAdminOrg)
	if err != nil {
		slog.Warn("edU: could not place the person", "err", err, "pack", st.PackID)
		return false
	}
	return added
}

func place(ctx context.Context, owner *pgxpool.Pool, st Status, user string, emails []string, hasOrgs bool, myAdminOrg string) (bool, error) {
	email := emails[0]
	var orgID string
	err := owner.QueryRow(ctx, `SELECT e.org_id::text FROM edu_orgs e JOIN orgs o ON o.id = e.org_id
		WHERE e.pack_id = $1 AND o.deleted_at IS NULL`, st.PackID).Scan(&orgID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return false, err
	}

	if orgID == "" {
		if st.Role != "admin" {
			return false, nil // the administrator has not opened revU yet
		}
		if myAdminOrg != "" {
			// They already run an institution in revU: that one stands for the pack.
			_, err := owner.Exec(ctx, `INSERT INTO edu_orgs (pack_id, org_id) VALUES ($1, $2::uuid) ON CONFLICT DO NOTHING`, st.PackID, myAdminOrg)
			return false, err
		}
		if hasOrgs {
			return false, nil // they belong elsewhere and run nothing: leave it to them
		}
		id, _, err := seed.CreateOrg(ctx, owner, strings.TrimSpace(st.Institution), "school", email)
		if err != nil {
			return false, err
		}
		if _, err := owner.Exec(ctx, `INSERT INTO edu_orgs (pack_id, org_id) VALUES ($1, $2::uuid)`, st.PackID, id); err != nil {
			return false, err
		}
		slog.Info("edU: institution made for a pack", "pack", st.PackID, "org", id)
		return true, nil
	}

	// The institution exists: give the person their place, once. Any earlier
	// invitation for them (open, taken up, or withdrawn) means they were given
	// it already; if the institution then removed them, that stands.
	var known bool
	if err := owner.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM memberships WHERE org_id = $1::uuid AND clerk_user_id = $2)
		OR EXISTS(SELECT 1 FROM invitations WHERE org_id = $1::uuid AND email = ANY($3))`, orgID, user, emails).Scan(&known); err != nil {
		return false, err
	}
	if known {
		return false, nil
	}
	role := "teacher"
	if st.Role == "admin" {
		role = "admin"
	}
	tag, err := owner.Exec(ctx, `INSERT INTO invitations (org_id, email, role, invited_by)
		VALUES ($1::uuid, lower(btrim($2)), $3::member_role, 'edu') ON CONFLICT DO NOTHING`, orgID, email, role)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() > 0, nil
}
