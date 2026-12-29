import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { name, uuid, month, billingMonth } from './validation.js';
import { HttpError, required } from './errors.js';
import { requireAccess } from './auth.js';
import { recipients } from './shared-allocation.js';

const base = z.object({ label: name });
const template = z
  .array(
    z.discriminatedUnion('method', [
      base.extend({ method: z.enum(['equal', 'percent']), targets: recipients.min(1) }),
      base.extend({
        method: z.literal('meter'),
        meters: z
          .array(
            z.object({
              id: uuid,
              label: name,
              calculationOnly: z.boolean().optional(),
              parent: uuid.nullable(),
              split: z.enum(['percent', 'equal']),
              targets: recipients,
            }),
          )
          .min(1)
          .max(80),
      }),
    ]),
  )
  .min(1)
  .max(30);
export function registerTemplates(router, pool, mutation) {
  const fields = z.object({
    title: name,
    reimbursementLabel: z.string().trim().max(120).default(''),
    provider: z.string().trim().max(120).default(''),
    payer: z.enum(['landlord', 'manager', 'tenant']).nullable().default(null),
    payerLease: uuid.nullable().default(null),
    start: month,
    propertyId: uuid,
    parts: template,
    occupiedOnly: z.boolean(),
  });
  async function configure(db, org, b, existing) {
    required(
      await db.query('SELECT id FROM hisaab_kitaab.properties WHERE org_id=$1 AND id=$2', [
        org,
        b.propertyId,
      ]),
    );
    if ((b.payer === 'tenant') !== Boolean(b.payerLease))
      throw new HttpError(422, 'Select the paying lease.');
    if (b.payerLease)
      required(
        await db.query(
          'SELECT id FROM hisaab_kitaab.leases WHERE org_id=$1 AND property_id=$2 AND id=$3 AND start_month<=$4 AND (end_month IS NULL OR end_month>=$4)',
          [org, b.propertyId, b.payerLease, billingMonth(b.start)],
        ),
      );
    const units = new Set();
    function split(rows, method) {
      if (new Set(rows.map((t) => t.unit)).size !== rows.length)
        throw new HttpError(422, 'Select each recipient once.');
      if (method === 'percent' && rows.length && rows.reduce((sum, t) => sum + t.weight, 0) !== 10000)
        throw new HttpError(422, 'Percentages must total 100%.');
      for (const t of rows) if (t.unit !== 'property') units.add(t.unit);
    }
    for (const p of b.parts) {
      if (p.method !== 'meter') {
        split(p.targets, p.method);
        continue;
      }
      const seen = new Set();
      for (const m of p.meters) {
        if (seen.has(m.id) || (m.parent && !seen.has(m.parent)))
          throw new HttpError(422, 'Check the meter connections.');
        if (m.calculationOnly && m.targets.length)
          throw new HttpError(422, 'Clear recipients for a calculation-only meter.');
        if (!m.calculationOnly && !m.targets.length && !p.meters.some((child) => child.parent === m.id))
          throw new HttpError(422, 'Choose who pays for ' + m.label + '.');
        seen.add(m.id);
        split(m.targets, m.split);
      }
    }
    const selected = await db.query(
      'SELECT id FROM hisaab_kitaab.units WHERE org_id=$1 AND property_id=$2 AND id=ANY($3::uuid[])',
      [org, b.propertyId, [...units]],
    );
    if (selected.rowCount !== units.size) throw new HttpError(422, 'Choose units at this property.');
    if (existing) {
      const rule = required(
        await db.query(
          'SELECT start_month::text FROM hisaab_kitaab.utility_schedules WHERE org_id=$1 AND property_id=$2 AND series_id=$3',
          [org, b.propertyId, existing],
        ),
      );
      const period = billingMonth(b.start);
      if (period < rule.start_month) throw new HttpError(422, 'Choose a month within this schedule.');
      const posted = await db.query(
        'SELECT 1 FROM hisaab_kitaab.shared_bills WHERE org_id=$1 AND property_id=$2 AND series_id=$3 AND month>=$4 AND cancelled_reason IS NULL LIMIT 1',
        [org, b.propertyId, existing, period],
      );
      if (posted.rowCount)
        throw new HttpError(
          409,
          'Choose a month after all posted bills. For a posted period, edit its bill.',
        );
      await db.query(
        `INSERT INTO hisaab_kitaab.utility_revisions(org_id,property_id,series_id,effective_month,title,template,occupied_only,provider,payer,payer_lease,reimbursement_label) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
          ON CONFLICT(org_id,property_id,series_id,effective_month) DO UPDATE SET title=excluded.title,template=excluded.template,occupied_only=excluded.occupied_only,provider=excluded.provider,payer=excluded.payer,payer_lease=excluded.payer_lease,reimbursement_label=excluded.reimbursement_label`,
        [
          org,
          b.propertyId,
          existing,
          period,
          b.title,
          JSON.stringify(b.parts),
          b.occupiedOnly,
          b.provider,
          b.payer,
          b.payerLease, b.reimbursementLabel,
        ],
      );
      return { event: 'utility.rule_revised', response: { id: existing }, details: { id: existing, ...b } };
    }
    const id = randomUUID();
    await db.query(
      'INSERT INTO hisaab_kitaab.utility_schedules(org_id,property_id,series_id,start_month,title,template,occupied_only,provider,payer,payer_lease,reimbursement_label) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [
        org,
        b.propertyId,
        id,
        billingMonth(b.start),
        b.title,
        JSON.stringify(b.parts),
        b.occupiedOnly,
        b.provider,
        b.payer,
        b.payerLease, b.reimbursementLabel,
      ],
    );
    return { event: 'utility.rule_created', response: { id }, details: { id, ...b } };
  }
  mutation(router, pool, 'post', '/utility-templates', 'admin', fields, configure, { replay: true });
  mutation(router, pool, 'put', '/utility-templates/:id', 'admin', fields, configure, { replay: true });
  router.get('/utility-templates/:id', async (req, res) => {
    requireAccess(req.user, 'billing');
    const period = billingMonth(month.parse(req.query.month ?? '2099-12'));
    const row = required(
      await pool.query(
        `SELECT s.series_id AS id,p.name AS property,s.property_id AS "propertyId",
      CASE WHEN r.effective_month>=coalesce(b.month,'1900-01-01') THEN r.title ELSE coalesce(b.title,s.title) END AS title,
      CASE WHEN r.effective_month>=coalesce(b.month,'1900-01-01') THEN r.template ELSE coalesce(b.recipe,s.template) END AS parts,
      CASE WHEN r.effective_month>=coalesce(b.month,'1900-01-01') THEN r.occupied_only ELSE coalesce(b.occupied_only,s.occupied_only) END AS "occupiedOnly",
      coalesce(r.reimbursement_label,s.reimbursement_label) AS "reimbursementLabel",
      CASE WHEN r.effective_month IS NULL THEN s.provider ELSE r.provider END AS provider,
      CASE WHEN r.effective_month IS NULL THEN s.payer ELSE r.payer END AS payer,
      CASE WHEN r.effective_month IS NULL THEN s.payer_lease ELSE r.payer_lease END AS "payerLease",b.recipe AS previous,to_char(b.month,'YYYY-MM') AS month,b.version,b.id AS "previousId"
      FROM hisaab_kitaab.utility_schedules s JOIN hisaab_kitaab.properties p ON p.org_id=s.org_id AND p.id=s.property_id
      LEFT JOIN LATERAL(SELECT * FROM hisaab_kitaab.shared_bills b WHERE b.org_id=s.org_id AND b.series_id=s.series_id AND b.month<$3 AND b.cancelled_reason IS NULL ORDER BY b.month DESC LIMIT 1)b ON true
      LEFT JOIN LATERAL(SELECT * FROM hisaab_kitaab.utility_revisions r WHERE r.org_id=s.org_id AND r.series_id=s.series_id AND r.effective_month<=$3 ORDER BY r.effective_month DESC LIMIT 1)r ON true
      WHERE s.org_id=$1 AND s.series_id=$2`,
        [req.user.org_id, uuid.parse(req.params.id), period],
      ),
    );
    // Read by stable meter ID, including meters reintroduced by a schedule revision.
    const history = await pool.query(
      `SELECT DISTINCT ON (meter->>'id') meter,to_char(b.month,'YYYY-MM') AS month
      FROM hisaab_kitaab.shared_bills b CROSS JOIN LATERAL jsonb_array_elements(b.recipe) part
      CROSS JOIN LATERAL jsonb_array_elements(part->'meters') meter
      WHERE b.org_id=$1 AND b.series_id=$2 AND b.month<$3 AND b.cancelled_reason IS NULL
      ORDER BY meter->>'id',b.month DESC,b.id`,
      [req.user.org_id, row.id, period],
    );
    const readings = new Map(history.rows.map((r) => [r.meter.id, { ...r.meter, sourceMonth: r.month }]));
    row.parts = (row.parts ?? []).map((p) =>
      p.method !== 'meter'
        ? p
        : {
            ...p,
            meters: p.meters.map((m) => ({
              ...m,
              sourceMonth: readings.get(m.id)?.sourceMonth,
              closing: readings.get(m.id)?.closing,
              closedOn: readings.get(m.id)?.closedOn,
            })),
          },
    );
    delete row.previous;
    res.json(row);
  });
  mutation(
    router,
    pool,
    'patch',
    '/utility-templates/:id',
    'admin',
    z.object({ end: month.nullable() }),
    async (db, org, b, id) => {
      const end = b.end ? billingMonth(b.end) : null;
      required(
        await db.query(
          'UPDATE hisaab_kitaab.utility_schedules SET end_month=$3 WHERE org_id=$1 AND series_id=$2 AND ($3::date IS NULL OR start_month<=$3) RETURNING series_id',
          [org, id, end],
        ),
      );
      return { event: 'utility.schedule_updated', details: { id, ...b } };
    },
  );
}
