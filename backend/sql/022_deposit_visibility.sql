ALTER TABLE hisaab_kitaab.users DROP CONSTRAINT users_permissions_check,
  ADD CONSTRAINT users_permissions_check CHECK (permissions <@ ARRAY['billing','payments','invoices','deposits']::text[]);
