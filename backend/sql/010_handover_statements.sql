ALTER TABLE hisaab_kitaab.issued_invoices ADD COLUMN filename text;
CREATE TABLE hisaab_kitaab.handovers(
 org_id uuid NOT NULL,property_id uuid NOT NULL,unit_id uuid NOT NULL, departing_id uuid NOT NULL,
 month date NOT NULL, recipient text NOT NULL CHECK(recipient IN ('outgoing','property','incoming')),
 incoming_id uuid,PRIMARY KEY(org_id,unit_id,month),
 FOREIGN KEY(org_id,property_id,unit_id,departing_id) REFERENCES hisaab_kitaab.leases(org_id,property_id,unit_id,id),
 FOREIGN KEY(org_id,property_id,unit_id,incoming_id) REFERENCES hisaab_kitaab.leases(org_id,property_id,unit_id,id)
);
ALTER TABLE hisaab_kitaab.bill_shares ADD COLUMN handover_month date,
 ADD FOREIGN KEY(org_id,unit_id,handover_month) REFERENCES hisaab_kitaab.handovers(org_id,unit_id,month);
CREATE VIEW hisaab_kitaab.allocated_shares AS
 SELECT s.id,s.org_id,s.property_id,s.bill_id,s.version,s.component,s.unit_id,coalesce(s.lease_id,h.incoming_id) AS lease_id,s.amount,
 greatest(b.month,l.start_month) AS month,b.month AS service_month,b.title,h.recipient
 FROM hisaab_kitaab.bill_shares s JOIN hisaab_kitaab.shared_bills b ON (b.org_id,b.id,b.version)=(s.org_id,s.bill_id,s.version)
 LEFT JOIN hisaab_kitaab.handovers h ON (h.org_id,h.unit_id,h.month)=(s.org_id,s.unit_id,s.handover_month) AND h.recipient='incoming'
 LEFT JOIN hisaab_kitaab.leases l ON l.id=h.incoming_id
 WHERE b.cancelled_reason IS NULL;
ALTER TABLE hisaab_kitaab.shared_bills ADD COLUMN occupied_only boolean NOT NULL DEFAULT false,
 ADD COLUMN applied_recipe jsonb;
