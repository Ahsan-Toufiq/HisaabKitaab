CREATE TABLE hisaab_kitaab.utility_revisions(
 org_id uuid NOT NULL,property_id uuid NOT NULL,series_id uuid NOT NULL,effective_month date NOT NULL,
 title text NOT NULL,template jsonb NOT NULL,occupied_only boolean NOT NULL,
 PRIMARY KEY(org_id,property_id,series_id,effective_month),
 FOREIGN KEY(org_id,property_id,series_id) REFERENCES hisaab_kitaab.utility_schedules(org_id,property_id,series_id)
);
