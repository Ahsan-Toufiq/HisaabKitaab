export type Target = { unit: string; weight: number };
export type Meter = {
  id: string;
  parent: string | null;
  sourceMonth?:string;calculationOnly?: boolean;
  split: 'equal' | 'percent';
  label: string;
  openedOn?:string;closedOn?:string;
  opening: number;
  closing: number;
  targets: Target[];
};
export type Part = { label: string; amount: number } & (
  | { method: 'equal' | 'percent'; targets: Target[] }
  | { method: 'meter'; meters: Meter[] }
);
export type Bill = {
  id: string;
  reimbursementLabel?:string;provider?:string;payer?:string;payerLease?:string;filteredShare?:number|null;
  previousId?:string;occupiedOnly?:boolean;lastMonth:string|null;recurring:boolean;
  version: number;
  cancelledReason: string | null;
  title: string;
  month: string;
  propertyId: string;
  property: string;
  total: number;
  paid: number;
  managedTotal: number;
  serviceStart?: string;
};
export type Share = { recipient: string; component: string; amount: number };
export type Detail = Bill & {
  parts: Part[];
  shares: Share[];
  payments: {
    id: string;
    payer: string;
    resident: string | null;
    amount: number;
    note: string;
    paidOn: string;
    voidReason: string | null;
  }[];
};
export type DraftTarget = { unit: string; percent: string };
export type DraftMeter = {
  id: string;
  parent: string | null;
  sourceMonth?:string;calculationOnly?: boolean;
  label: string;
  openedOn?:string;closedOn?:string;
  opening: string;
  closing: string;
  targets: DraftTarget[];
  weighted: boolean;
};
export type DraftPart = {
  id: string;
  label: string;
  amount: string;
  method: Part['method'];
  targets: DraftTarget[];
  meters: DraftMeter[];
};
export const newMeter = (parent: string | null = null): DraftMeter => ({
  id: crypto.randomUUID(),
  parent,
  label: '',
  opening: '',
  closing: '',
  targets: [],
  weighted: false,
});
export const newPart = (): DraftPart => ({
  id: crypto.randomUUID(),
  label: '',
  amount: '',
  method: 'equal',
  targets: [],
  meters: [],
});
const copyTargets = (targets: Target[]) => targets.map((t) => ({ unit: t.unit, percent: String(t.weight / 100) }));
export function draftParts(parts: Part[], repeat: boolean, consecutive: boolean): DraftPart[] {
  return parts.map((p) => ({
    ...newPart(),
    label: p.label,
    method: p.method,
    amount: repeat ? '' : (p.amount / 100).toFixed(2),
    targets: p.method === 'meter' ? [] : copyTargets(p.targets),
    meters:
      p.method === 'meter'
        ? p.meters.map((m) => ({
            ...m,
            openedOn:repeat?(consecutive?m.closedOn:''):m.openedOn,closedOn:repeat?'':m.closedOn,
            opening: repeat && (!consecutive || m.closing===undefined) ? '' : String((repeat ? m.closing : m.opening) / 1000),
            closing: repeat ? '' : String(m.closing / 1000),
            targets: copyTargets(m.targets),
            weighted: m.split === 'percent',
          }))
        : [],
  }));
}
export function scaled(value: string, places: number, field: string) {
  if (!new RegExp('^\\d{1,9}(\\.\\d{1,' + places + '})?$').test(value.trim()))
    throw new Error('Enter a valid ' + field + '.');
  const [whole, fraction = ''] = value.trim().split('.');
  return Number(whole) * 10 ** places + Number(fraction.padEnd(places, '0'));
}
const targets = (rows: DraftTarget[], weighted: boolean) =>
  rows.map((t) => ({
    unit: t.unit,
    weight: weighted ? scaled(t.percent, 2, 'percentage') : 1,
  }));
export function prepareParts(drafts: DraftPart[], title: string, total: number): Part[] {
  return drafts.map((p) => {
    const common = {
      label: (drafts.length === 1 ? title : p.label).trim(),
      amount: drafts.length === 1 ? total : scaled(p.amount, 2, 'component amount'),
    };
    if (p.method !== 'meter' && !p.targets.length)
      throw new Error('Choose at least one unit or the landlord’s share.');
    if (p.method !== 'meter')
      return { ...common, method: p.method, targets: targets(p.targets, p.method === 'percent') };
    return {
      ...common,
      method: p.method,
      meters: p.meters.map((m) => ({
        ...m,openedOn:m.openedOn||undefined,closedOn:m.closedOn||undefined,
        split: m.weighted ? 'percent' : 'equal',
        opening: scaled(m.opening, 3, 'opening reading'),
        closing: scaled(m.closing, 3, 'closing reading'),
        targets: targets(m.targets, m.weighted),
      })),
    };
  });
}
export function nextMonth(period: string) {
  const date = new Date(period + '-01T12:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString().slice(0, 7);
}
