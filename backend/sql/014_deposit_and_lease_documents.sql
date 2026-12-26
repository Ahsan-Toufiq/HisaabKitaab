ALTER TABLE hisaab_kitaab.deposit_events DROP CONSTRAINT deposit_events_kind_check,
  ADD CHECK (kind IN ('received','returned','increased','deducted'));
ALTER TABLE hisaab_kitaab.identity_files DROP CONSTRAINT identity_files_slot_check,
  ADD CHECK (slot IN ('front','back','document','agreement'));
