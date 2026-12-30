import {startingUnitRent} from './unit-rent.js';
import { z } from 'zod';
import { requireAccess } from './auth.js';
import { HttpError, required } from './errors.js';
import { billingMonth, cents, date, month, name, paging, propertyFields, uuid } from './validation.js';

const cnic = z.string().trim().regex(/^(?:\d{13}|\d{5}-\d{7}-\d|)$/, 'Enter a 13-digit CNIC.')
  .transform(value => value ? value.replaceAll('-', '').replace(/^(\d{5})(\d{7})(\d)$/, '$1-$2-$3') : null);
const phone = z.string().trim().max(24).refine(value => !value ||
  (/^\+?[\d ()-]+$/.test(value) && /^\d{7,15}$/.test(value.replace(/\D/g, ''))), 'Enter a phone number with 7–15 digits.');
export const leaseDetails = z.object({ resident: name, start: month, end: month.optional(), amount: cents.optional(),
  moveIn:date.nullable().optional(),moveOut:date.nullable().optional(),depositAgreed:cents.optional(), cnic: cnic.optional(), phone: phone.optional() });

export async function checkOccupancy(db, org, unit, start, end, except = null) {
  if (end && end < start) throw new HttpError(422, 'The last billed month must follow or match the first.');
  const overlap = await db.query(`SELECT 1 FROM hisaab_kitaab.leases WHERE org_id=$1 AND unit_id=$2
    AND id IS DISTINCT FROM $5::uuid AND (end_month IS NULL OR end_month >= $3)
    AND ($4::date IS NULL OR start_month <= $4) LIMIT 1`, [org, unit, start, end, except]);
  if (overlap.rowCount) throw new HttpError(409, 'This unit already has a lease during that period.');
}

