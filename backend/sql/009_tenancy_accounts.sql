ALTER TABLE hisaab_kitaab.units ADD COLUMN floor text NOT NULL DEFAULT '';
ALTER TABLE hisaab_kitaab.leases ADD COLUMN move_in date, ADD COLUMN move_out date,
  ADD COLUMN deposit_agreed bigint NOT NULL DEFAULT 0 CHECK(deposit_agreed BETWEEN 0 AND 9999999999),
  ADD CHECK(move_out IS NULL OR move_in IS NULL OR move_out>=move_in);
ALTER TABLE hisaab_kitaab.charge_rules ADD COLUMN credit boolean NOT NULL DEFAULT false;
ALTER TABLE hisaab_kitaab.expenses ADD COLUMN credit boolean NOT NULL DEFAULT false;
ALTER TABLE hisaab_kitaab.movements ADD COLUMN method text NOT NULL DEFAULT '';
CREATE TABLE hisaab_kitaab.deposit_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, lease_id uuid NOT NULL,
 occurred_on date NOT NULL, kind text NOT NULL CHECK(kind IN ('received','returned')),
 amount bigint NOT NULL CHECK(amount BETWEEN 1 AND 9999999999), note text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(org_id,lease_id) REFERENCES hisaab_kitaab.leases(org_id,id)
);
CREATE INDEX hk_deposit_history ON hisaab_kitaab.deposit_events(org_id,lease_id,occurred_on);
CREATE TABLE hisaab_kitaab.identity_files (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, lease_id uuid NOT NULL,
 slot text NOT NULL CHECK(slot IN ('front','back','document')), media_type text NOT NULL,
 content bytea NOT NULL CHECK(octet_length(content) BETWEEN 1 AND 5242880),
 UNIQUE(org_id,lease_id,slot), FOREIGN KEY(org_id,lease_id) REFERENCES hisaab_kitaab.leases(org_id,id)
);
CREATE TABLE hisaab_kitaab.utility_schedules (
 org_id uuid NOT NULL,property_id uuid NOT NULL,series_id uuid NOT NULL,start_month date NOT NULL,end_month date,
 PRIMARY KEY(org_id,property_id,series_id), FOREIGN KEY(org_id,property_id) REFERENCES hisaab_kitaab.properties(org_id,id),
 CHECK(end_month IS NULL OR end_month>=start_month)
);
