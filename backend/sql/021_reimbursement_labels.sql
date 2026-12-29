ALTER TABLE hisaab_kitaab.utility_schedules ADD COLUMN reimbursement_label text NOT NULL DEFAULT '' CHECK (length(reimbursement_label)<=120);
ALTER TABLE hisaab_kitaab.utility_revisions ADD COLUMN reimbursement_label text NOT NULL DEFAULT '' CHECK (length(reimbursement_label)<=120);
