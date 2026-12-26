import { z } from 'zod';
import { requireAccess, digest } from './auth.js';
import { transaction } from './db.js';
import { billingToday } from './billing.js';
import { HttpError, required } from './errors.js';
import { billInput, splitBill } from './shared-allocation.js';
import { billingMonth, cents, date, month, note, paging, uuid } from './validation.js';

const billSelect = `SELECT b.id,b.title,b.property_id AS "propertyId",p.name AS property,b.cancelled_reason AS "cancelledReason",
  to_char(b.month,'YYYY-MM') AS month,b.total::float8 AS total,b.version,
  (SELECT coalesce(sum(s.amount),0)::float8 FROM hisaab_kitaab.supplier_payments s
    WHERE s.org_id=b.org_id AND s.bill_id=b.id AND s.void_reason IS NULL) AS paid
  FROM hisaab_kitaab.shared_bills b JOIN hisaab_kitaab.properties p ON p.org_id=b.org_id AND p.id=b.property_id`;

async function billRow(db, org, id) {
  return required(await db.query(billSelect + ' WHERE b.org_id=$1 AND b.id=$2', [org, id]));
}

async function preview(db, org, body) {
  const amounts = splitBill(body);
  const ids = new Set(
    body.parts
      .flatMap((part) => (part.method === 'meter' ? part.meters.flatMap((m) => m.targets) : part.targets))
      .map((t) => t.unit),
  );
  ids.delete('property');
  required(
    await db.query('SELECT id FROM hisaab_kitaab.properties WHERE org_id=$1 AND id=$2', [org, body.propertyId]),
  );
  const units = await db.query(
    `SELECT u.id,u.label,l.id AS lease,l.resident FROM hisaab_kitaab.units u
    LEFT JOIN hisaab_kitaab.leases l ON (l.org_id,l.unit_id)=(u.org_id,u.id)
      AND l.start_month<=$4 AND (l.end_month IS NULL OR l.end_month>=$4)
    WHERE u.org_id=$1 AND u.property_id=$2 AND u.id=ANY($3::uuid[])`,
    [org, body.propertyId, [...ids], billingMonth(body.month)],
  );
  if (units.rowCount !== ids.size) throw new HttpError(422, 'Choose units belonging to this property.');
  const occupants = new Map(units.rows.map((u) => [u.id, u]));
  const shares = amounts.map((s) => {
    const unit = occupants.get(s.unit);
    return {
      ...s,
      lease: unit?.lease ?? null,
      recipient: unit ? unit.label + ' · ' + (unit.resident ?? 'Vacant · property covers') : 'Property share',
    };
  });
  return { shares, confirmation: digest(JSON.stringify([body, shares])) };
}

