import { registerTemplates } from './utility-templates.js';
import { z } from 'zod';
import { requireAccess, digest } from './auth.js';
import { transaction } from './db.js';
import { billingToday } from './billing.js';
import { HttpError, required } from './errors.js';
import { billInput, splitBill } from './shared-allocation.js';
import { billingMonth, cents, date, month, note, paging, uuid } from './validation.js';

// Keep participant matching ahead of pagination, including historical leases on posted bills.
const scopeValues = (query) => [
  uuid.optional().parse(query.property),
  uuid.optional().parse(query.unit),
  paging.shape.q.parse(query.tenant),
];
const participantShare = `LEFT JOIN LATERAL (
  SELECT sum(s.amount)::float8 AS amount FROM hisaab_kitaab.allocated_shares s
  LEFT JOIN hisaab_kitaab.leases l ON l.org_id=s.org_id AND l.id=s.lease_id
  WHERE s.org_id=b.org_id AND s.bill_id=b.id AND ($6::uuid IS NOT NULL OR $7<>'')
    AND ($6 IS NULL OR s.unit_id=$6) AND ($7='' OR strpos(lower(l.resident),lower($7))>0)
) scoped ON true`;
const billSelect = (
  filtered = false,
) => `SELECT b.id,b.title,b.provider,b.occupied_only AS "occupiedOnly",b.property_id AS "propertyId",p.name AS property,(SELECT to_char(s.end_month,'YYYY-MM') FROM hisaab_kitaab.utility_schedules s WHERE s.org_id=b.org_id AND s.property_id=b.property_id AND s.series_id=b.series_id) AS "lastMonth", EXISTS(SELECT 1 FROM hisaab_kitaab.utility_schedules s WHERE s.org_id=b.org_id AND s.property_id=b.property_id AND s.series_id=b.series_id) AS recurring,b.cancelled_reason AS "cancelledReason",
  to_char(b.month,'YYYY-MM') AS month,to_char(b.service_start,'YYYY-MM') AS "serviceStart",b.total::float8 AS total,b.version,
  (SELECT coalesce(sum(bs.amount),0)::float8 FROM hisaab_kitaab.bill_shares bs
    WHERE bs.org_id=b.org_id AND bs.bill_id=b.id AND bs.version=b.version) AS "managedTotal",
  (SELECT coalesce(sum(s.amount),0)::float8 FROM hisaab_kitaab.supplier_payments s
    WHERE s.org_id=b.org_id AND s.bill_id=b.id AND s.void_reason IS NULL) AS paid ${filtered ? ', scoped.amount AS "filteredShare"' : ''}
  FROM hisaab_kitaab.shared_bills b ${filtered ? participantShare : ''} JOIN hisaab_kitaab.properties p ON p.org_id=b.org_id AND p.id=b.property_id`;

async function billRow(db, org, id) {
  return required(await db.query(billSelect() + ' WHERE b.org_id=$1 AND b.id=$2', [org, id]));
}

