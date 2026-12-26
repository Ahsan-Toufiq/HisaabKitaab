import { HttpError, required } from './errors.js';
import { billingToday, calculateLedger, indexMonth, isOverdue, labelMonth } from './billing.js';
import { billingMonth } from './validation.js';

export async function loadLedger(db, user, id, month, { today = billingToday(), includeMonths = false } = {}) {
  const residentLease = user.role === 'resident' ? user.lease_id : null;
  const { due_day: dueDay, payment_instructions: paymentInstructions, ...lease } = required(await db.query(`SELECT l.id,l.resident,l.unit_id,l.property_id,
    l.start_month::text,l.end_month::text,u.label,p.name AS property,p.address,o.name AS organization,
    p.due_day,p.payment_instructions
    FROM hisaab_kitaab.leases l
    JOIN hisaab_kitaab.units u ON (u.org_id,u.property_id,u.id)=(l.org_id,l.property_id,l.unit_id)
    JOIN hisaab_kitaab.properties p ON (p.org_id,p.id)=(l.org_id,l.property_id)
    JOIN hisaab_kitaab.organizations o ON o.id=l.org_id
    WHERE l.org_id=$1 AND l.id=$2 AND ($3::uuid IS NULL OR l.id=$3)`,
  [user.org_id, id, residentLease]));
  const period = billingMonth(month);
  if (period < lease.start_month) throw new HttpError(404, 'This ledger starts in ' + lease.start_month.slice(0, 7) + '.');

  const terms = await db.query(`SELECT effective_month::text, amount FROM hisaab_kitaab.rent_terms
    WHERE org_id=$1 AND lease_id=$2 AND effective_month<=$3 ORDER BY effective_month`, [user.org_id, id, period]);
  const rules = await db.query(`SELECT r.id,r.title,r.kind,r.amount,r.interval_months,r.start_month::text,r.end_month::text,
      json_agg(json_build_object('unit_id', t.unit_id, 'weight', t.weight) ORDER BY t.unit_id) AS targets
    FROM hisaab_kitaab.charge_rules r
    JOIN hisaab_kitaab.rule_targets t ON (t.org_id,t.property_id,t.rule_id)=(r.org_id,r.property_id,r.id)
    WHERE r.org_id=$1 AND r.property_id=$2 AND r.start_month<=$3 AND (r.end_month IS NULL OR r.end_month>=$4)
      AND EXISTS (SELECT 1 FROM hisaab_kitaab.rule_targets x
        WHERE (x.org_id,x.property_id,x.rule_id,x.unit_id)=(r.org_id,r.property_id,r.id,$5)
          AND (x.lease_id IS NULL OR x.lease_id=$6))
    GROUP BY r.id ORDER BY r.title,r.id`, [user.org_id, lease.property_id, period, lease.start_month, lease.unit_id, lease.id]);
  const entries = await db.query(`SELECT rule_id, month::text, amount FROM hisaab_kitaab.variable_entries
    WHERE org_id=$1 AND property_id=$2 AND month BETWEEN $3 AND $4 AND rule_id=ANY($5::uuid[])`,
  [user.org_id, lease.property_id, lease.start_month, period, rules.rows.map(rule => rule.id)]);
  const expenses = await db.query(`SELECT title, amount, month::text,'expense' AS kind FROM hisaab_kitaab.expenses
    WHERE org_id=$1 AND lease_id=$2 AND month<=$3
    UNION ALL SELECT CASE WHEN title=component THEN title ELSE title||' · '||component END, amount, month::text,'shared'
      FROM hisaab_kitaab.current_bill_shares WHERE org_id=$1 AND lease_id=$2 AND month<=$3 ORDER BY month,title`, [user.org_id, id, period]);
  const movements = await db.query(`SELECT kind, amount, month::text, note, received_on::text, created_at
    FROM hisaab_kitaab.movements WHERE org_id=$1 AND lease_id=$2 AND month<=$3
    UNION ALL SELECT 'supplier_credit',s.amount,date_trunc('month',s.paid_on)::date::text,
      concat_ws(' · ',b.title,nullif(s.note,'')),s.paid_on::text,s.created_at
      FROM hisaab_kitaab.supplier_payments s JOIN hisaab_kitaab.shared_bills b ON b.org_id=s.org_id AND b.id=s.bill_id
      WHERE s.org_id=$1 AND s.lease_id=$2 AND s.void_reason IS NULL AND s.paid_on<($3::date+interval '1 month')
    ORDER BY month,created_at,note`,
  [user.org_id, id, period]);

  const note = await db.query(`SELECT body,color FROM hisaab_kitaab.invoice_notes
    WHERE org_id=$1 AND lease_id=$2 AND month=$3 AND body<>''`, [user.org_id,id,period]);

  const [year, monthNumber] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const dueDate = dueDay === null ? null : month + '-' + String(Math.min(dueDay, lastDay)).padStart(2, '0');
  const ledger = calculateLedger({ lease, terms: terms.rows, rules: rules.rows, entries: entries.rows,
    expenses: expenses.rows, movements: movements.rows }, month);
  const result = {
    ...ledger, dueDate, paymentInstructions, note: note.rows[0] ?? null, lease,
    overdue: isOverdue(ledger.current.balance, dueDate, today),
  };
  if (includeMonths) result.statementMonths = await listStatementMonths(db, user, lease, today);
  return result;
}

