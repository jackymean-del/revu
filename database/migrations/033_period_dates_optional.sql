-- 033_period_dates_optional.sql: a term may be named before its days are
-- known. Where a day is needed and the term has none, the year's is used.

ALTER TABLE periods ALTER COLUMN starts_on DROP NOT NULL;
ALTER TABLE periods ALTER COLUMN ends_on DROP NOT NULL;
