CREATE TABLE hisaab_kitaab.shared_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  property_id uuid NOT NULL,
  month date NOT NULL CHECK (extract(day FROM month)=1),
  title text NOT NULL,
  total bigint NOT NULL CHECK (total BETWEEN 1 AND 9999999999),
  version integer NOT NULL DEFAULT 1 CHECK (version>0),
  -- Immutable calculation inputs for each posted revision are retained in the audit event.
  recipe jsonb NOT NULL CHECK (jsonb_typeof(recipe)='array'),
  UNIQUE (org_id,property_id,id),
  FOREIGN KEY (org_id,property_id) REFERENCES hisaab_kitaab.properties (org_id,id)
);
CREATE INDEX hk_shared_period ON hisaab_kitaab.shared_bills (org_id,month,property_id);
CREATE TABLE hisaab_kitaab.bill_shares (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id uuid NOT NULL,
  property_id uuid NOT NULL,
  bill_id uuid NOT NULL,
  version integer NOT NULL,
  component text NOT NULL,
  unit_id uuid,
  lease_id uuid,
  amount bigint NOT NULL CHECK (amount BETWEEN 0 AND 9999999999),
  CHECK (lease_id IS NULL OR unit_id IS NOT NULL),
  FOREIGN KEY (org_id,property_id,bill_id) REFERENCES hisaab_kitaab.shared_bills(org_id,property_id,id),
  FOREIGN KEY (org_id,property_id,unit_id) REFERENCES hisaab_kitaab.units(org_id,property_id,id),
  FOREIGN KEY (org_id,property_id,unit_id,lease_id) REFERENCES hisaab_kitaab.leases(org_id,property_id,unit_id,id)
);
CREATE INDEX hk_bill_shares_bill ON hisaab_kitaab.bill_shares (org_id,bill_id,version);
CREATE INDEX hk_bill_shares_lease ON hisaab_kitaab.bill_shares (org_id,lease_id) WHERE lease_id IS NOT NULL;
CREATE VIEW hisaab_kitaab.current_bill_shares AS
  SELECT s.*, b.month,b.title FROM hisaab_kitaab.bill_shares s
  JOIN hisaab_kitaab.shared_bills b ON (b.id,b.org_id,b.version)=(s.bill_id,s.org_id,s.version);

CREATE TABLE hisaab_kitaab.supplier_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  property_id uuid NOT NULL,
  bill_id uuid NOT NULL,
  payer text NOT NULL CHECK (payer IN ('tenant','landlord','manager')),
  lease_id uuid,
  unit_id uuid,
  CHECK ((payer='tenant')=(lease_id IS NOT NULL) AND (unit_id IS NULL)=(lease_id IS NULL)),
  paid_on date NOT NULL,
  amount bigint NOT NULL CHECK (amount BETWEEN 1 AND 9999999999),
  note text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  void_reason text,
  FOREIGN KEY (org_id,property_id,bill_id) REFERENCES hisaab_kitaab.shared_bills(org_id,property_id,id),
  FOREIGN KEY (org_id,property_id,unit_id,lease_id) REFERENCES hisaab_kitaab.leases(org_id,property_id,unit_id,id)
);
CREATE INDEX hk_supplier_bill ON hisaab_kitaab.supplier_payments (org_id,bill_id);
CREATE INDEX hk_supplier_lease ON hisaab_kitaab.supplier_payments (org_id,lease_id,paid_on) WHERE lease_id IS NOT NULL;
