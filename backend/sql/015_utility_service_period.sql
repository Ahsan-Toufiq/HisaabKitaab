ALTER TABLE hisaab_kitaab.shared_bills ADD COLUMN service_start date,
  ADD CONSTRAINT hk_service_period CHECK (service_start <= month AND extract(day FROM service_start)=1);
