ALTER TABLE hisaab_kitaab.shared_bills ADD COLUMN cancelled_reason text CHECK (length(cancelled_reason) BETWEEN 3 AND 500);
CREATE OR REPLACE VIEW hisaab_kitaab.current_bill_shares AS
  SELECT s.*, b.month,b.title FROM hisaab_kitaab.bill_shares s
  JOIN hisaab_kitaab.shared_bills b ON (b.id,b.org_id,b.version)=(s.bill_id,s.org_id,s.version)
  WHERE b.cancelled_reason IS NULL;
