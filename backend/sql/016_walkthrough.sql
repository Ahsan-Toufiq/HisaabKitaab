ALTER TABLE hisaab_kitaab.deposit_events DROP CONSTRAINT deposit_events_kind_check,
 ADD CHECK(kind IN ('received','returned','increased','deducted','waived','applied'));
ALTER TABLE hisaab_kitaab.shared_bills ADD COLUMN provider text NOT NULL DEFAULT '';
ALTER TABLE hisaab_kitaab.utility_schedules ADD COLUMN provider text NOT NULL DEFAULT '',
 ADD COLUMN payer text CHECK(payer IN ('manager','tenant','landlord')), ADD COLUMN payer_lease uuid,
 ADD FOREIGN KEY(org_id,payer_lease) REFERENCES hisaab_kitaab.leases(org_id,id),
 ADD CHECK ((payer IS NOT DISTINCT FROM 'tenant')=(payer_lease IS NOT NULL));
ALTER TABLE hisaab_kitaab.utility_revisions ADD COLUMN provider text NOT NULL DEFAULT '',
 ADD COLUMN payer text CHECK(payer IN ('manager','tenant','landlord')), ADD COLUMN payer_lease uuid,
 ADD FOREIGN KEY(org_id,payer_lease) REFERENCES hisaab_kitaab.leases(org_id,id),
 ADD CHECK ((payer IS NOT DISTINCT FROM 'tenant')=(payer_lease IS NOT NULL));
ALTER TABLE hisaab_kitaab.identity_files ADD COLUMN uploaded_at timestamptz,
 ADD COLUMN valid_from date, ADD COLUMN valid_until date, ADD COLUMN remind_days integer CHECK(remind_days BETWEEN 0 AND 730),
 ADD CHECK(valid_from IS NULL OR valid_until IS NULL OR valid_from<=valid_until);
UPDATE hisaab_kitaab.identity_files f SET uploaded_at=(SELECT max(created_at) FROM hisaab_kitaab.audit_events a
 WHERE a.org_id=f.org_id AND a.details->>'lease'=f.lease_id::text AND a.details->>'slot'=f.slot AND a.action IN ('agreement.saved','identity.saved'));
ALTER TABLE hisaab_kitaab.identity_files ALTER COLUMN uploaded_at SET DEFAULT now();
CREATE TABLE hisaab_kitaab.document_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, lease_id uuid NOT NULL, slot text NOT NULL,
 media_type text NOT NULL, content bytea NOT NULL, uploaded_at timestamptz,valid_from date,valid_until date,
 FOREIGN KEY(org_id,lease_id) REFERENCES hisaab_kitaab.leases(org_id,id));
CREATE INDEX document_versions_by_lease ON hisaab_kitaab.document_versions(org_id,lease_id,slot,uploaded_at DESC);
