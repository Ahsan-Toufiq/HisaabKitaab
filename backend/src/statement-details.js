import { allocate } from './billing.js';
import { required } from './errors.js';

export function settlement(statement, today) {
  const { balance, paid, supplierCredits, month } = statement;
  if (statement.status === 'draft' && balance >= 0) return { label: 'Pending entries', date: null };
  const paidAny = paid + supplierCredits > 0;
  if (balance < 0)
    return {
      label: paidAny ? 'Partially paid' : month < today.slice(0, 7) ? 'Closed without payment' : 'Unpaid',
      date: null,
    };
  const needed = paid + supplierCredits - balance;
  if (!paidAny || needed <= 0) return { label: balance > 0 ? 'Credit balance' : 'Settled', date: null };
  let received = 0;
  for (const p of statement.activity
    .filter((x) => x.kind === 'payment' || x.kind === 'supplier_credit')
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
    `SELECT kind,amount,occurred_on::text FROM hisaab_kitaab.deposit_events WHERE org_id=$1 AND lease_id=$2
    AND occurred_on<($3::date+interval '1 month') ORDER BY occurred_on,created_at`,
    [org, lease.id, period],
  );
  const bills = await db.query(
    `SELECT b.title,b.month::text,b.total,coalesce(b.applied_recipe,b.recipe) AS parts,sum(s.amount) AS share
    FROM hisaab_kitaab.allocated_shares s JOIN hisaab_kitaab.shared_bills b ON b.org_id=s.org_id AND b.id=s.bill_id
    WHERE s.org_id=$1 AND s.lease_id=$2 AND s.month=$3 GROUP BY b.id ORDER BY b.title,b.id`,
    [org, lease.id, period],
  );
  return { ...identity, deposits: deposits.rows, bills: bills.rows };
}

export function utilityLines(bill, unit) {
  const currency = (n) =>
    (Number(n) / 100).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const lines = [
    bill.title + ' · ' + bill.month.slice(0, 7) + ' · Supplier bill PKR ' + currency(bill.total),
  ];
  for (const part of bill.parts) {
    if (part.method !== 'meter') {
      const t = part.targets.find((t) => t.unit === unit);
      if (t)
        lines.push(
          part.label +
            ' · ' +
            (part.method === 'equal'
              ? '1 of ' + part.targets.length + ' equal shares'
              : t.weight / 100 + '%') +
            ' of PKR ' +
            currency(part.amount),
        );
      continue;
    }
    const residual = part.meters
      .map((m) => ({
        unit_id: m.id,
        weight:
          m.closing -
          m.opening -
          part.meters.filter((c) => c.parent === m.id).reduce((s, c) => s + c.closing - c.opening, 0),
      }))
      .filter((m) => m.weight > 0);
    const usage = residual.reduce((s, m) => s + m.weight, 0) / 1000;
    const portions = allocate(part.amount, residual);
    lines.push(
      part.label + ' · ' + usage + ' units · PKR ' + (part.amount / 100 / usage).toFixed(4) + ' per unit',
    );
    for (const m of part.meters) {
      const basis = m.targets.find((t) => t.unit === unit);
      const meterCost = portions.get(m.id) ?? 0;
      const share = basis ? allocate(meterCost, m.targets.map((t) => ({
        unit_id: t.unit, weight: m.split === 'percent' ? t.weight : 1
      }))).get(unit) : 0;
      lines.push(
        m.label +
          ' · ' +
          (m.openedOn ? m.openedOn + ' ' : 'Opening ') +
          m.opening / 1000 +
          ' to ' +
          (m.closedOn ? m.closedOn + ' ' : 'Closing ') +
          m.closing / 1000 +
          ' · ' +
          (m.closing - m.opening) / 1000 +
          ' used · allocated PKR ' +
          currency(meterCost) +
          (basis
            ? ' · Your split ' +
              (m.split === 'percent' ? basis.weight / 100 + '%' : '1 of ' + m.targets.length) + ' · PKR ' + currency(share)
            : ''),
      );
    }
  }
  lines.push('Your charge · PKR ' + currency(bill.share));
  return lines.map((line) => [line]);
}
