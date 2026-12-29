// Batch both collection searches and individual statements through the same historical inputs.
export async function ledgerInputs(db, org, month, leases) {
  const result = await db.query(
    `SELECT l.id,l.opening_balance,l.opening_deposit_held,l.deposit_agreed AS initial_deposit,
(SELECT coalesce(json_agg(d ORDER BY d.occurred_on,d.created_at,d.id),'[]'::json) FROM (SELECT id,kind,amount,occurred_on::text,note,created_at,to_char(greatest(occurred_on,l.start_month),'YYYY-MM') AS month FROM hisaab_kitaab.deposit_events WHERE org_id=l.org_id AND lease_id=l.id AND occurred_on<($2::date+interval '1 month')) d) AS deposits,
(SELECT coalesce(json_agg(q),'[]'::json) FROM (SELECT effective_month::text, amount FROM hisaab_kitaab.unit_rent_terms
    WHERE org_id=l.org_id AND unit_id=l.unit_id AND effective_month<=$2::date ORDER BY effective_month) q) AS terms,
(SELECT coalesce(json_agg(q),'[]'::json) FROM (SELECT r.id,r.title,r.credit,r.kind,r.amount,r.interval_months,r.start_month::text,r.end_month::text,
      json_agg(json_build_object('unit_id', t.unit_id, 'weight', t.weight) ORDER BY t.unit_id) AS targets
    FROM hisaab_kitaab.charge_rules r
    JOIN hisaab_kitaab.rule_targets t ON (t.org_id,t.property_id,t.rule_id)=(r.org_id,r.property_id,r.id)
    WHERE r.org_id=l.org_id AND r.property_id=l.property_id AND r.start_month<=$2::date AND (r.end_month IS NULL OR r.end_month>=l.start_month)
      AND EXISTS (SELECT 1 FROM hisaab_kitaab.rule_targets x
        WHERE (x.org_id,x.property_id,x.rule_id,x.unit_id)=(r.org_id,r.property_id,r.id,l.unit_id)
          AND (x.lease_id IS NULL OR x.lease_id=l.id))
    GROUP BY r.id ORDER BY r.title,r.id) q) AS rules,
(SELECT coalesce(json_agg(q),'[]'::json) FROM (SELECT rule_id, month::text, amount FROM hisaab_kitaab.variable_entries
    WHERE org_id=l.org_id AND property_id=l.property_id AND month BETWEEN l.start_month AND $2::date AND EXISTS(SELECT 1 FROM hisaab_kitaab.rule_targets rt WHERE rt.org_id=l.org_id AND rt.unit_id=l.unit_id AND rt.rule_id=variable_entries.rule_id AND (rt.lease_id IS NULL OR rt.lease_id=l.id))) q) AS entries,
(SELECT coalesce(json_agg(q),'[]'::json) FROM (SELECT title, CASE WHEN credit THEN -amount ELSE amount END AS amount, month::text,CASE WHEN credit THEN 'refund' ELSE 'expense' END AS kind FROM hisaab_kitaab.expenses
    WHERE org_id=l.org_id AND lease_id=l.id AND month<=$2::date
    UNION ALL SELECT coalesce(lbl.statement_label, CASE WHEN s.title=s.component THEN s.title ELSE s.title||' · '||s.component END),
        s.amount, s.month::text,'shared'
      FROM hisaab_kitaab.allocated_shares s
      JOIN hisaab_kitaab.shared_bills b ON (b.org_id,b.id)=(s.org_id,s.bill_id)
      LEFT JOIN hisaab_kitaab.utility_share_labels lbl
        ON (lbl.org_id,lbl.property_id,lbl.series_id,lbl.component)=(s.org_id,s.property_id,b.series_id,s.component)
      WHERE s.org_id=l.org_id AND s.lease_id=l.id AND s.month<=$2::date ORDER BY month,title) q) AS expenses,
(SELECT coalesce(json_agg(q),'[]'::json) FROM (SELECT kind, amount, month::text, note, received_on::text, created_at,method
    FROM hisaab_kitaab.movements WHERE org_id=l.org_id AND lease_id=l.id AND month<=$2::date
    UNION ALL SELECT 'supplier_credit',s.amount,date_trunc('month',s.paid_on)::date::text,
      concat_ws(' · ',coalesce(nullif(coalesce(rev.reimbursement_label,sc.reimbursement_label),''), b.title || ' reimbursement'),nullif(s.note,'')),s.paid_on::text,s.created_at,''
      FROM hisaab_kitaab.supplier_payments s JOIN hisaab_kitaab.shared_bills b ON b.org_id=s.org_id AND b.id=s.bill_id
      LEFT JOIN hisaab_kitaab.utility_schedules sc ON sc.org_id=b.org_id AND sc.series_id=b.series_id AND sc.property_id=b.property_id
      LEFT JOIN LATERAL (SELECT reimbursement_label FROM hisaab_kitaab.utility_revisions
        WHERE org_id=b.org_id AND property_id=b.property_id AND series_id=b.series_id AND effective_month<=b.month
        ORDER BY effective_month DESC LIMIT 1) rev ON true
      WHERE s.org_id=l.org_id AND s.lease_id=l.id AND s.void_reason IS NULL AND s.paid_on<($2::date+interval '1 month')
    ORDER BY month,created_at,note) q) AS movements,
(SELECT coalesce(json_agg(q),'[]'::json) FROM (SELECT sc.series_id AS id, 'utility' AS kind,to_char(period,'YYYY-MM') AS month,CASE WHEN rev.effective_month>=coalesce(source.month,'1900-01-01') THEN rev.title ELSE coalesce(source.title,sc.title) END AS title FROM hisaab_kitaab.utility_schedules sc
 CROSS JOIN LATERAL generate_series(greatest(sc.start_month,l.start_month),least(coalesce(sc.end_month,$2::date),coalesce(l.end_month,$2::date),$2::date),interval '1 month') period
 LEFT JOIN LATERAL (SELECT b.title,b.recipe,b.month FROM hisaab_kitaab.shared_bills b WHERE b.org_id=sc.org_id AND b.property_id=sc.property_id AND b.series_id=sc.series_id AND b.month<=period ORDER BY (b.cancelled_reason IS NULL) DESC,b.month DESC,b.id LIMIT 1) source ON true
 LEFT JOIN LATERAL(SELECT r.template,r.title,r.effective_month FROM hisaab_kitaab.utility_revisions r WHERE r.org_id=sc.org_id AND r.series_id=sc.series_id AND r.effective_month<=period ORDER BY r.effective_month DESC LIMIT 1) rev ON true
 WHERE sc.org_id=l.org_id AND sc.property_id=l.property_id AND jsonb_path_exists(CASE WHEN rev.effective_month>=coalesce(source.month,'1900-01-01') THEN rev.template ELSE coalesce(source.recipe,sc.template) END,'$[*].**.targets[*] ? (@.unit == $unit)',jsonb_build_object('unit',l.unit_id::text))
 AND NOT EXISTS (SELECT 1 FROM hisaab_kitaab.shared_bills posted WHERE posted.org_id=sc.org_id AND posted.series_id=sc.series_id AND period BETWEEN coalesce(posted.service_start,posted.month) AND posted.month AND posted.cancelled_reason IS NULL)) q) AS pending
    FROM hisaab_kitaab.leases l WHERE l.org_id=$1 AND l.id=ANY($3::uuid[])`,
    [org, month, leases],
  );
  return new Map(result.rows.map((row) => [row.id, row]));
}
