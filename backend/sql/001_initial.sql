CREATE TABLE hisaab_kitaab.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hisaab_kitaab.properties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES hisaab_kitaab.organizations,
  name text NOT NULL,
  address text NOT NULL,
  UNIQUE (org_id, id),
  UNIQUE (org_id, name)
);

CREATE TABLE hisaab_kitaab.units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  property_id uuid NOT NULL,
  label text NOT NULL,
  FOREIGN KEY (org_id, property_id) REFERENCES hisaab_kitaab.properties (org_id, id),
  UNIQUE (org_id, property_id, id),
  UNIQUE (org_id, property_id, label)
);

CREATE TABLE hisaab_kitaab.leases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  property_id uuid NOT NULL,
  unit_id uuid NOT NULL,
  resident text NOT NULL,
  start_month date NOT NULL CHECK (extract(day FROM start_month) = 1),
  end_month date CHECK (extract(day FROM end_month) = 1 AND end_month >= start_month),
  UNIQUE (org_id, id),
  UNIQUE (org_id, property_id, unit_id, start_month),
  FOREIGN KEY (org_id, property_id, unit_id) REFERENCES hisaab_kitaab.units (org_id, property_id, id)
);

CREATE TABLE hisaab_kitaab.rent_terms (
  org_id uuid NOT NULL,
  lease_id uuid NOT NULL,
  effective_month date NOT NULL CHECK (extract(day FROM effective_month) = 1),
  amount bigint NOT NULL CHECK (amount BETWEEN 0 AND 9999999999),
  PRIMARY KEY (org_id, lease_id, effective_month),
  FOREIGN KEY (org_id, lease_id) REFERENCES hisaab_kitaab.leases (org_id, id)
);

CREATE TABLE hisaab_kitaab.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES hisaab_kitaab.organizations,
  lease_id uuid,
  name text NOT NULL,
  login text NOT NULL,
  password_hash text,
  role text NOT NULL CHECK (role IN ('platform', 'admin', 'manager', 'resident')),
  permissions text[] NOT NULL DEFAULT '{}'
    CHECK (permissions <@ ARRAY['billing', 'payments', 'invoices']::text[]),
  active boolean NOT NULL DEFAULT true,
  CHECK ((role = 'platform') = (org_id IS NULL)),
  CHECK ((role = 'resident') = (lease_id IS NOT NULL)),
  CHECK (role = 'manager' OR cardinality(permissions) = 0),
  FOREIGN KEY (org_id, lease_id) REFERENCES hisaab_kitaab.leases (org_id, id),
  UNIQUE NULLS NOT DISTINCT (org_id, login)
);

CREATE TABLE hisaab_kitaab.invitations (
  digest text PRIMARY KEY,
  user_id uuid NOT NULL UNIQUE REFERENCES hisaab_kitaab.users,
  expires_at timestamptz NOT NULL
);

CREATE TABLE hisaab_kitaab.sessions (
  digest text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES hisaab_kitaab.users,
  expires_at timestamptz NOT NULL
);
CREATE INDEX hk_sessions_expiry ON hisaab_kitaab.sessions (expires_at);
CREATE INDEX hk_sessions_user ON hisaab_kitaab.sessions (user_id);

CREATE TABLE hisaab_kitaab.rate_limits (
  bucket text PRIMARY KEY,
  hits integer NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX hk_limits_expiry ON hisaab_kitaab.rate_limits (expires_at);

CREATE TABLE hisaab_kitaab.charge_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  property_id uuid NOT NULL,
  title text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('fixed','variable')),
  amount bigint CHECK (amount BETWEEN 0 AND 9999999999),
  interval_months integer NOT NULL CHECK (interval_months BETWEEN 1 AND 60),
  start_month date NOT NULL CHECK (extract(day FROM start_month) = 1),
  end_month date CHECK (extract(day FROM end_month) = 1 AND end_month >= start_month),
  CHECK ((kind = 'fixed') = (amount IS NOT NULL)),
  UNIQUE (org_id, property_id, id),
  FOREIGN KEY (org_id, property_id) REFERENCES hisaab_kitaab.properties (org_id, id)
);

CREATE TABLE hisaab_kitaab.rule_targets (
  org_id uuid NOT NULL,
  property_id uuid NOT NULL,
  rule_id uuid NOT NULL,
  unit_id uuid NOT NULL,
  weight integer NOT NULL CHECK (weight BETWEEN 1 AND 10000),
  PRIMARY KEY (org_id, property_id, rule_id, unit_id),
  FOREIGN KEY (org_id, property_id, rule_id) REFERENCES hisaab_kitaab.charge_rules (org_id, property_id, id),
  FOREIGN KEY (org_id, property_id, unit_id) REFERENCES hisaab_kitaab.units (org_id, property_id, id)
);
CREATE INDEX hk_targets_unit ON hisaab_kitaab.rule_targets (org_id, property_id, unit_id);

CREATE TABLE hisaab_kitaab.variable_entries (
  org_id uuid NOT NULL,
  property_id uuid NOT NULL,
  rule_id uuid NOT NULL,
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  amount bigint NOT NULL CHECK (amount BETWEEN 0 AND 9999999999),
  reading text NOT NULL DEFAULT '',
  PRIMARY KEY (org_id, property_id, rule_id, month),
  FOREIGN KEY (org_id, property_id, rule_id) REFERENCES hisaab_kitaab.charge_rules (org_id, property_id, id)
);

CREATE TABLE hisaab_kitaab.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  lease_id uuid NOT NULL,
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  title text NOT NULL,
  amount bigint NOT NULL CHECK (amount BETWEEN 1 AND 9999999999),
  FOREIGN KEY (org_id, lease_id) REFERENCES hisaab_kitaab.leases (org_id, id)
);
CREATE INDEX hk_expenses_lease_month ON hisaab_kitaab.expenses (org_id, lease_id, month);

CREATE TABLE hisaab_kitaab.movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  lease_id uuid NOT NULL,
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  kind text NOT NULL CHECK (kind IN ('payment', 'adjustment')),
  amount bigint NOT NULL CHECK (amount BETWEEN -9999999999 AND 9999999999 AND amount <> 0),
  CHECK (kind <> 'payment' OR amount > 0),
  note text NOT NULL,
  received_on date,
  CHECK ((kind = 'payment') = (received_on IS NOT NULL)),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, lease_id) REFERENCES hisaab_kitaab.leases (org_id, id)
);
CREATE INDEX hk_movements_lease_month ON hisaab_kitaab.movements (org_id, lease_id, month);

CREATE TABLE hisaab_kitaab.audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES hisaab_kitaab.organizations,
  actor_id uuid NOT NULL REFERENCES hisaab_kitaab.users,
  action text NOT NULL,
  details jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hk_audit_org ON hisaab_kitaab.audit_events (org_id, id DESC);

CREATE TABLE hisaab_kitaab.write_requests (
  actor_id uuid NOT NULL REFERENCES hisaab_kitaab.users,
  key uuid NOT NULL,
  fingerprint text NOT NULL,
  response jsonb NOT NULL,
  PRIMARY KEY (actor_id, key)
);
