import { z } from 'zod';
import { allocate } from './billing.js';
import { HttpError } from './errors.js';
import { cents, month, name, uuid, date } from './validation.js';

export const recipients = z
  .array(
    z.object({
      unit: z.union([uuid, z.literal('property')]),
      weight: z.number().int().min(1).max(10000),
    }),
  )
  .max(200);
const reading = z.number().int().min(0).max(999999999999); // thousandths of a metered unit
const meter = z.object({
  id: uuid,
  parent: uuid.nullable(),
  label: name,
  calculationOnly: z.boolean().optional(),
  openedOn: date.optional(),
  closedOn: date.optional(),
  opening: reading,
  closing: reading,
  split: z.enum(['equal', 'percent']).default('equal'),
  targets: recipients,
});
const base = z.object({ label: name, amount: cents.min(1) });
const component = z.discriminatedUnion('method', [
  base.extend({ method: z.enum(['equal', 'percent']), targets: recipients.min(1) }),
  base.extend({ method: z.literal('meter'), meters: z.array(meter).min(1).max(80) }),
]);
export const billInput = z.object({
  provider:z.string().trim().max(120).default(''),
  title: name,
  propertyId: uuid,
  month,
  serviceStart: month.optional(),
  occupiedOnly: z.boolean().default(false),
  total: cents.min(1),
  parts: z.array(component).min(1).max(30),
});
const invalid = (message) => {
  throw new HttpError(422, message);
};

function weights(targets, method) {
  if (new Set(targets.map((t) => t.unit)).size !== targets.length)
    invalid('Select each recipient once per split.');
  if (method === 'percent' && targets.reduce((sum, t) => sum + t.weight, 0) !== 10000)
    invalid('Percentages must total 100%.');
  return targets.map((t) => ({ unit_id: t.unit, weight: method === 'equal' ? 1 : t.weight }));
}

export function meterBuckets(part) {
  const buckets = new Map();
  for (const m of part.meters) {
    if (buckets.has(m.id)) invalid('Each meter needs a unique identifier.');
    if (m.openedOn && m.closedOn && m.closedOn < m.openedOn)
      invalid('The closing reading date precedes the opening date.');
    const used = m.closing - m.opening;
    if (used < 0) invalid(m.label + ' closes below its opening reading.');
    if (m.parent) {
      const parent = buckets.get(m.parent);
      if (!parent) invalid('A sub-meter must follow its parent meter.');
      parent.remaining -= used;
      if (parent.remaining < 0) invalid(parent.label + ' has less usage than its sub-meters combined.');
    }
    if (m.calculationOnly && m.targets.length)
      invalid('A calculation-only meter cannot have bill recipients.');
    const targets = m.calculationOnly ? [] : weights(m.targets, m.split ?? 'equal');
    buckets.set(m.id, { label: m.label, remaining: used, targets, calculationOnly: m.calculationOnly });
  }
  const consuming = [...buckets].filter(([, b]) => b.remaining > 0);
  if (!consuming.length) invalid('Enter some usage or split the standing charge separately.');
  const amounts = allocate(
    part.amount,
    consuming.map(([id, b]) => ({ unit_id: id, weight: b.remaining })),
  );
  return { consuming, amounts };
}

function metered(part) {
  const { consuming, amounts } = meterBuckets(part);
  const totals = new Map();
  for (const [id, b] of consuming) {
    if (b.calculationOnly) continue;
    if (!b.targets.length) invalid('Choose who covers the remaining usage on ' + b.label + '.');
    for (const [unit, share] of allocate(amounts.get(id), b.targets))
      totals.set(unit, (totals.get(unit) ?? 0) + share);
  }
  return totals;
}

export function splitBill(bill) {
  if (bill.parts.reduce((sum, part) => sum + part.amount, 0) !== bill.total)
    invalid('Component amounts must add up to the supplier total.');
  return bill.parts.flatMap((part) => {
    const amounts =
      part.method === 'meter' ? metered(part) : allocate(part.amount, weights(part.targets, part.method));
    return [...amounts].map(([unit, amount]) => ({ component: part.label, unit, amount }));
  });
}
