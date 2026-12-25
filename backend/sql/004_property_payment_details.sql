ALTER TABLE hisaab_kitaab.properties
  ADD COLUMN due_day smallint CHECK (due_day BETWEEN 1 AND 31),
  ADD COLUMN payment_instructions text NOT NULL DEFAULT '' CHECK (char_length(payment_instructions) <= 500);
