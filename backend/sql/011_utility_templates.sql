ALTER TABLE hisaab_kitaab.utility_schedules ADD COLUMN title text, ADD COLUMN template jsonb,
 ADD COLUMN occupied_only boolean NOT NULL DEFAULT false,
 ADD CHECK ((title IS NULL)=(template IS NULL));
CREATE INDEX hk_utility_series_history ON hisaab_kitaab.shared_bills(org_id,series_id,month DESC);