async function preview(db, org, body, editingId = null) {
  const ids = new Set(
    body.parts
      .flatMap((part) => (part.method === 'meter' ? part.meters.flatMap((m) => m.targets) : part.targets))
      .map((t) => t.unit),
  );
  ids.delete('property');
  required(
    await db.query('SELECT id FROM hisaab_kitaab.properties WHERE org_id=$1 AND id=$2', [
      org,
      body.propertyId,
    ]),
  );
  const units = await db.query(
    `SELECT u.id,u.label,CASE h.recipient WHEN 'outgoing' THEN h.departing_id WHEN 'incoming' THEN h.incoming_id WHEN 'property' THEN NULL ELSE l.id END AS lease, coalesce(assigned.resident,l.resident) AS resident,h.recipient FROM hisaab_kitaab.units u
    LEFT JOIN hisaab_kitaab.leases l ON (l.org_id,l.unit_id)=(u.org_id,u.id)
      AND l.start_month<=$4 AND (l.end_month IS NULL OR l.end_month>=$4)
    LEFT JOIN hisaab_kitaab.handovers h ON (h.org_id,h.unit_id,h.month)=(u.org_id,u.id,$4)
    LEFT JOIN hisaab_kitaab.leases assigned ON assigned.id=CASE WHEN h.recipient='incoming' THEN h.incoming_id WHEN h.recipient='outgoing' THEN h.departing_id END
    WHERE u.org_id=$1 AND u.property_id=$2 AND u.id=ANY($3::uuid[])`,
    [org, body.propertyId, [...ids], billingMonth(body.month)],
  );
  if (units.rowCount !== ids.size) throw new HttpError(422, 'Choose units belonging to this property.');
  const occupants = new Map(units.rows.map((u) => [u.id, u]));
  if (editingId) {
    const prior = await db.query(
      `SELECT DISTINCT s.unit_id,s.lease_id,l.resident,s.recipient FROM hisaab_kitaab.allocated_shares s
      LEFT JOIN hisaab_kitaab.leases l ON l.id=s.lease_id WHERE s.org_id=$1 AND s.bill_id=$2 AND s.unit_id IS NOT NULL`,
      [org, editingId],
    );
    for (const old of prior.rows) {
      const unit = occupants.get(old.unit_id);
      if (unit)
        Object.assign(unit, { lease: old.lease_id, resident: old.resident, recipient: old.recipient });
    }
  }
  function eligible(targets, split) {
    if (!body.occupiedOnly || split === 'percent') return targets;
    const result = targets.filter(
      (t) => t.unit === 'property' || occupants.get(t.unit)?.lease || occupants.get(t.unit)?.recipient,
    );
    return result.length || !targets.length ? result : [{ unit: 'property', weight: 1 }];
  }
  const applied = body.parts.map((p) =>
    p.method === 'meter'
      ? { ...p, meters: p.meters.map((m) => ({ ...m, targets: eligible(m.targets, m.split) })) }
      : { ...p, targets: eligible(p.targets, p.method) },
  );
  const amounts = splitBill({ ...body, parts: applied });
  const shares = amounts.map((s) => {
    const unit = occupants.get(s.unit);
    return {
      ...s,
      lease: unit?.lease ?? null,
      handover: unit?.recipient ?? null,
      recipient: unit
        ? unit.label +
          ' · ' +
          (unit.recipient === 'property'
            ? 'Landlord covers'
            : unit.recipient === 'incoming' && !unit.lease
              ? 'Reserved for incoming tenant'
              : (unit.resident ?? 'Vacant · property covers'))
        : 'Property share',
    };
  });
  return { applied, shares, confirmation: digest(JSON.stringify([body, shares])) };
}

