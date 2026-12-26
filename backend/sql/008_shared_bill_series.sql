ALTER TABLE hisaab_kitaab.shared_bills ADD COLUMN series_id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX hk_shared_series_period ON hisaab_kitaab.shared_bills(org_id,property_id,series_id,month)
  WHERE cancelled_reason IS NULL;
