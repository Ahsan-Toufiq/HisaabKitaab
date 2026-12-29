CREATE TABLE hisaab_kitaab.utility_share_labels (
  org_id uuid NOT NULL,
  property_id uuid NOT NULL,
  series_id uuid NOT NULL,
  component text NOT NULL,
  statement_label text NOT NULL CHECK (length(trim(statement_label)) BETWEEN 1 AND 120),
  PRIMARY KEY (org_id, property_id, series_id, component),
  FOREIGN KEY (org_id, property_id, series_id)
    REFERENCES hisaab_kitaab.utility_schedules (org_id, property_id, series_id) ON DELETE CASCADE
);