export function registerSharedBills(router, pool, mutation) {
  router.get('/shared-bills', async (req, res) => {
    requireAccess(req.user, 'read');
    const { page, q } = paging.parse(req.query);
    const period = req.query.month ? billingMonth(month.parse(req.query.month)) : null;
    const property = uuid.optional().parse(req.query.property);
    const result = await pool.query(
      billSelect +
        ` WHERE b.org_id=$1 AND ($2::date IS NULL OR b.month=$2)
      AND ($3::uuid IS NULL OR b.property_id=$3) AND ($4='' OR strpos(lower(b.title||' '||p.name),lower($4))>0)
      ORDER BY b.month DESC,p.name,b.title,b.id LIMIT 26 OFFSET $5`,
      [req.user.org_id, period, property ?? null, q, (page - 1) * 25],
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
      WHERE b.org_id=$1 AND b.month<$2 AND b.cancelled_reason IS NULL
      AND NOT EXISTS (SELECT 1 FROM hisaab_kitaab.shared_bills current WHERE current.org_id=b.org_id
        AND current.property_id=b.property_id AND current.series_id=b.series_id AND current.month=$2 AND current.cancelled_reason IS NULL)
      ORDER BY b.series_id,b.month DESC) previous
      WHERE ($3='' OR strpos(lower(title||' '||property),lower($3))>0)
      ORDER BY month DESC,property,title,id LIMIT 26 OFFSET $4`,
      [req.user.org_id, period, q, (page - 1) * 25],
    );
    res.json({ rows: result.rows.slice(0, 25), more: result.rowCount > 25 });
  });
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
            await db.query('SELECT recipe FROM hisaab_kitaab.shared_bills WHERE org_id=$1 AND id=$2', [org, id]),
          );
          const shares = await db.query(
            `SELECT s.component,s.amount::float8 AS amount,
        coalesce(u.label||' · '||coalesce(l.resident,'Vacant · property covers'),'Property share') AS recipient
        FROM hisaab_kitaab.current_bill_shares s LEFT JOIN hisaab_kitaab.units u ON u.id=s.unit_id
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
    res.json(await transaction(pool, (db) => preview(db, req.user.org_id, billInput.parse(req.body)), 'read'));
  });

  const postFields = billInput.extend({ confirmation: z.string().length(64) });
  async function postBill(db, org, input, id) {
    const body = billInput.parse(input);
    const { shares, confirmation } = await preview(db, org, body);
    if (confirmation !== input.confirmation)
      throw new HttpError(409, 'The split or occupancy changed. Review the updated shares.');
    const period = billingMonth(body.month);
    let row;
    if (id) {
      const prior = await billRow(db, org, id);
      if (prior.cancelledReason) throw new HttpError(409, 'This expense was cancelled.');
      if (prior.version !== input.version)
        throw new HttpError(409, 'This bill has changed. Reopen it before editing.');
      if (prior.propertyId !== body.propertyId || prior.month !== body.month)
        throw new HttpError(422, 'The property and billing month are fixed once posted.');
      if (body.total < prior.paid)
        throw new HttpError(422, 'Reverse the excess supplier payment before lowering the bill total.');
      row = required(
        await db.query(
          `UPDATE hisaab_kitaab.shared_bills SET title=$3,total=$4,recipe=$5,version=version+1
        WHERE org_id=$1 AND id=$2 RETURNING id,version`,
          [org, id, body.title, body.total, JSON.stringify(body.parts)],
        ),
      );
    } else {
      let series = null;
      if (input.reuseFrom) {
        const previous = required(
          await db.query(
            `SELECT series_id,month::text FROM hisaab_kitaab.shared_bills
          WHERE org_id=$1 AND property_id=$2 AND id=$3`,
            [org, body.propertyId, input.reuseFrom],
          ),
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
    await db.query(
      `INSERT INTO hisaab_kitaab.bill_shares(org_id,property_id,bill_id,version,component,unit_id,lease_id,amount)
      SELECT $1,$2,$3,$4,* FROM unnest($5::text[],$6::uuid[],$7::uuid[],$8::bigint[])`,
      [
        org,
        body.propertyId,
        row.id,
        row.version,
        shares.map((s) => s.component),
        shares.map((s) => (s.unit === 'property' ? null : s.unit)),
        shares.map((s) => s.lease),
        shares.map((s) => s.amount),
      ],
    );
    return {
      event: id ? 'shared_bill.revised' : 'shared_bill.posted',
      details: { ...body, ...row },
      response: row,
    };
  }
  mutation(
    router,
    pool,
    'post',
    '/shared-bills',
    'billing',
    postFields.extend({ reuseFrom: uuid.optional() }),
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

  mutation(
    router,
    pool,
    'post',
    '/shared-bills/:id/payments',
    'payments',
    z.object({
      payer: z.enum(['landlord', 'manager', 'tenant']),
      leaseId: uuid.optional(),
      amount: cents.min(1),
      paidOn: date,
      note: note.default(''),
    }),
    async (db, org, body, id) => {
      const bill = await billRow(db, org, id);
      if (bill.cancelledReason) throw new HttpError(409, 'This expense was cancelled.');
      if (body.paidOn > billingToday()) throw new HttpError(422, 'Enter a payment date on or before today.');
      if (body.amount > bill.total - bill.paid)
        throw new HttpError(422, 'Payment exceeds the amount still owed to the supplier.');
      let unit = null;
      if (body.payer === 'tenant') {
        if (!body.leaseId) throw new HttpError(422, 'Select the tenant who paid.');
        const lease = required(
          await db.query(
            `SELECT unit_id,start_month::text FROM hisaab_kitaab.leases
        WHERE org_id=$1 AND property_id=$2 AND id=$3`,
            [org, bill.propertyId, body.leaseId],
          ),
        );
        if (body.paidOn < lease.start_month) throw new HttpError(422, 'Payment precedes the start of this lease.');
        unit = lease.unit_id;
      } else if (body.leaseId) throw new HttpError(422, 'Only a tenant payment can credit a lease.');
      const row = required(
        await db.query(
          `INSERT INTO hisaab_kitaab.supplier_payments(org_id,property_id,bill_id,payer,unit_id,lease_id,amount,paid_on,note)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
          [org, bill.propertyId, id, body.payer, unit, body.leaseId ?? null, body.amount, body.paidOn, body.note],
        ),
      );
      return { event: 'supplier.payment_recorded', details: { billId: id, ...row, ...body }, response: row };
    },
    { replay: true },
  );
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
      return { event: 'shared_bill.cancelled', details: { id, ...body }, response: { id } };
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
      WHERE org_id=$1 AND id=$2 AND void_reason IS NULL RETURNING bill_id AS "billId"`,
          [org, id, body.reason],
        ),
      );
      return { event: 'supplier.payment_reversed', details: { ...row, id, ...body }, response: { id } };
    },
    { replay: true },
  );
}
