ALTER TABLE hisaab_kitaab.users DROP CONSTRAINT users_permissions_check,
 ADD CONSTRAINT users_permissions_check CHECK (permissions <@ ARRAY['billing','payments','invoices','deposits','ownerLedger']::text[]);
CREATE TABLE hisaab_kitaab.owner_expenses (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES hisaab_kitaab.organizations,
 property_id uuid, unit_id uuid, occurred_on date NOT NULL, month_only boolean NOT NULL DEFAULT false,
 category text NOT NULL, description text NOT NULL, amount bigint NOT NULL CHECK(amount BETWEEN 1 AND 9999999999),
 review text NOT NULL DEFAULT '', source text, version integer NOT NULL DEFAULT 1,
 receipt bytea CHECK(octet_length(receipt)<=5242880), media_type text,
 UNIQUE(org_id,source), CHECK(unit_id IS NULL OR property_id IS NOT NULL),
 FOREIGN KEY(org_id,property_id) REFERENCES hisaab_kitaab.properties(org_id,id),
 FOREIGN KEY(org_id,property_id,unit_id) REFERENCES hisaab_kitaab.units(org_id,property_id,id)
);
CREATE INDEX owner_expense_period ON hisaab_kitaab.owner_expenses(org_id,occurred_on,id);
