ALTER TABLE hisaab_kitaab.leases
  ADD UNIQUE (org_id, property_id, unit_id, id);

ALTER TABLE hisaab_kitaab.rule_targets ADD COLUMN lease_id uuid;

ALTER TABLE hisaab_kitaab.rule_targets
  ADD FOREIGN KEY (org_id, property_id, unit_id, lease_id)
  REFERENCES hisaab_kitaab.leases (org_id, property_id, unit_id, id);
