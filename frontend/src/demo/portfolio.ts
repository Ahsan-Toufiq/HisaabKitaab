import type { Report, Row } from '../dashboard/report';
export const months = [
  '2026-01',
  '2026-02',
  '2026-03',
  '2026-04',
  '2026-05',
  '2026-06',
];
export const currentMonth = months[months.length - 1];
export type Property = { id: string; name: string; address: string };
export type Apartment = {
  id: string;
  property: string;
  label: string;
  floor: string;
  rent: number;
  resident: string;
  arrival: string;
  held: number;
};
export type Entry = {
  id: string;
  unit: string;
  month: string;
  title: string;
  amount: number;
  kind: 'rent' | 'utility' | 'additional' | 'payment';
  date: string;
};
export type Rule = {
  id: string;
  property: string;
  title: string;
  monthly: number;
};
export type Bill = {
  id: string;
  property: string;
  title: string;
  month: string;
  amount: number;
  meters: { unit: string; previous: number; current: number; share: number }[];
};
export type Portfolio = {
  properties: Property[];
  units: Apartment[];
  entries: Entry[];
  rules: Rule[];
  bills: Bill[];
};
export function allocate(total: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!sum)
    throw new Error('Enter some consumption before splitting the bill.');
  const quotas = weights.map((w) => (total * w) / sum),
    shares = quotas.map(Math.floor);
  const ranked = quotas
    .map((q, i) => ({ i, rest: q - shares[i] }))
    .sort((a, b) => b.rest - a.rest);
  for (const { i } of ranked.slice(
    0,
    total - shares.reduce((a, b) => a + b, 0),
  ))
    shares[i]++;
  return shares;
}
export function seed(): Portfolio {
  const properties = [
    { id: 'garden', name: 'Garden Court', address: '18 Garden Lane, Karachi' },
    { id: 'cedar', name: 'Cedar Terraces', address: '7 Cedar Road, Lahore' },
    {
      id: 'arcade',
      name: 'Market Arcade',
      address: '42 Market Street, Islamabad',
    },
  ];
  const units: Apartment[] = [];
  const occupants = [
    ['Sara Malik', 'Hamza Ali', 'Iram Shah', ''],
    ['Daniyal Mir', 'Hina Abbas', 'Omar Aziz', 'Maha Khan'],
    ['Ali Zaman', 'Sana Raza', '', 'Bilal Noor'],
  ];
  properties.forEach((p, pi) =>
    occupants[pi].forEach((resident, i) =>
      units.push({
        id: p.id + '-' + i,
        property: p.id,
        label:
          pi === 2
            ? 'Shop ' + (i + 1)
            : ['Shop G1', 'Flat 101', 'Flat 201', 'Flat 202'][i],
        floor: ['Ground', 'First', 'Second', 'Second'][i],
        rent: (27000 + pi * 4500 + i * 3700) * 100,
        resident,
        arrival: '2026-01-01',
        held: resident ? (40000 + pi * 5000 + i * 3000) * 100 : 0,
      }),
    ),
  );
  const rules = properties.slice(0, 2).map((p, i) => ({
    id: 'rule-' + i,
    property: p.id,
    title: i ? 'Common area cleaning' : 'Building maintenance',
    monthly: (i ? 650 : 850) * 100,
  }));
  const entries: Entry[] = [],
    bills: Bill[] = [];
  months.forEach((month, mi) => {
    for (const p of properties) {
      const occupied = units.filter((u) => u.property === p.id && u.resident);
      if (p.id !== 'arcade' && !(p.id === 'cedar' && month === currentMonth)) {
        const meters = occupied.map((u, i) => {
          const base = 410 + i * 95;
          const prev = base + mi * (22 + i * 4) + (mi * (mi - 1)) / 2;
          return {
            unit: u.id,
            previous: prev,
            current: prev + 22 + i * 4 + mi,
            share: 0,
          };
        });
        const cost = (3200 + mi * 130 + (p.id === 'cedar' ? 690 : 0)) * 100;
        const shares = allocate(
          cost,
          meters.map((m) => m.current - m.previous),
        );
        meters.forEach((m, i) => {
          m.share = shares[i];
          entries.push({
            id: 'water-' + m.unit + month,
            unit: m.unit,
            month,
            title: 'Shared water',
            amount: m.share,
            kind: 'utility',
            date: month + '-01',
          });
        });
        bills.push({
          id: p.id + month,
          property: p.id,
          month,
          title: 'Shared water',
          amount: cost,
          meters,
        });
      }
      occupied.forEach((u, i) => {
        const push = (
          kind: Entry['kind'],
          title: string,
          amount: number,
          day: string,
        ) =>
          entries.push({
            id: kind + u.id + month,
            unit: u.id,
            month,
            title,
            amount,
            kind,
            date: month + '-' + day,
          });
        push('rent', 'Base rent', u.rent, '01');
        const rule = rules.find((r) => r.property === p.id);
        if (rule) push('additional', rule.title, rule.monthly, '01');
        const total = entries
          .filter((e) => e.unit === u.id && e.month === month)
          .reduce((s, e) => s + e.amount, 0);
        let received = total;
        // A February shortfall settled in March gives visitors a balance to trace.
        if (i === 0 && mi === 1) received -= 450000;
        if (i === 0 && mi === 2) received += 450000;
        if (month === currentMonth) {
          if (i === 0) received -= 750000;
          if (i === 1) received += 125000;
          if (i === 2) received = 0;
        }
        if (received)
          push('payment', i % 2 ? 'Cash' : 'Bank transfer', received, '08');
      });
    }
  });
  return { properties, units, rules, bills, entries };
}
export function hasPendingWater(
  data: Portfolio,
  unit: Apartment,
  month: string,
) {
  return (
    unit.property === 'cedar' &&
    month === currentMonth &&
    !data.bills.some((b) => b.property === unit.property && b.month === month)
  );
}
export function makeReport(data: Portfolio): Report {
  const rows: Row[] = [];
  for (const u of data.units.filter((u) => u.resident)) {
    let opening = 0;
    for (const month of months.filter((m) => m >= u.arrival.slice(0, 7))) {
      const items = data.entries.filter(
        (e) => e.month === month && e.unit === u.id,
      );
      const sum = (kind: Entry['kind']) =>
        items.reduce((s, e) => s + (e.kind === kind ? e.amount : 0), 0);
      const rent = sum('rent'),
        shared = sum('utility'),
        additional = sum('additional'),
        paid = sum('payment');
      const charges = rent + shared + additional,
        net = opening + charges,
        balance = net - paid;
      const receipts = items.filter((e) => e.kind === 'payment');
      const payments: Record<string, number> = {};
      for (const e of receipts)
        payments[e.title] = (payments[e.title] ?? 0) + e.amount;
      rows.push({
        lease: u.id,
        month,
        rent,
        shared,
        additional,
        paid,
        charges,
        net,
        balance,
        opening,
        refunds: 0,
        depositCharge: 0,
        supplierCredits: 0,
        adjustments: 0,
        utilities: items
          .filter((e) => e.kind === 'utility')
          .map((e) => ({ title: e.title, amount: e.amount })),
        dueDate: month + '-10',
        payments,
        status:
          paid > 0
            ? balance <= 50000
              ? 'Paid'
              : 'Partially paid'
            : balance > 0
              ? 'Closed without payment'
              : 'Settled',
        paidOn:
          receipts
            .map((e) => e.date)
            .sort()
            .at(-1) ?? null,
        overdue: balance > 0,
        pending: hasPendingWater(data, u, month) ? ['Shared water'] : [],
        provisional: hasPendingWater(data, u, month),
        held: u.held,
        depositPosition: {
          unfunded: 0,
          funded: month === u.arrival.slice(0, 7) ? u.held : 0,
          returned: 0,
          applied: 0,
          deducted: 0,
        },
      });
      opening = balance;
    }
  }
  return {
    today: '2026-06-30',
    end: currentMonth,
    depositsVisible: true,
    units: data.units.map((u) => ({
      id: u.id,
      label: u.label,
      floor: u.floor,
      property_id: u.property,
      property: data.properties.find((p) => p.id === u.property)!.name,
    })),
    leases: data.units
      .filter((u) => u.resident)
      .map((u) => ({
        id: u.id,
        unit_id: u.id,
        resident: u.resident,
        arrival: u.arrival,
        departure: null,
      })),
    depositEvents: data.units
      .filter((u) => u.held > 0)
      .map((u) => ({
        lease: u.id,
        date: u.arrival,
        kind: 'received',
        amount: u.held,
        change: u.held,
        held: u.held,
        note: '',
      })),
    rows,
  };
}
const storageKey = 'estate.public-sample.v1';
export function readPortfolio(): Portfolio {
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (raw) {
      const data = JSON.parse(raw);
      if (
        ['properties', 'units', 'entries', 'bills', 'rules'].every((k) =>
          Array.isArray(data?.[k]),
        )
      )
        return data;
    }
  } catch {
    /* Storage may be unavailable in private browsing. */
  }
  return seed();
}
export function storePortfolio(data: Portfolio) {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(data));
  } catch {
    /* The workspace remains usable in memory. */
  }
}
