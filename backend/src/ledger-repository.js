import { HttpError, required } from './errors.js';
import { calculateLedger } from './billing.js';
import { billingMonth } from './validation.js';

export async function loadLedger(db, user, id, month) {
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
  const expenses = await db.query(`SELECT title, amount, month::text FROM hisaab_kitaab.expenses
    WHERE org_id=$1 AND lease_id=$2 AND month<=$3 ORDER BY month,id`, [user.org_id, id, period]);
  const movements = await db.query(`SELECT kind, amount, month::text, note, received_on::text, created_at
    FROM hisaab_kitaab.movements WHERE org_id=$1 AND lease_id=$2 AND month<=$3 ORDER BY month,created_at,id`,
  [user.org_id, id, period]);

  const note = await db.query(`SELECT body,color FROM hisaab_kitaab.invoice_notes
    WHERE org_id=$1 AND lease_id=$2 AND month=$3 AND body<>''`, [user.org_id,id,period]);

  const [year, monthNumber] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const dueDate = dueDay === null ? null : month + '-' + String(Math.min(dueDay, lastDay)).padStart(2, '0');
  return {
    dueDate, paymentInstructions, note: note.rows[0] ?? null, lease,
    ...calculateLedger({ lease, terms: terms.rows, rules: rules.rows, entries: entries.rows,
      expenses: expenses.rows, movements: movements.rows }, month),
  };
}
