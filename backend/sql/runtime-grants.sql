-- Run as schema owner after creating hk_runtime. Deliberately grants no schema DDL.
GRANT USAGE ON SCHEMA hisaab_kitaab TO hk_runtime;
GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA hisaab_kitaab TO hk_runtime;
REVOKE INSERT ON hisaab_kitaab.schema_migrations FROM hk_runtime;
GRANT UPDATE ON hisaab_kitaab.organizations, hisaab_kitaab.leases, hisaab_kitaab.users,
  hisaab_kitaab.charge_rules, hisaab_kitaab.variable_entries, hisaab_kitaab.rate_limits TO hk_runtime;
GRANT DELETE ON hisaab_kitaab.sessions, hisaab_kitaab.invitations,
  hisaab_kitaab.rate_limits TO hk_runtime;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA hisaab_kitaab TO hk_runtime;
GRANT UPDATE ON hisaab_kitaab.properties, hisaab_kitaab.units, hisaab_kitaab.rent_terms,
  hisaab_kitaab.invoice_notes TO hk_runtime;
GRANT UPDATE (title,total,version,recipe) ON hisaab_kitaab.shared_bills TO hk_runtime;
GRANT UPDATE (void_reason) ON hisaab_kitaab.supplier_payments TO hk_runtime;
GRANT UPDATE (cancelled_reason) ON hisaab_kitaab.shared_bills TO hk_runtime;
GRANT UPDATE(content,media_type), DELETE ON hisaab_kitaab.identity_files TO hk_runtime;
GRANT UPDATE(end_month) ON hisaab_kitaab.utility_schedules TO hk_runtime;
GRANT UPDATE(incoming_id) ON hisaab_kitaab.handovers TO hk_runtime;
GRANT UPDATE(occupied_only,applied_recipe,service_start) ON hisaab_kitaab.shared_bills TO hk_runtime;
GRANT UPDATE(title,template,occupied_only) ON hisaab_kitaab.utility_schedules TO hk_runtime;
GRANT UPDATE(title,template,occupied_only) ON hisaab_kitaab.utility_revisions TO hk_runtime;
GRANT UPDATE(provider) ON hisaab_kitaab.shared_bills TO hk_runtime;
GRANT UPDATE(provider,payer,payer_lease) ON hisaab_kitaab.utility_schedules,hisaab_kitaab.utility_revisions TO hk_runtime;
GRANT UPDATE(uploaded_at,valid_from,valid_until,remind_days) ON hisaab_kitaab.identity_files TO hk_runtime;
GRANT UPDATE(amount) ON hisaab_kitaab.unit_rent_terms TO hk_runtime;
GRANT UPDATE(reimbursement_label) ON hisaab_kitaab.utility_schedules,hisaab_kitaab.utility_revisions TO hk_runtime;
REVOKE INSERT ON hisaab_kitaab.utility_share_labels FROM hk_runtime;
GRANT SELECT,INSERT,UPDATE ON hisaab_kitaab.owner_expenses TO hk_runtime;
GRANT UPDATE(status, version, organization_id) ON hisaab_kitaab.signup_requests TO hk_runtime;
