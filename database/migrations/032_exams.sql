-- 032_exams.sql: an exam such as Unit test 1 or Half yearly, held in one
-- term, gathers the papers of every level and subject under one name.
--
-- Its kind is the institution's own word (Unit test, Weekly test, Annual)
-- and counts in results as one of the kinds a scheme reads. Each paper is an
-- assessment pointing at its exam, with its own day and total marks; it
-- waits as a draft until it is published, one by one or all at once.
--
-- marks_plan is how marks will be entered once the paper's question set is
-- final (by question, bit, section or total); until then, one total.

CREATE TABLE exams (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  org_id uuid NOT NULL REFERENCES orgs,
  period_id uuid NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  kind text NOT NULL CHECK (kind IN ('periodic_test', 'midterm', 'term_end')),
  kind_name text NOT NULL CHECK (btrim(kind_name) <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, period_id) REFERENCES periods (org_id, id)
);
CREATE UNIQUE INDEX exams_name ON exams (period_id, lower(name)) WHERE deleted_at IS NULL;
SELECT revu_tenant_table('exams');

ALTER TABLE assessments ADD COLUMN exam_id uuid;
ALTER TABLE assessments ADD CONSTRAINT assessments_exam FOREIGN KEY (org_id, exam_id) REFERENCES exams (org_id, id);
CREATE UNIQUE INDEX assessments_exam_paper ON assessments (exam_id, level_id, subject_id) WHERE deleted_at IS NULL AND exam_id IS NOT NULL;
ALTER TABLE assessments ADD COLUMN marks_plan text CHECK (marks_plan IN ('questions', 'bits', 'sections', 'total'));