const paymentFields = z.object({
  payer: z.enum(['landlord', 'manager', 'tenant']),
  leaseId: uuid.optional(),
  amount: cents.min(1),
  paidOn: date.optional(),
  note: note.default(''),
});
async function recordPayment(db, org, body, id, actor, posting = false) {
  const bill = await billRow(db, org, id);
  if (bill.cancelledReason) throw new HttpError(409, 'This expense was cancelled.');
  const paidOn = body.paidOn ?? (body.payer === 'tenant' ? bill.month + '-01' : null);
  if (!paidOn) throw new HttpError(422,'Enter the supplier payment date.');
  if (paidOn > billingToday()) throw new HttpError(422, 'Enter a payment date on or before today.');
  if (body.amount > bill.managedTotal - bill.paid)
    throw new HttpError(422, 'Payment exceeds the amount still owed to the supplier.');
  let unit = null;
  if (body.payer === 'tenant') {
    if (!body.leaseId) throw new HttpError(422, 'Select the tenant who paid.');
    const lease = required(
      await db.query(
        `SELECT unit_id,start_month::text,end_month::text FROM hisaab_kitaab.leases
        WHERE org_id=$1 AND property_id=$2 AND id=$3`,
        [org, bill.propertyId, body.leaseId],
      ),
    );
    if (
      posting &&
      (bill.month < lease.start_month.slice(0, 7) ||
        (lease.end_month && bill.month > lease.end_month.slice(0, 7)))
    )
      throw new HttpError(
        422,
        'The default payer is no longer on this lease. Choose the payer for this bill.',
      );
    if (paidOn < lease.start_month)
      throw new HttpError(422, 'Payment precedes the start of this lease.');
    unit = lease.unit_id;
  } else if (body.leaseId) throw new HttpError(422, 'Only a tenant payment can credit a lease.');
  const row = required(
    await db.query(
      `INSERT INTO hisaab_kitaab.supplier_payments(org_id,property_id,bill_id,payer,unit_id,lease_id,amount,paid_on,note)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [org, bill.propertyId, id, body.payer, unit, body.leaseId ?? null, body.amount, paidOn, body.note],
    ),
  );
  return {
    depositCheck: { lease: body.leaseId, from: paidOn },
    event: 'supplier.payment_recorded',
    details: { billId: id, ...row, ...body },
    response: row,
  };
}

export function registerSharedBills(router, pool, mutation) {
  registerTemplates(router, pool, mutation);
  router.get('/shared-bills', async (req, res) => {
    requireAccess(req.user, 'read');
    const { page, q } = paging.parse(req.query);
    const period = req.query.month ? billingMonth(month.parse(req.query.month)) : null;
    const property = uuid.optional().parse(req.query.property);
    const result = await pool.query(
      billSelect(true) +
        ` WHERE b.org_id=$1 AND (($6 IS NULL AND $7='') OR scoped.amount IS NOT NULL) AND ($2::date IS NULL OR b.month=$2)
      AND ($3::uuid IS NULL OR b.property_id=$3) AND ($4='' OR strpos(lower(b.title||' '||p.name),lower($4))>0)
      ORDER BY b.month DESC,p.name,b.title,b.id LIMIT 26 OFFSET $5`,
      [req.user.org_id, period, property ?? null, q, (page - 1) * 25, ...scopeValues(req.query).slice(1)],
    );
    res.json({ rows: result.rows.slice(0, 25), more: result.rowCount > 25 });
  });
  router.get('/shared-bills/setups', async (req, res) => {
    requireAccess(req.user, 'billing');
    const period = billingMonth(month.parse(req.query.month));
    const { page, q } = paging.parse(req.query);
    const result = await pool.query(
      `SELECT * FROM (SELECT DISTINCT ON (b.series_id) b.id,b.title,p.name AS property,
      to_char(b.month,'YYYY-MM') AS month FROM hisaab_kitaab.shared_bills b
      JOIN hisaab_kitaab.properties p ON p.org_id=b.org_id AND p.id=b.property_id
      WHERE b.org_id=$1 AND ($5::uuid IS NULL OR b.property_id=$5)
      AND (($6::uuid IS NULL AND $7='') OR EXISTS(SELECT 1 FROM hisaab_kitaab.allocated_shares a LEFT JOIN hisaab_kitaab.leases l ON l.org_id=a.org_id AND l.id=a.lease_id WHERE a.org_id=b.org_id AND a.bill_id=b.id AND ($6 IS NULL OR a.unit_id=$6) AND ($7='' OR strpos(lower(l.resident),lower($7))>0)))
      AND b.month<$2 AND b.cancelled_reason IS NULL AND NOT EXISTS (SELECT 1 FROM hisaab_kitaab.utility_schedules us WHERE us.org_id=b.org_id AND us.series_id=b.series_id)
      AND NOT EXISTS (SELECT 1 FROM hisaab_kitaab.shared_bills current WHERE current.org_id=b.org_id
        AND current.property_id=b.property_id AND current.series_id=b.series_id AND current.month=$2 AND current.cancelled_reason IS NULL)
      ORDER BY b.series_id,b.month DESC) previous
      WHERE ($3='' OR strpos(lower(title||' '||property),lower($3))>0)
      ORDER BY month DESC,property,title,id LIMIT 26 OFFSET $4`,
      [req.user.org_id, period, q, (page - 1) * 25, ...scopeValues(req.query)],
    );
    res.json({ rows: result.rows.slice(0, 25), more: result.rowCount > 25 });
  });
  router.get('/utility-rules', async (req, res) => {
    requireAccess(req.user, 'read');
    const { page } = paging.parse(req.query),
      period = billingMonth(month.parse(req.query.month));
    const due = req.query.view === 'due';
    const rows = await pool.query(
      `SELECT coalesce(b.id,s.series_id) AS id,s.series_id AS "ruleId",b.id IS NULL AS fresh,CASE WHEN rev.effective_month>=coalesce(b.month,'1900-01-01') THEN rev.title ELSE coalesce(b.title,s.title) END AS title,p.name AS property,to_char(coalesce(b.month,s.start_month),'YYYY-MM') AS month,to_char(s.start_month,'YYYY-MM') AS start,
      to_char(s.end_month,'YYYY-MM') AS "lastMonth" FROM hisaab_kitaab.utility_schedules s
      JOIN hisaab_kitaab.properties p ON p.org_id=s.org_id AND p.id=s.property_id
      LEFT JOIN LATERAL (SELECT id,title,month,recipe FROM hisaab_kitaab.shared_bills b WHERE b.org_id=s.org_id AND b.property_id=s.property_id AND b.series_id=s.series_id
        AND (NOT $3 OR b.month<$2) ORDER BY (b.cancelled_reason IS NULL) DESC,b.month DESC,b.id LIMIT 1) b ON true
      LEFT JOIN LATERAL(SELECT r.title,r.effective_month,r.template FROM hisaab_kitaab.utility_revisions r WHERE r.org_id=s.org_id AND r.series_id=s.series_id AND r.effective_month<=$2 ORDER BY r.effective_month DESC LIMIT 1) rev ON true
      WHERE s.org_id=$1 AND ($5::uuid IS NULL OR s.property_id=$5)
      AND (($6::uuid IS NULL AND $7='') OR EXISTS(SELECT 1 FROM hisaab_kitaab.units u WHERE u.org_id=s.org_id AND u.property_id=s.property_id
          AND ($6 IS NULL OR u.id=$6) AND ($7='' OR EXISTS (SELECT 1 FROM hisaab_kitaab.leases l WHERE l.org_id=u.org_id AND l.unit_id=u.id AND l.start_month<=$2 AND (l.end_month IS NULL OR l.end_month>=$2) AND strpos(lower(l.resident),lower($7))>0))
          AND jsonb_path_exists(CASE WHEN rev.effective_month>=coalesce(b.month,'1900-01-01') THEN rev.template ELSE coalesce(b.recipe,s.template) END,'$[*].**.targets[*] ? (@.unit == $unit)',jsonb_build_object('unit',u.id::text))))
      AND (b.id IS NOT NULL OR s.template IS NOT NULL) AND (NOT $3 OR (s.start_month<=$2 AND (s.end_month IS NULL OR s.end_month>=$2)
        AND NOT EXISTS(SELECT 1 FROM hisaab_kitaab.shared_bills posted WHERE posted.org_id=s.org_id AND posted.property_id=s.property_id AND posted.series_id=s.series_id AND $2 BETWEEN coalesce(posted.service_start,posted.month) AND posted.month AND posted.cancelled_reason IS NULL)))
      ORDER BY p.name,title,s.series_id LIMIT 26 OFFSET $4`,
      [req.user.org_id, period, due, (page - 1) * 25, ...scopeValues(req.query)],
    );
    res.json({ rows: rows.rows.slice(0, 25), more: rows.rowCount > 25 });
  });
  mutation(
    router,
    pool,
    'put',
    '/shared-bills/:id/schedule',
    'admin',
    z.object({ end: month.nullable() }),
    async (db, org, b, id) => {
      const bill = required(
        await db.query(
          'SELECT property_id,series_id,month::text,cancelled_reason FROM hisaab_kitaab.shared_bills WHERE org_id=$1 AND id=$2',
          [org, id],
        ),
      );
      if (bill.cancelled_reason) throw new HttpError(409, 'Choose an active bill.');
      const end = b.end ? billingMonth(b.end) : null;
      if (end && end < bill.month) throw new HttpError(422, 'Choose a last month on or after this bill.');
      await db.query(
        `INSERT INTO hisaab_kitaab.utility_schedules(org_id,property_id,series_id,start_month,end_month) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(org_id,property_id,series_id) DO UPDATE SET end_month=excluded.end_month`,
        [org, bill.property_id, bill.series_id, bill.month, end],
      );
      return { event: 'utility.schedule_updated', details: { id, ...b } };
    },
  );
  router.get('/shared-bills/:id', async (req, res) => {
    requireAccess(req.user, 'read');
    const org = req.user.org_id,
      id = uuid.parse(req.params.id);
    res.json(
      await transaction(
        pool,
        async (db) => {
          const bill = await billRow(db, org, id);
          const { recipe: parts } = required(
            await db.query('SELECT recipe FROM hisaab_kitaab.shared_bills WHERE org_id=$1 AND id=$2', [
              org,
              id,
            ]),
          );
          const shares = await db.query(
            `SELECT s.component,s.amount::float8 AS amount,
        coalesce(u.label||' · '||coalesce(l.resident,CASE WHEN s.recipient='incoming' THEN 'Reserved for incoming tenant' ELSE 'Property covers' END),'Property share') AS recipient
        FROM hisaab_kitaab.allocated_shares s LEFT JOIN hisaab_kitaab.units u ON u.id=s.unit_id
        LEFT JOIN hisaab_kitaab.leases l ON l.id=s.lease_id WHERE s.org_id=$1 AND s.bill_id=$2 ORDER BY s.id`,
            [org, id],
          );
          const payments = await db.query(
            `SELECT s.id,s.payer,l.resident,s.amount::float8 AS amount,s.note,s.paid_on::text AS "paidOn",
        s.void_reason AS "voidReason" FROM hisaab_kitaab.supplier_payments s LEFT JOIN hisaab_kitaab.leases l ON l.id=s.lease_id
        WHERE s.org_id=$1 AND s.bill_id=$2 ORDER BY s.paid_on,s.created_at,s.id`,
            [org, id],
          );
          return { ...bill, parts, shares: shares.rows, payments: payments.rows };
        },
        'read',
      ),
    );
  });
  router.post('/shared-bills/preview', async (req, res) => {
    requireAccess(req.user, 'billing');
    res.json(
      await transaction(
        pool,
        (db) =>
          preview(db, req.user.org_id, billInput.parse(req.body), uuid.optional().parse(req.body.editingId)),
        'read',
      ),
    );
  });

  const postFields = billInput.extend({ confirmation: z.string().length(64) });
  async function postBill(db, org, input, id, actor) {
    const body = billInput.parse(input);
    const { applied, shares, confirmation } = await preview(db, org, body, id);
    if (confirmation !== input.confirmation)
      throw new HttpError(409, 'The split or occupancy changed. Review the updated shares.');
    const period = billingMonth(body.month);
    const start = body.serviceStart ? billingMonth(body.serviceStart) : period;
    if (start > period) throw new HttpError(422, 'Service cannot start after the billing month.');
    let series = null;
    let row;
    if (id) {
      const prior = await billRow(db, org, id);
      series = required(
        await db.query('SELECT series_id FROM hisaab_kitaab.shared_bills WHERE org_id=$1 AND id=$2', [
          org,
          id,
        ]),
      ).series_id;
      if (prior.cancelledReason) throw new HttpError(409, 'This expense was cancelled.');
      if (prior.version !== input.version)
        throw new HttpError(409, 'This bill has changed. Reopen it before editing.');
      if (prior.propertyId !== body.propertyId || prior.month !== body.month)
        throw new HttpError(422, 'The property and billing month are fixed once posted.');
      if (shares.reduce((sum, share) => sum + share.amount, 0) < prior.paid)
        throw new HttpError(
          422,
          'The managed portion would be less than payments already recorded. Correct those payments before revising the split.',
        );
      row = required(
        await db.query(
          `UPDATE hisaab_kitaab.shared_bills SET title=$3,total=$4,recipe=$5,version=version+1
        WHERE org_id=$1 AND id=$2 RETURNING id,version`,
          [org, id, body.title, body.total, JSON.stringify(body.parts)],
        ),
      );
    } else {
      if (input.ruleId) {
        const rule = required(
          await db.query(
            'SELECT series_id FROM hisaab_kitaab.utility_schedules WHERE org_id=$1 AND property_id=$2 AND series_id=$3 AND start_month<=$4 AND (end_month IS NULL OR end_month>=$4)',
            [org, body.propertyId, input.ruleId, period],
          ),
        );
        series = rule.series_id;
      }
      if (input.ruleId) {
        const previous = await db.query(
          'SELECT id FROM hisaab_kitaab.shared_bills WHERE org_id=$1 AND series_id=$2 AND month<$3 AND cancelled_reason IS NULL ORDER BY month DESC LIMIT 1',
          [org, series, period],
        );
        if ((previous.rows[0]?.id ?? null) !== (input.reuseFrom ?? null))
          throw new HttpError(409, 'Previous readings changed. Reopen this monthly entry.');
      }
      if (input.reuseFrom) {
        const previous = required(
          await db.query(
            `SELECT series_id,month::text,version FROM hisaab_kitaab.shared_bills
          WHERE org_id=$1 AND property_id=$2 AND id=$3`,
            [org, body.propertyId, input.reuseFrom],
          ),
        );
        if (
          (series && series !== previous.series_id) ||
          (input.reuseVersion && previous.version !== input.reuseVersion)
        )
          throw new HttpError(
            409,
            'The preceding bill changed. Reopen the monthly entry to refresh its readings.',
          );
        if (period <= previous.month) throw new HttpError(422, 'Choose a month after the source bill.');
        series = previous.series_id;
      }
      row = required(
        await db.query(
          `INSERT INTO hisaab_kitaab.shared_bills(org_id,property_id,month,title,total,recipe,series_id)
        VALUES ($1,$2,$3,$4,$5,$6,coalesce($7::uuid,gen_random_uuid())) RETURNING id,version`,
          [org, body.propertyId, period, body.title, body.total, JSON.stringify(body.parts), series],
        ),
      );
    }
    if (series) {
      const overlap = await db.query(
        `SELECT to_char(month,'YYYY-MM') AS month FROM hisaab_kitaab.shared_bills
        WHERE org_id=$1 AND series_id=$2 AND id<>$3 AND cancelled_reason IS NULL
          AND coalesce(service_start,month)<=$4 AND month>=$5 LIMIT 1`,
        [org, series, row.id, period, start],
      );
      if (overlap.rowCount)
        throw new HttpError(
          409,
          'This period is already covered by the ' +
            overlap.rows[0].month +
            ' bill. Revise its service period and supplier amount before posting a separate bill.',
        );
    }
    await db.query(
      'UPDATE hisaab_kitaab.shared_bills SET provider=$6,service_start=$5,occupied_only=$3,applied_recipe=$4 WHERE org_id=$1 AND id=$2',
      [org, row.id, body.occupiedOnly, JSON.stringify(applied), start, body.provider],
    );
    await db.query(
      `INSERT INTO hisaab_kitaab.bill_shares(org_id,property_id,bill_id,version,component,unit_id,lease_id,amount,handover_month)
      SELECT $1,$2,$3,$4,* FROM unnest($5::text[],$6::uuid[],$7::uuid[], $8::bigint[],$9::date[])`,
      [
        org,
        body.propertyId,
        row.id,
        row.version,
        shares.map((s) => s.component),
        shares.map((s) => (s.unit === 'property' ? null : s.unit)),
        shares.map((s) => (s.handover === 'incoming' ? null : s.lease)),
        shares.map((s) => s.amount),
        shares.map((s) => (s.handover ? period : null)),
      ],
    );
    if (input.payments?.length) {
      requireAccess(actor, 'payments');
      for (const payment of input.payments) await recordPayment(db, org, payment, row.id, actor, true);
    }
    return {
      depositCheck: { property: body.propertyId },
      event: id ? 'shared_bill.revised' : 'shared_bill.posted',
      details: { ...body, ...row, payments: input.payments },
      response: row,
    };
  }
  mutation(
    router,
    pool,
    'post',
    '/shared-bills',
    'billing',
    postFields.extend({
      payments: z.array(paymentFields).max(30).default([]),
      reuseFrom: uuid.optional(),
      reuseVersion: z.number().int().positive().optional(),
      ruleId: uuid.optional(),
    }),
    postBill,
    { replay: true },
  );
  mutation(
    router,
    pool,
    'put',
    '/shared-bills/:id',
    'billing',
    postFields.extend({ version: z.number().int().positive() }),
    postBill,
    { replay: true },
  );

  mutation(router, pool, 'post', '/shared-bills/:id/payments', 'payments', paymentFields, recordPayment, {
    replay: true,
  });
  mutation(
    router,
    pool,
    'post',
    '/shared-bills/:id/cancel',
    'billing',
    z.object({ reason: note.min(3), version: z.number().int().positive() }),
    async (db, org, body, id) => {
      const bill = await billRow(db, org, id);
      if (bill.paid)
        throw new HttpError(409, 'Reverse recorded supplier payments before cancelling this expense.');
      if (bill.cancelledReason || bill.version !== body.version)
        throw new HttpError(409, 'This expense has changed. Reopen it.');
      await db.query('UPDATE hisaab_kitaab.shared_bills SET cancelled_reason=$3 WHERE org_id=$1 AND id=$2', [
        org,
        id,
        body.reason,
      ]);
      return {
        depositCheck: { property: bill.propertyId, from: bill.month },
        event: 'shared_bill.cancelled',
        details: { id, ...body },
        response: { id },
      };
    },
    { replay: true },
  );
  mutation(
    router,
    pool,
    'post',
    '/supplier-payments/:id/reverse',
    'payments',
    z.object({ reason: note.min(3) }),
    async (db, org, body, id) => {
      const row = required(
        await db.query(
          `UPDATE hisaab_kitaab.supplier_payments SET void_reason=$3
      WHERE org_id=$1 AND id=$2 AND void_reason IS NULL RETURNING bill_id AS "billId", lease_id AS "leaseId",paid_on::text AS "paidOn"`,
          [org, id, body.reason],
        ),
      );
      return {
        depositCheck: { lease: row.leaseId, from: row.paidOn },
        event: 'supplier.payment_reversed',
        details: { ...row, id, ...body },
        response: { id },
      };
    },
    { replay: true },
  );
}
