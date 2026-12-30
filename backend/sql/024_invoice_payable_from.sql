ALTER TABLE hisaab_kitaab.properties
  ADD COLUMN payable_from text NOT NULL DEFAULT ''
  CHECK (char_length(payable_from) <= 120);
