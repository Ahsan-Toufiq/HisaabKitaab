import {applyReceiptHistory} from './payment-allocation.js';
import {ledgerInputs} from './ledger-inputs.js';
import {settlement} from './statement-details.js';
import { HttpError, required } from './errors.js';
import { billingToday, calculateLedger, indexMonth, isOverdue, labelMonth } from './billing.js';
import { billingMonth } from './validation.js';

export async function loadLedger(db, user, id, month, { today = billingToday(), includeMonths = false, asOf } = {}) {
  const residentLease = user.role === 'resident' ? user.lease_id : null;
  const { due_day: dueDay, payable_from: payableFrom, payment_instructions: paymentInstructions, ...lease } = required(await db.query(`SELECT l.id,l.resident,l.unit_id,l.property_id,
    l.start_month::text,l.end_month::text,u.floor,u.label,p.name AS property,p.address,o.name AS organization,
    p.due_day,p.payable_from,p.payment_instructions
    FROM hisaab_kitaab.leases l
    JOIN hisaab_kitaab.units u ON (u.org_id,u.property_id,u.id)=(l.org_id,l.property_id,l.unit_id)
    JOIN hisaab_kitaab.properties p ON (p.org_id,p.id)=(l.org_id,l.property_id)
    JOIN hisaab_kitaab.organizations o ON o.id=l.org_id
    WHERE l.org_id=$1 AND l.id=$2 AND ($3::uuid IS NULL OR l.id=$3)`,
  [user.org_id, id, residentLease]));
  const period = billingMonth(month);
  if (period < lease.start_month) throw new HttpError(404, 'This ledger starts in ' + lease.start_month.slice(0, 7) + '.');

  const inputs=await ledgerInputs(db,user.org_id,period,[id]);
  const note = await db.query(`SELECT body,color FROM hisaab_kitaab.invoice_notes
    WHERE org_id=$1 AND lease_id=$2 AND month=$3 AND body<>''`, [user.org_id,id,period]);

  const [year, monthNumber] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const dueDate = dueDay === null ? null : month + '-' + String(Math.min(dueDay, lastDay)).padStart(2, '0');
  if(asOf){
    const data=inputs.get(id);
    data.deposits=data.deposits.filter(e=>e.occurred_on<=asOf);
    data.movements=data.movements.filter(e=>!e.received_on || e.received_on<=asOf);
  }
  const ledger = calculateLedger({lease,...inputs.get(id)}, month);
  applyReceiptHistory([...ledger.history].reverse());
  const stamp = settlement(ledger.current,today,dueDate);
  const result = {
    ...ledger,stamp, payableFrom, dueDate, paymentInstructions, note: note.rows[0] ?? null, lease,
    overdue: isOverdue(ledger.current.balance, dueDate, today),
  };
  if (includeMonths) result.statementMonths = await listStatementMonths(db, user, lease, today);
  return result;
}

async function listStatementMonths(db, user, lease, today) {
  const result = await db.query(`SELECT DISTINCT to_char(records.month, 'YYYY-MM') AS month FROM (
      SELECT month FROM hisaab_kitaab.expenses WHERE org_id=$1 AND lease_id=$2
      UNION ALL SELECT month FROM hisaab_kitaab.allocated_shares WHERE org_id=$1 AND lease_id=$2
      UNION ALL SELECT date_trunc('month',paid_on)::date FROM hisaab_kitaab.supplier_payments WHERE org_id=$1 AND lease_id=$2 AND void_reason IS NULL
      UNION ALL SELECT month FROM hisaab_kitaab.movements WHERE org_id=$1 AND lease_id=$2
      UNION ALL SELECT month FROM hisaab_kitaab.invoice_notes WHERE org_id=$1 AND lease_id=$2 AND body<>''
      UNION ALL SELECT month FROM hisaab_kitaab.issued_invoices WHERE org_id=$1 AND lease_id=$2
      UNION ALL SELECT effective_month FROM hisaab_kitaab.lease_rent_schedule WHERE org_id=$1 AND lease_id=$2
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
