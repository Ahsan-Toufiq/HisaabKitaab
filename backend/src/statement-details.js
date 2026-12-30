import { meterBuckets } from './shared-allocation.js';
import { allocate } from './billing.js';
import { required } from './errors.js';

// All ledger amounts are integer paisa. This allowance affects the displayed status only.
const paidTolerance = 500 * 100;

export function settlement(statement, today, dueDate = null) {
  const { balance, paid, month } = statement;
  if (statement.status === 'draft' && (balance >= 0 || (paid > 0 && balance >= -paidTolerance))) return { label: 'Pending entries', date: null };
  const paidAny = paid > 0;
  if (balance < 0)
    return {
      label: paidAny
        ? (balance >= -paidTolerance ? 'Paid' : 'Partially paid')
        : (dueDate ? dueDate < today : month < today.slice(0, 7))
          ? 'Closed without payment'
          : 'Amount due',
      date: paidAny
        ? statement.activity
            .filter((x) => ['payment', 'deposit_payment'].includes(x.kind))
            .map((x) => x.received_on)
            .sort()
            .at(-1)
        : null,
    };
  const needed = paid - balance;
  if (!paidAny || needed <= 0) return { label: 'Settled', date: null };
  let received = 0;
  for (const p of statement.activity
    .filter((x) => ['payment', 'deposit_payment'].includes(x.kind))
    .sort((a, b) => a.received_on.localeCompare(b.received_on))) {
    received += p.amount;
    if (received >= needed) return { label: 'Paid', date: p.received_on };
  }
  return { label: 'Settled', date: null };
}

export function filenameFor(lease, month) {
  const clean = (text) =>
    text
      .normalize('NFC')
      .replace(/[^\p{L}\p{N} ._-]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 64) || 'Unit';
  return [month, clean(lease.property), clean(lease.label), clean(lease.resident)].join('_') + '.pdf';
}

export async function statementDetails(db, org, lease, period) {
  const identity = required(
    await db.query('SELECT cnic,phone,deposit_agreed FROM hisaab_kitaab.leases WHERE org_id=$1 AND id=$2', [
      org,
      lease.id,
    ]),
  );
  const deposits = await db.query(
    `SELECT kind,amount,note,occurred_on::text FROM hisaab_kitaab.deposit_events WHERE org_id=$1 AND lease_id=$2
    AND occurred_on<($3::date+interval '1 month') ORDER BY occurred_on,created_at`,
    [org, lease.id, period],
  );
  const bills = await db.query(
    `SELECT b.title,b.provider,b.month::text,b.service_start::text,b.total,coalesce(b.applied_recipe,b.recipe) AS parts,sum(s.amount) AS share
    FROM hisaab_kitaab.allocated_shares s JOIN hisaab_kitaab.shared_bills b ON b.org_id=s.org_id AND b.id=s.bill_id
    WHERE s.org_id=$1 AND s.lease_id=$2 AND s.month=$3 GROUP BY b.id ORDER BY b.title,b.id`,
    [org, lease.id, period],
  );
  return { ...identity, deposits: deposits.rows, bills: bills.rows };
}

export function meterBreakdown(part, unit) {
  const { consuming, amounts: portions } = meterBuckets(part);
  const usage = consuming.reduce((sum, [, bucket]) => sum + bucket.remaining, 0) / 1000;
  const netUsage = new Map(consuming.map(([id,bucket]) => [id,bucket.remaining]));
  const rows = part.meters.map((meter) => {
    const cost = portions.get(meter.id) ?? 0;
    const weights = meter.targets.map((t) => ({
      unit_id: t.unit,
      weight: meter.split === 'percent' ? t.weight : 1,
    }));
    const target = meter.targets.find((t) => t.unit === unit);
    const fraction = target
      ? meter.split === 'percent'
        ? target.weight / 100 + '%'
        : '1 of ' + weights.length
      : '—';
    return { meter, used: netUsage.get(meter.id) ?? 0, cost, fraction, share: target ? allocate(cost, weights).get(unit) : 0 };
  });
  return { usage, rate: usage ? part.amount / 100 / usage : 0, rows };
}
