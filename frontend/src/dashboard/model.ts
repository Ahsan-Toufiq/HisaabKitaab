import { decimal, snapshot, sum, type Report, type Row, type Table } from './report';
import { paymentTiming, portfolioPerformance, utilityCosts } from './insights';
import type { User } from '../api';
export const palette = ['var(--chart-navy)', 'var(--chart-brass)', 'var(--chart-slate)', 'var(--chart-sand)'];
export const reportMonths = (end: string) =>
  Array.from({ length: Number(end.slice(5)) }, (_, i) => end.slice(0, 5) + String(i + 1).padStart(2, '0'));
function cutoffDay(end: string, today: string) {
  const d = new Date(Date.UTC(+end.slice(0, 4), +end.slice(5), 0)).toISOString().slice(0, 10);
  return d < today ? d : today;
}

type Filters = { from: string; to: string; property: string; floor: string; unit: string; lease: string };
export function buildReportModel(
  report: Report,
  role: User['role'],
  { from, to, property, floor, unit, lease }: Filters,
) {
  const resident = role === 'resident',
    months = reportMonths(report.end);
  const unitsById = new Map(report.units.map((u) => [u.id, u]));
  const leasesById = new Map(report.leases.map((l) => [l.id, l]));
  const propertyUnits = report.units.filter((u) => !property || u.property_id === property);
  const floorUnits = propertyUnits.filter((u) => !floor || u.floor === floor);
  const selectedUnits = floorUnits.filter((u) => !unit || u.id === unit);
  const unitIDs = new Set(selectedUnits.map((u) => u.id));
  const availableLeases = report.leases.filter((l) => unitIDs.has(l.unit_id));
  const leaseIDs = new Set(availableLeases.filter((l) => !lease || lease === l.id).map((l) => l.id));
  const rows = report.rows
    .filter((r) => leaseIDs.has(r.lease) && r.month >= from && r.month <= to)
    .sort(
      (a, b) =>
        b.month.localeCompare(a.month) ||
        leasesById.get(a.lease)!.resident.localeCompare(leasesById.get(b.lease)!.resident),
    );
  const activeMonths = months.filter((m) => m >= from && m <= to);
  const end = snapshot(rows, to),
    paid = sum(rows, 'paid'),
    charges = sum(rows, 'charges');
  const asOf = cutoffDay(to, report.today);
  const occupied = new Set(
    availableLeases
      .filter((l) => l.arrival <= asOf && (!l.departure || l.departure >= asOf))
      .map((l) => l.unit_id),
  );
  const points = activeMonths.map((month) => {
    const items = rows.filter((r) => r.month === month);
    return { month, paid: sum(items, 'paid'), charges: sum(items, 'charges') };
  });
  const mix = [
    ['Base rent', sum(rows, 'rent')],
    ['Shared charges', sum(rows, 'shared')],
    ['Additional charges', sum(rows, 'additional')],
    ['Deposit charges', rows.reduce((s, r) => s + Math.max(0, r.depositCharge), 0)],
  ] as const;
  const distribution = mix
    .filter(([, v]) => v > 0)
    .map(([label, value], i) => ({ label, value, color: palette[i] }));
  const methods = new Map<string, number>();
  for (const r of rows)
    for (const [method, v] of Object.entries(r.payments)) methods.set(method, (methods.get(method) ?? 0) + v);
  const pending = rows.flatMap((r) => r.pending.map((title) => ({ r, title })));
  const provisional = rows.filter((r) => r.provisional).length;
  const propertyOptions = Array.from(
    new Map(report.units.map((u) => [u.property_id, { id: u.property_id, name: u.property }])).values(),
  );
  const sub = resident
    ? report.leases[0]?.resident
    : propertyOptions.find((p) => p.id === property)?.name || 'All properties';
  const scopeLabel = [
    sub,
    floor,
    unit ? unitsById.get(unit)?.label : '',
    lease ? leasesById.get(lease)?.resident : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const file = ['Financial-report', from, to, unit && unitsById.get(unit)?.label]
    .filter(Boolean)
    .join('-')
    .replace(/[^\w.-]/g, '-');
  const occupancyVisible = !resident && !lease;
  const balances = end.last.filter((r) => r.balance !== 0).sort((a, b) => b.balance - a.balance);
  const nameFor = (r: Row) => leasesById.get(r.lease)!.resident;
  const unitFor = (r: Row) => unitsById.get(leasesById.get(r.lease)!.unit_id)!;
  const table = (title: string, columns: string[], data: (string | number)[][]): Table => ({
    title,
    columns,
    rows: data,
  });
  const trend = table(
    'Billing and collections',
    ['Month', 'Billed PKR', 'Received PKR'],
    points.map((p) => [p.month, decimal(p.charges), decimal(p.paid)]),
  );
  const history = activeMonths.map((month) => {
    const { outstanding, credit } = snapshot(rows, month);
    return { month, outstanding, credit };
  });
  const historyTable = table(
    'Balance history',
    ['Month', 'Amount Due (owing accounts)', 'Amount Due (overpaid accounts)'],
    history.map((p) => [p.month, decimal(p.outstanding), decimal(-p.credit)]),
  );
  const breakdown = table(
    'Charges and credits',
    ['Category', 'PKR'],
    [
      ...mix.map(([n, v]) => [n, decimal(v)]),
      ['Refunds', decimal(sum(rows, 'refunds'))],
      ['Supplier reimbursement', decimal(sum(rows, 'supplierCredits'))],
      ['Deposit reductions', decimal(-rows.reduce((s, r) => s + Math.min(0, r.depositCharge), 0))],
      ['Other net adjustments', decimal(rows.reduce((s, r) => s + r.adjustments, 0))],
    ],
  );
  const channels = table(
    'Payment methods',
    ['Method', 'Received PKR'],
    [...methods].map(([m, v]) => [m, decimal(v)]),
  );
  const balanceTable = table(
    'Closing balances',
    ['Tenant', 'Property', 'Unit', 'Amount Due PKR', 'Status'],
    balances.map((r) => [
      nameFor(r),
      unitFor(r).property,
      unitFor(r).label,
      decimal(r.balance),
      r.status,
    ]),
  );
  const review = table(
    'Awaiting entries',
    ['Month', 'Tenant', 'Unit', 'Entry'],
    pending.map(({ r, title }) => [r.month, nameFor(r), unitFor(r).label, title]),
  );
  const overview = table(
    'Overview',
    ['Metric', 'Value'],
    [
      ['From', from],
      ['Through', to],
      ['As of', asOf],
      [
        'Property',
        propertyOptions.find((p) => p.id === property)?.name ??
          (resident ? (report.units[0]?.property ?? '') : 'All'),
      ],
      ['Floor', floor || 'All'],
      ['Unit', unit ? unitsById.get(unit)!.label : 'All'],
      ['Tenant', lease ? leasesById.get(lease)!.resident : resident ? (sub ?? '') : 'All'],
      ['Billed PKR', decimal(charges)],
      ['Received PKR', decimal(paid)],
      ['Amount Due (owing accounts)', decimal(end.outstanding)],
      ['Amount Due (overpaid accounts)', decimal(-end.credit)],
      ['Overdue PKR', decimal(end.overdue)],
      ...(end.held !== null && (report.depositsVisible ?? role !== 'manager') ? [['Deposit held PKR', decimal(end.held)]] : []),
      ['Provisional statements', provisional],
      ...(occupancyVisible
        ? [
            ['Occupied units', occupied.size],
            ['Units in inventory', selectedUnits.length],
          ]
        : []),
    ],
  );
  const depositLabels = {
    funded: 'Added to held',
    returned: 'Returned to tenant',
    applied: 'Applied to bill',
    deducted: 'Expenses deducted',
  } as const;
  const deposits = table(
    'Security deposits',
    ['Movement / position', 'PKR'],
    [
      ...Object.entries(depositLabels).map(([key, label]) => [
        label,
        decimal(rows.reduce((s, r) => s + (r.depositPosition?.[key as keyof typeof depositLabels] ?? 0), 0)),
      ]),
      ['Held at period end', decimal(end.held ?? 0)],
      [
        'Unfunded at period end',
        decimal(end.last.reduce((s, r) => s + (r.depositPosition?.unfunded ?? 0), 0)),
      ],
    ],
  );
  const stock = table(
    'Unit occupancy',
    ['Property', 'Unit', 'Floor', 'As of', 'Occupancy'],
    selectedUnits.map((u) => [
      u.property,
      u.label,
      u.floor,
      asOf,
      occupied.has(u.id) ? 'Occupied' : 'Vacant',
    ]),
  );
  const costs = utilityCosts(rows),
    timing = paymentTiming(rows),
    properties = portfolioPerformance(rows, to, leasesById, unitsById);
  return {
    unitsById,
    leasesById,
    propertyUnits,
    floorUnits,
    selectedUnits,
    availableLeases,
    rows,
    end,
    paid,
    charges,
    asOf,
    occupied,
    points,
    distribution,
    methods,
    pending,
    provisional,
    propertyOptions,
    scopeLabel,
    file,
    occupancyVisible,
    balances,
    nameFor,
    unitFor,
    trend,
    history,
    historyTable,
    breakdown,
    channels,
    balanceTable,
    review,
    overview,
    deposits,
    stock,
    costs,
    timing,
    properties,
  };
}
