-- 031_edu_orgs.sql: the revU institution that stands for an organization's
-- edU pack (bhusku's one subscription for every app).
--
-- When the administrator named on an edU pack first opens revU, revU makes
-- the institution for them, named as on the pack, and records it here; the
-- people the pack covers then join it when they open revU. A platform table:
-- the server reaches it only through the owner account.

CREATE TABLE edu_orgs (
  pack_id text PRIMARY KEY CHECK (btrim(pack_id) <> ''),
  org_id uuid NOT NULL REFERENCES orgs,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX edu_orgs_org ON edu_orgs (org_id);
ALTER TABLE edu_orgs ENABLE ROW LEVEL SECURITY;
