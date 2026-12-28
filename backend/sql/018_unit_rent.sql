CREATE TABLE hisaab_kitaab.unit_rent_terms (
  org_id uuid NOT NULL,
  property_id uuid NOT NULL,
  unit_id uuid NOT NULL,
  effective_month date NOT NULL CHECK(extract(day FROM effective_month)=1),
  amount bigint NOT NULL CHECK(amount BETWEEN 0 AND 9999999999),
  PRIMARY KEY(org_id,unit_id,effective_month),
  FOREIGN KEY(org_id,property_id,unit_id) REFERENCES hisaab_kitaab.units(org_id,property_id,id) ON DELETE CASCADE
);

INSERT INTO hisaab_kitaab.unit_rent_terms
SELECT l.org_id,l.property_id,l.unit_id,t.effective_month,t.amount
FROM hisaab_kitaab.rent_terms t JOIN hisaab_kitaab.leases l ON (l.org_id,l.id)=(t.org_id,t.lease_id);

CREATE VIEW hisaab_kitaab.lease_rent_schedule AS
SELECT l.org_id,l.id AS lease_id,l.start_month AS effective_month,r.amount
FROM hisaab_kitaab.leases l CROSS JOIN LATERAL (
 SELECT amount FROM hisaab_kitaab.unit_rent_terms WHERE org_id=l.org_id AND unit_id=l.unit_id
 AND effective_month<=l.start_month ORDER BY effective_month DESC LIMIT 1
) r
UNION ALL
SELECT l.org_id,l.id,r.effective_month,r.amount FROM hisaab_kitaab.leases l
JOIN hisaab_kitaab.unit_rent_terms r ON r.org_id=l.org_id AND r.unit_id=l.unit_id
 AND r.effective_month>l.start_month AND (l.end_month IS NULL OR r.effective_month<=l.end_month);
