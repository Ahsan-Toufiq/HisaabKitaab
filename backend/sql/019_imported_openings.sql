ALTER TABLE hisaab_kitaab.leases
  ADD COLUMN opening_balance bigint NOT NULL DEFAULT 0,
  ADD COLUMN opening_deposit_held bigint NOT NULL DEFAULT 0
    CHECK (opening_deposit_held BETWEEN 0 AND deposit_agreed);

CREATE TABLE hisaab_kitaab.legacy_imports (
  org_id uuid NOT NULL REFERENCES hisaab_kitaab.organizations(id),
  source_hash text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  row_count integer NOT NULL CHECK(row_count>0),
  PRIMARY KEY(org_id,source_hash)
);

CREATE TABLE hisaab_kitaab.owner_history (
  org_id uuid NOT NULL,
  source_hash text NOT NULL,
  source_row integer NOT NULL CHECK(source_row>1),
  month date NOT NULL CHECK(extract(day FROM month)=1),
  expense bigint NOT NULL,
  expense_note text NOT NULL,
  consumption bigint NOT NULL,
  consumption_note text NOT NULL,
  bank_deposit bigint NOT NULL,
  note text NOT NULL,
  PRIMARY KEY(org_id,source_hash,source_row),
  FOREIGN KEY(org_id,source_hash) REFERENCES hisaab_kitaab.legacy_imports(org_id,source_hash)
);
CREATE INDEX hk_owner_history_period ON hisaab_kitaab.owner_history(org_id,month);
