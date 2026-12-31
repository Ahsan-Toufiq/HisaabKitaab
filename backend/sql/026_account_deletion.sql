ALTER TABLE hisaab_kitaab.users ADD COLUMN deleted_at timestamptz,
 ADD CONSTRAINT deleted_user_has_no_access CHECK (
   deleted_at IS NULL OR (role IN ('manager','resident') AND NOT active AND password_hash IS NULL AND cardinality(permissions)=0)
 );
