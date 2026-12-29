export type Unit = { id: string; label: string; floor: string; property: string; property_id: string };
export type Lease = {
  id: string;
  unit_id: string;
  resident: string;
  arrival: string;
  departure: string | null;
};
export type Row = {
  lease: string;
  month: string;
  rent: number;
  shared: number;
  refunds: number;
  additional: number;
  depositCharge: number;
  supplierCredits: number;
  adjustments: number;
  charges: number;
  opening: number;
  net: number;
  paid: number;
  balance: number;
  utilities: { title: string; amount: number }[];
  dueDate: string | null;
  payments: Record<string, number>;
  status: string;
  paidOn: string | null;
  overdue: boolean;
  pending: string[];
  provisional: boolean;
  held: number | null;
  depositPosition: {
    unfunded: number;
    funded: number;
    returned: number;
    applied: number;
    deducted: number;
  } | null;
};
export type DepositEvent = {lease:string; date:string; kind:string; amount:number; change:number; held:number; note:string};
export type Report = { depositsVisible?:boolean; depositEvents?:DepositEvent[]; units: Unit[]; leases: Lease[]; rows: Row[]; today: string; end: string };
export type Table = { title: string; columns: string[]; rows: (string | number)[][] };
export const decimal = (cents: number) => Number(((cents || 0) / 100).toFixed(2));
export const amount = (cents: number) =>
  ((cents || 0) / 100).toLocaleString('en-PK', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
export const monthName = (month: string) =>
  new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(month + '-01T00:00:00Z'),
  );
export const sum = (
  rows: Row[],
  key:
    | 'paid'
    | 'charges'
    | 'rent'
    | 'additional'
    | 'shared'
    | 'refunds'
    | 'supplierCredits'
    | 'depositCharge',
) => rows.reduce((s, r) => s + r[key], 0);

export function snapshot(rows: Row[], end: string) {
  const last = rows.filter((r) => r.month === end);
  return {
    outstanding: last.reduce((s, r) => s + Math.max(0, r.balance), 0),
    credit: last.reduce((s, r) => s + Math.max(0, -r.balance), 0),
    overdue: last.reduce((s, r) => s + (r.overdue ? Math.max(0, r.balance) : 0), 0),
    held: last.every((r) => r.held !== null) ? last.reduce((s, r) => s + (r.held ?? 0), 0) : null,
    last,
  };
}

export function annualTable(rows: Row[], leases: Map<string, Lease>, units: Map<string, Unit>): Table {
  const columns = [
    'Month',
    'Property',
    'Unit',
    'Floor',
    'Tenant',
    'Rent',
    'Additional charges',
    'Refunds',
    'Subtotal',
    'Shared utility / motor',
    'Supplier reimbursement',
    'Deposit charge',
    'Rent incl. charges and utilities',
    'Opening Balance',
    'Other credits / adjustments',
    'Net before payment',
    'Payment received',
    'Payment mode',
    'Carried Forward',
    'Payment recorded',
    'Payment status',
    'Due date',
    'Payment date',
    'Closed without payment',
    'Pending entries',
    'Provisional',
    'Deposit held',
  ];
  return {
    title: 'Monthly statements · PKR',
    columns,
    rows: rows.map((r) => {
      const l = leases.get(r.lease)!,
        u = units.get(l.unit_id)!;
      return [
        r.month,
        u.property,
        u.label,
        u.floor,
        l.resident,
        ...[
          r.rent,
          r.additional,
          r.refunds,
          r.rent + r.additional - r.refunds,
          r.shared,
          r.supplierCredits,
          r.depositCharge,
          r.charges - r.supplierCredits,
          r.opening,
          r.adjustments,
          r.net,
          r.paid,
        ].map(decimal),
        Object.keys(r.payments).join(' + '),
        decimal(r.balance),
        r.paid ? 'Yes' : 'No',
        r.status,
        r.dueDate ?? '',
        r.paidOn ?? '',
        r.status === 'Closed without payment' ? 'Yes' : 'No',
        r.pending.join(' / '),
        r.provisional ? 'Yes' : 'No',
        r.held === null ? '' : decimal(r.held),
      ];
    }),
  };
}

function csvCell(value: string | number) {
  if (typeof value === 'number') return String(value);
  // User-supplied labels may be opened by spreadsheet applications.
  const safe = /^\s*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export function downloadTables(tables: Table[], name: string) {
  const sections = tables.map((t) =>
    [...(tables.length > 1 ? [[t.title]] : []), t.columns, ...t.rows]
      .map((row) => row.map(csvCell).join(','))
      .join('\r\n'),
  );
  const url = URL.createObjectURL(
    new Blob(['\uFEFF', sections.join('\r\n\r\n')], { type: 'text/csv;charset=utf-8' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = name + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
