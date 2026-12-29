import { decimal, type Lease, type Row, type Table, type Unit } from './report';
export function portfolioPerformance(
  rows: Row[],
  end: string,
  leases: Map<string, Lease>,
  units: Map<string, Unit>,
): Table {
  const byProperty = new Map<string, { billed: number; paid: number; due: number; credit: number }>();
  for (const row of rows) {
    const property = units.get(leases.get(row.lease)!.unit_id)!.property;
    const stats = byProperty.get(property) ?? { billed: 0, paid: 0, due: 0, credit: 0 };
    stats.billed += row.charges;
    stats.paid += row.paid;
    if (row.month === end) {
      stats.due += Math.max(0, row.balance);
      stats.credit += Math.max(0, -row.balance);
    }
    byProperty.set(property, stats);
  }
  return {
    title: 'Property performance',
    columns: ['Property', 'Billed', 'Received', 'Amount Due (owing)', 'Amount Due (overpaid)'],
    rows: [...byProperty]
      .sort((a, b) => b[1].due - a[1].due)
      .map(([p, v]) => [p, ...[v.billed, v.paid, v.due, -v.credit].map(decimal)]),
  };
}

export function utilityCosts(rows: Row[]): Table {
  const byTitle = new Map<string, { amount: number; leases: Set<string>; months: Set<string> }>();
  for (const row of rows)
    for (const item of row.utilities) {
      const stats = byTitle.get(item.title) ?? {
        amount: 0,
        leases: new Set<string>(),
        months: new Set<string>(),
      };
      stats.amount += item.amount;
      stats.leases.add(row.lease);
      stats.months.add(row.month);
      byTitle.set(item.title, stats);
    }
  return {
    title: 'Shared cost detail',
    columns: ['Charge', 'Months', 'Tenancies', 'Allocated PKR'],
    rows: [...byTitle]
      .sort((a, b) => b[1].amount - a[1].amount)
      .map(([title, v]) => [title, v.months.size, v.leases.size, decimal(v.amount)]),
  };
}

export function paymentTiming(rows: Row[]): Table {
  let onTime = 0,
    late = 0,
    unknown = 0;
  for (const r of rows) {
    if (r.status !== 'Paid') continue;
    if (!r.dueDate || !r.paidOn) unknown++;
    else if (r.paidOn <= r.dueDate) onTime++;
    else late++;
  }
  return {
    title: 'Settlement timing',
    columns: ['Paid statements', 'Count'],
    rows: [
      ['On or before due date', onTime],
      ['After due date', late],
      ['Date unavailable', unknown],
    ],
  };
}
