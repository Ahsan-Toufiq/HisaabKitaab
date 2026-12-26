CREATE OR REPLACE VIEW hisaab_kitaab.allocated_shares AS
 SELECT s.id,s.org_id,s.property_id,s.bill_id,s.version,s.component,s.unit_id,
 coalesce(s.lease_id,CASE WHEN h.recipient='incoming' THEN h.incoming_id END) AS lease_id,s.amount,
 CASE WHEN h.recipient='outgoing' THEN least(b.month,l.end_month) ELSE greatest(b.month,l.start_month) END AS month,
 b.month AS service_month,b.title,h.recipient
 FROM hisaab_kitaab.bill_shares s JOIN hisaab_kitaab.shared_bills b ON (b.org_id,b.id,b.version)=(s.org_id,s.bill_id,s.version)
 LEFT JOIN hisaab_kitaab.handovers h ON (h.org_id,h.unit_id,h.month)=(s.org_id,s.unit_id,s.handover_month)
 LEFT JOIN hisaab_kitaab.leases l ON l.id=CASE h.recipient WHEN 'incoming' THEN h.incoming_id WHEN 'outgoing' THEN h.departing_id END
 WHERE b.cancelled_reason IS NULL;