export async function checkStay(db,org,unit,start,end,except=null){
  if (!start) return;
  if(end && end<start)throw new HttpError(422,'Move-out must be on or after move-in.');
  const overlaps=await db.query(`SELECT 1 FROM hisaab_kitaab.leases WHERE org_id=$1 AND unit_id=$2 AND id IS DISTINCT FROM $5::uuid
    AND move_in IS NOT NULL AND (coalesce(move_out,(end_month+interval '1 month - 1 day')::date,'infinity'::date)>=$3)
    AND ($4::date IS NULL OR move_in<=$4) LIMIT 1`,[org,unit,start,end,except]);
  if(overlaps.rowCount)throw new HttpError(409,'These stay dates overlap another tenant in this unit.');
}
export function registerLeaseRecords(router, pool, mutation) {
  mutation(router, pool, 'patch', '/properties/:id', 'admin', propertyFields, async (db, org, body, id) => {
    const { name, address, dueDay, paymentInstructions, payableFrom } = body;
    required(await db.query(`UPDATE hisaab_kitaab.properties SET name=$3,address=$4,
      due_day=CASE WHEN $5 THEN $6 ELSE due_day END,
      payment_instructions=coalesce($7,payment_instructions), payable_from=coalesce($8,payable_from)
      WHERE org_id=$1 AND id=$2 RETURNING id`,
    [org, id, name, address, dueDay !== undefined, dueDay ?? null, paymentInstructions ?? null, payableFrom ?? null]));
    return { event: 'property.updated', details: { id, name, address, dueDay, payableFrom, paymentInstructionsUpdated: paymentInstructions !== undefined } };
  });
  mutation(router, pool, 'patch', '/units/:id', 'admin', z.object({ label: name, floor:z.string().trim().max(80).optional() }), async (db, org, body, id) => {
    required(await db.query('UPDATE hisaab_kitaab.units SET label=$3,floor=coalesce($4,floor) WHERE org_id=$1 AND id=$2 RETURNING id', [org,id,body.label,body.floor]));
    return { event: 'unit.updated', details: { id, label: body.label } };
  });
  router.get('/units/:id/bill-lease', async (req,res) => {
    requireAccess(req.user,'invoices');
    const {rows}=await pool.query(`SELECT id,resident FROM hisaab_kitaab.leases WHERE org_id=$1 AND unit_id=$2
      AND start_month<=$3 AND (end_month IS NULL OR end_month>=$3) ORDER BY start_month DESC LIMIT 1`,
      [req.user.org_id,uuid.parse(req.params.id),billingMonth(month.parse(req.query.month))]);
    res.json(rows[0] ?? null);
  });
  router.get('/units/:id/leases', async (req, res) => {
    requireAccess(req.user, 'read');
    const { page } = paging.parse(req.query);
    const id = uuid.parse(req.params.id);
    const org = req.user.org_id;
    required(await pool.query('SELECT id FROM hisaab_kitaab.units WHERE org_id=$1 AND id=$2', [org, id]));
    const result = await pool.query(`SELECT l.id,l.resident,l.move_in::text,l.move_out::text,l.deposit_agreed,l.start_month::text,l.end_month::text,
      CASE WHEN $3 THEN l.phone END AS phone, CASE WHEN $3 THEN l.cnic END AS cnic,
      (SELECT json_agg(json_build_object('month', t.effective_month::text, 'amount', t.amount) ORDER BY t.effective_month)
        FROM hisaab_kitaab.lease_rent_schedule t WHERE t.org_id=l.org_id AND t.lease_id=l.id) AS terms
      FROM hisaab_kitaab.leases l WHERE l.org_id=$1 AND l.unit_id=$2
      ORDER BY l.start_month DESC,l.id LIMIT 26 OFFSET $4`, [org, id, req.user.role === 'admin', (page-1)*25]);
    res.json({ rows: result.rows.slice(0, 25), more: result.rowCount > 25 });
  });

  mutation(router, pool, 'put', '/leases/:id/details', 'admin', leaseDetails, async (db, org, body, id) => {
    const lease = required(await db.query('SELECT unit_id,start_month::text,end_month::text,move_in::text,move_out::text FROM hisaab_kitaab.leases WHERE org_id=$1 AND id=$2', [org,id]));
    const start = billingMonth(body.start);
    if(body.depositAgreed!==undefined){
      const current=required(await db.query('SELECT deposit_agreed FROM hisaab_kitaab.leases WHERE org_id=$1 AND id=$2',[org,id]));
      if(Number(current.deposit_agreed)!==body.depositAgreed) throw new HttpError(422,'Use Increase deposit or Reduce unpaid deposit to date this change.');
    }
    const end = body.end ? billingMonth(body.end) : null;
    const handover=await db.query('SELECT 1 FROM hisaab_kitaab.handovers WHERE org_id=$1 AND departing_id=$2',[org,id]);
    if(handover.rowCount && (end!==lease.end_month || body.moveOut!==undefined && body.moveOut!==lease.move_out))throw new HttpError(409,'This departure already has a utility handover. Keep its recorded departure dates.');
    await checkStay(db,org,lease.unit_id,body.moveIn===undefined?lease.move_in:body.moveIn,body.moveOut===undefined?lease.move_out:body.moveOut,id);
    await checkOccupancy(db, org, lease.unit_id, start, end, id);
    const conflict = await db.query(`SELECT 1 FROM hisaab_kitaab.expenses WHERE org_id=$1 AND lease_id=$2 AND (month<$3 OR month>$4)
      UNION ALL SELECT 1 FROM hisaab_kitaab.allocated_shares WHERE org_id=$1 AND lease_id=$2 AND (month<$3 OR month>$4)
      UNION ALL SELECT 1 FROM hisaab_kitaab.supplier_payments WHERE org_id=$1 AND lease_id=$2 AND void_reason IS NULL AND paid_on<$3
      UNION ALL SELECT 1 FROM hisaab_kitaab.movements WHERE org_id=$1 AND lease_id=$2 AND month<$3
      UNION ALL SELECT 1 FROM hisaab_kitaab.rent_terms WHERE org_id=$1 AND lease_id=$2 AND effective_month<>$5 AND (effective_month<=$3 OR effective_month>$4)
      UNION ALL SELECT 1 FROM hisaab_kitaab.deposit_events WHERE org_id=$1 AND lease_id=$2 AND occurred_on<$3 AND $3<>$5
      UNION ALL SELECT 1 FROM hisaab_kitaab.invoice_notes WHERE org_id=$1 AND lease_id=$2 AND body<>'' AND month<$3
      UNION ALL SELECT 1 FROM hisaab_kitaab.rule_targets t JOIN hisaab_kitaab.charge_rules r ON r.id=t.rule_id AND r.org_id=t.org_id
        WHERE t.org_id=$1 AND t.lease_id=$2 AND (r.start_month<$3 OR r.start_month>$4)
      LIMIT 1`, [org,id,start,end,lease.start_month]);
    if (conflict.rowCount) throw new HttpError(409, 'These dates conflict with a recorded charge, payment, note or rent change.');
    await db.query(`UPDATE hisaab_kitaab.leases SET resident=$3,start_month=$4,end_month=$5,cnic=$6,phone=$7,move_in=CASE WHEN $11 THEN $8 ELSE move_in END,move_out=CASE WHEN $12 THEN $9 ELSE move_out END,deposit_agreed=coalesce($10,deposit_agreed)
      WHERE org_id=$1 AND id=$2`, [org,id,body.resident,start,end,body.cnic || null,body.phone || null,body.moveIn,body.moveOut,body.depositAgreed,body.moveIn!==undefined,body.moveOut!==undefined]);
    await startingUnitRent(db,org,lease.unit_id,start,body.amount);
    return { depositCheck:{lease:id},event: 'lease.updated', details: { id, start: body.start, end: body.end, initialRent: body.amount } };
  });
}
