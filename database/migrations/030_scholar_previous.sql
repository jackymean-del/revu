-- 030_scholar_previous.sql: a child's figures from the year before, for the
-- scholar tracker, when that year's marks are not in revU (the first year an
-- institution uses it). Entered by an administrator; where it is set it is
-- used in place of the percentage worked out from revU's own marks.

CREATE TABLE scholar_previous (
  org_id uuid NOT NULL REFERENCES orgs,
  student_id uuid NOT NULL,
  year_id uuid NOT NULL,                     -- the year the figures are carried into
  pct numeric(5, 2) CHECK (pct BETWEEN 0 AND 100),
  perfect text[] NOT NULL DEFAULT '{}',      -- subjects with full marks that year
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (student_id, year_id),
  FOREIGN KEY (org_id, student_id) REFERENCES students (org_id, id),
  FOREIGN KEY (org_id, year_id) REFERENCES academic_years (org_id, id)
);
SELECT revu_tenant_table('scholar_previous');
