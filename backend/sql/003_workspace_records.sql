CREATE UNIQUE INDEX hk_users_login_unique ON hisaab_kitaab.users (lower(login));

ALTER TABLE hisaab_kitaab.leases
  ADD COLUMN cnic text CHECK (cnic ~ '^[0-9]{5}-[0-9]{7}-[0-9]$'),
  ADD COLUMN phone text CHECK (length(phone) BETWEEN 7 AND 24);

CREATE TABLE hisaab_kitaab.invoice_notes (
  org_id uuid NOT NULL,
  lease_id uuid NOT NULL,
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  body text NOT NULL CHECK (length(body) <= 500),
  color text NOT NULL CHECK (color ~ '^#[a-fA-F0-9]{6}$'),
  PRIMARY KEY (org_id, lease_id, month),
  FOREIGN KEY (org_id, lease_id) REFERENCES hisaab_kitaab.leases (org_id, id)
);

CREATE TABLE hisaab_kitaab.issued_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  lease_id uuid NOT NULL,
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  pdf bytea NOT NULL,
  FOREIGN KEY (org_id, lease_id) REFERENCES hisaab_kitaab.leases (org_id, id)
);