async function listStatementMonths(db, user, lease, today) {
  const result = await db.query(`SELECT DISTINCT to_char(records.month, 'YYYY-MM') AS month FROM (
      SELECT month FROM hisaab_kitaab.expenses WHERE org_id=$1 AND lease_id=$2
      UNION ALL SELECT month FROM hisaab_kitaab.current_bill_shares WHERE org_id=$1 AND lease_id=$2
      UNION ALL SELECT date_trunc('month',paid_on)::date FROM hisaab_kitaab.supplier_payments WHERE org_id=$1 AND lease_id=$2 AND void_reason IS NULL
      UNION ALL SELECT month FROM hisaab_kitaab.movements WHERE org_id=$1 AND lease_id=$2
      UNION ALL SELECT month FROM hisaab_kitaab.invoice_notes WHERE org_id=$1 AND lease_id=$2 AND body<>''
      UNION ALL SELECT month FROM hisaab_kitaab.issued_invoices WHERE org_id=$1 AND lease_id=$2
      UNION ALL SELECT effective_month FROM hisaab_kitaab.rent_terms WHERE org_id=$1 AND lease_id=$2
      UNION ALL SELECT e.month FROM hisaab_kitaab.variable_entries e
        JOIN hisaab_kitaab.rule_targets t ON (t.org_id,t.property_id,t.rule_id)=(e.org_id,e.property_id,e.rule_id)
        JOIN hisaab_kitaab.charge_rules r ON (r.org_id,r.property_id,r.id)=(e.org_id,e.property_id,e.rule_id)
        WHERE e.org_id=$1 AND e.property_id=$3 AND t.unit_id=$4 AND (t.lease_id IS NULL OR t.lease_id=$2)
          AND e.month<=$6 AND e.month>=r.start_month AND (r.end_month IS NULL OR e.month<=r.end_month)
    ) records WHERE records.month BETWEEN $5 AND $7`,
  [user.org_id, lease.id, lease.property_id, lease.unit_id, lease.start_month, lease.end_month ?? '2099-12-01',
    user.role === 'resident' ? billingMonth(today.slice(0, 7)) : '2099-12-01']);
  const months = new Set(result.rows.map(row => row.month));
  const lastRegularMonth = Math.min(indexMonth(today), lease.end_month ? indexMonth(lease.end_month) : Infinity);
  for (let index = indexMonth(lease.start_month); index <= lastRegularMonth; index++) months.add(labelMonth(index));
  return [...months].sort().reverse();
}
