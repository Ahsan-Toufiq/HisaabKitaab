import {registerOwnerLedger} from './owner-ledger.js';
import {startingUnitRent,saveUnitRent} from './unit-rent.js';
import {verifyDepositHistory} from './deposit-integrity.js';
import { registerTenantAssets } from "./tenant-assets.js";
import {registerCollections} from './collections.js';
import { registerSharedBills } from './shared-bills.js';
import { z } from 'zod';
import { digest, invite, requireAccess } from './auth.js';
import {checkStay, checkOccupancy, leaseDetails, registerLeaseRecords } from './lease-records.js';
import { billingToday,isScheduled } from './billing.js';
import { transaction } from './db.js';
import { HttpError, required } from './errors.js';
import { billingMonth, cents, date, month, name, note, paging, permissions, propertyFields, username, uuid } from './validation.js';

function mutation(router, pool, method, path, access, schema, run, { replay = false } = {}) {
  router[method](path, async (req, res) => {
    requireAccess(req.user, access);
    const body = schema.parse(req.body);
    const id = req.params.id ? uuid.parse(req.params.id) : undefined;
    const org = req.user.org_id;
    const key = replay ? uuid.parse(req.get('idempotency-key')) : null;
    const fingerprint = key ? digest(JSON.stringify([method, path, id, body])) : null;
    const result = await transaction(pool, async db => {
      required(await db.query('SELECT id FROM hisaab_kitaab.organizations WHERE id=$1 AND active FOR UPDATE', [org]));
      const current = required(await db.query('SELECT role,permissions FROM hisaab_kitaab.users WHERE id=$1 AND active', [req.user.id]));
      requireAccess(current, access);
      if (key) {
        const previous = await db.query(`SELECT fingerprint,response FROM hisaab_kitaab.write_requests
          WHERE actor_id=$1 AND key=$2`, [req.user.id, key]);
        if (previous.rowCount) {
          if (previous.rows[0].fingerprint !== fingerprint) throw new HttpError(409, 'This submission key is already in use.');
          return previous.rows[0].response;
        }
      }
      const { event, details, response,depositCheck } = await run(db, org, body, id,current);
      if(depositCheck)await verifyDepositHistory(db,org,depositCheck);
      await db.query(`INSERT INTO hisaab_kitaab.audit_events(org_id,actor_id,action,details)
        VALUES ($1,$2,$3,$4)`, [org, req.user.id, event, details]);
      if (key) await db.query(`INSERT INTO hisaab_kitaab.write_requests(actor_id,key,fingerprint,response)
        VALUES ($1,$2,$3,$4)`, [req.user.id, key, fingerprint, response]);
      return response;
    });
    if (result) res.status(method === 'post' ? 201 : 200).json(result);
    else res.status(204).end();
  });
}

const leaseFields = leaseDetails.extend({ unitId: uuid, propertyId: uuid });
const chargeFields = z.object({
  propertyId: uuid, title: name, credit:z.boolean().default(false), kind: z.enum(['fixed', 'variable']), amount: cents.optional(),
  interval: z.number().int().min(1).max(60), start: month, end: month.optional(),
  split: z.enum(['equal', 'percentage']),
  targets: z.array(z.object({ unitId: uuid, leaseId: uuid.optional(), weight: z.number().int().min(1).max(10000) })).min(1).max(200),
}).superRefine((body, ctx) => {
  if ((body.kind === 'fixed') !== (body.amount !== undefined)) ctx.addIssue({ code: 'custom', message: 'A fixed rule needs an amount.' });
  const distinct = new Set(body.targets.map(row => row.unitId));
  if (distinct.size !== body.targets.length) ctx.addIssue({ code: 'custom', message: 'Each unit can appear once.' });
  if (body.split === 'percentage' && body.targets.reduce((sum, row) => sum + row.weight, 0) !== 10000) {
    ctx.addIssue({ code: 'custom', message: 'Custom percentages must add up to 100%.' });
  }
});

function checkEnd(start, end) {
  if (end && end < start) throw new HttpError(422, 'The end month must be on or after the start month.');
}

function created(event, row, details = {}) {
  return { event, details: { id: row.id, ...details }, response: row };
}

async function leasePeriod(db, org, lease, period, allowAfterEnd = false) {
  const row = required(await db.query(`SELECT start_month::text,end_month::text FROM hisaab_kitaab.leases
    WHERE org_id=$1 AND id=$2`, [org, lease]));
  if (period < row.start_month || (!allowAfterEnd && row.end_month && period > row.end_month)) {
    throw new HttpError(422, 'Choose a month within the lease.');
  }
  return row;
}

export function registerWorkspace(router, pool) {
  registerOwnerLedger(router,pool,mutation);
  registerCollections(router,pool);
  registerTenantAssets(router,pool,mutation);
  registerSharedBills(router, pool, mutation);
  registerLeaseRecords(router, pool, mutation);
  router.get('/leases', async (req, res) => {
    requireAccess(req.user, 'read');
    const { page, q } = paging.parse(req.query);
    const property = uuid.optional().parse(req.query.property);
    const result = await pool.query(`SELECT l.id,l.resident,l.unit_id,l.start_month::text,l.end_month::text,u.label,p.name AS property
      FROM hisaab_kitaab.leases l
      JOIN hisaab_kitaab.units u ON (u.org_id,u.property_id,u.id)=(l.org_id,l.property_id,l.unit_id)
      JOIN hisaab_kitaab.properties p ON (p.org_id,p.id)=(l.org_id,l.property_id)
      WHERE l.org_id=$1 AND ($4::uuid IS NULL OR l.property_id=$4) AND strpos(lower(p.name),lower($5))>0 AND strpos(lower(u.label),lower($6))>0 AND strpos(lower(l.resident),lower($7))>0 AND ($2='' OR strpos(lower(l.resident||' '||u.label||' '||p.name),lower($2))>0)
      ORDER BY l.resident,l.id LIMIT 26 OFFSET $3`, [req.user.org_id, q, (page - 1) * 25, property ?? null,...['place','flat','tenant'].map(k=>paging.shape.q.parse(req.query[k]))]);
    res.json({ rows: result.rows.slice(0, 25), more: result.rowCount > 25 });
  });

  router.get('/units/:id/rent',async(req,res)=>{
    requireAccess(req.user,'read');
    const id=uuid.parse(req.params.id);
    required(await pool.query('SELECT id FROM hisaab_kitaab.units WHERE org_id=$1 AND id=$2',[req.user.org_id,id]));
    res.json((await pool.query(`SELECT to_char(effective_month,'YYYY-MM') AS month,amount FROM hisaab_kitaab.unit_rent_terms WHERE org_id=$1 AND unit_id=$2 ORDER BY effective_month DESC`,[req.user.org_id,id])).rows);
  });
  mutation(router,pool,'put','/units/:id/rent','admin',z.object({month,amount:cents}),async(db,org,body,id)=>{
    const property=await saveUnitRent(db,org,id,billingMonth(body.month),body.amount);
    return {event:'unit.rent_scheduled',details:{unit:id,...body},depositCheck:{property,from:body.month}};
  });
  router.get('/properties', async (req, res) => {
    requireAccess(req.user, 'read');
    const { page, q } = paging.parse(req.query);
    const result = await pool.query(`SELECT id,name,address,due_day AS "dueDay",payable_from AS "payableFrom",payment_instructions AS "paymentInstructions"
      FROM hisaab_kitaab.properties
      WHERE org_id=$1 AND ($2='' OR strpos(lower(name),lower($2))>0)
      ORDER BY name,id LIMIT 26 OFFSET $3`, [req.user.org_id, q, (page - 1) * 25]);
    res.json({ rows: result.rows.slice(0, 25), more: result.rowCount > 25 });
  });
  router.get('/properties/:id/units', async (req, res) => {
    requireAccess(req.user, 'read');
    const id = uuid.parse(req.params.id);
    const { page, q } = paging.parse(req.query);
    const result = await pool.query(`SELECT id,label,floor FROM hisaab_kitaab.units WHERE org_id=$1 AND property_id=$2
      AND ($3='' OR strpos(lower(label),lower($3))>0) ORDER BY label,id LIMIT 201 OFFSET $4`,
    [req.user.org_id, id, q, (page - 1) * 200]);
    res.json({ rows: result.rows.slice(0, 200), more: result.rowCount > 200 });
  });

  mutation(router, pool, 'post', '/properties', 'admin', propertyFields, async (db, org, body) =>
    created('property.created', required(await db.query(`INSERT INTO hisaab_kitaab.properties(org_id,name,address,due_day,payment_instructions,payable_from)
      VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [org, body.name, body.address, body.dueDay ?? null, body.paymentInstructions ?? '', body.payableFrom ?? '']))));

  mutation(router, pool, 'post', '/properties/:id/units', 'admin', z.object({ label: name, floor:z.string().trim().max(80).optional() }), async (db, org, body, property) => {
    required(await db.query('SELECT id FROM hisaab_kitaab.properties WHERE org_id=$1 AND id=$2', [org, property]));
    return created('unit.created', required(await db.query(`INSERT INTO hisaab_kitaab.units(org_id,property_id,label,floor)
      VALUES ($1,$2,$3,$4) RETURNING id`, [org, property, body.label,body.floor??''])), { property });
  });

  mutation(router, pool, 'post', '/leases', 'admin', leaseFields, async (db, org, body) => {
    checkEnd(body.start, body.end);
    const start = billingMonth(body.start);
    const end = body.end ? billingMonth(body.end) : null;
    required(await db.query('SELECT id FROM hisaab_kitaab.units WHERE org_id=$1 AND property_id=$2 AND id=$3',
      [org, body.propertyId, body.unitId]));
    await checkStay(db,org,body.unitId,body.moveIn,body.moveOut);
    await checkOccupancy(db, org, body.unitId, start, end);
    const row = required(await db.query(`INSERT INTO hisaab_kitaab.leases(org_id,property_id,unit_id,resident,start_month,end_month,cnic,phone,move_in,move_out,deposit_agreed)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, [org, body.propertyId, body.unitId, body.resident, start, end,
      body.cnic || null, body.phone || null,body.moveIn,body.moveOut,body.depositAgreed??0]));
    const initialRent=await startingUnitRent(db,org,body.unitId,start,body.amount);
    await db.query(`UPDATE hisaab_kitaab.handovers h SET incoming_id=$3 FROM hisaab_kitaab.leases prior
      WHERE h.org_id=$1 AND h.unit_id=$2 AND h.recipient='incoming' AND h.incoming_id IS NULL AND prior.id=h.departing_id AND prior.start_month<$4`,[org,body.unitId,row.id,start]);
    return created('lease.created', row, { unitId: body.unitId, start, end, initialRent });
  });

  mutation(router, pool, 'post', '/leases/:id/rent', 'admin', z.object({ month, amount: cents }), async (db, org, body, id) => {
    const period = billingMonth(body.month);
    await leasePeriod(db, org, id, period);
    const lease=required(await db.query('SELECT unit_id FROM hisaab_kitaab.leases WHERE org_id=$1 AND id=$2',[org,id]));
    const property=await saveUnitRent(db,org,lease.unit_id,period,body.amount);
    return { depositCheck:{property,from:body.month},event: 'rent.scheduled', details: { id, ...body } };
  });

  mutation(router, pool, 'patch', '/leases/:id', 'admin', z.object({ end: month, moveOut:date.optional(),utilities:z.enum(['outgoing','property','incoming']).optional() }), async (db, org, body, id) => {
    const end = billingMonth(body.end);
    await leasePeriod(db, org, id, end);
    const stay = required(await db.query('SELECT unit_id,move_in::text,move_out::text FROM hisaab_kitaab.leases WHERE org_id=$1 AND id=$2',[org,id]));
    await checkStay(db,org,stay.unit_id,stay.move_in,body.moveOut ?? stay.move_out,id);
    const future = await db.query(`SELECT 1 FROM hisaab_kitaab.expenses WHERE org_id=$1 AND lease_id=$2 AND month>$3
      UNION ALL SELECT 1 FROM hisaab_kitaab.allocated_shares WHERE org_id=$1 AND lease_id=$2 AND month>$3
      UNION ALL SELECT 1 FROM hisaab_kitaab.rent_terms WHERE org_id=$1 AND lease_id=$2 AND effective_month>$3 LIMIT 1`, [org, id, end]);
    if (future.rowCount) throw new HttpError(409, 'Rent changes or expenses exist after the requested end month.');
    await db.query('UPDATE hisaab_kitaab.leases SET end_month=$3,move_out=coalesce($4,move_out) WHERE org_id=$1 AND id=$2', [org, id, end,body.moveOut]);
    if(body.utilities && body.moveOut){
      const moved=required(await db.query('SELECT property_id,unit_id,start_month::text FROM hisaab_kitaab.leases WHERE org_id=$1 AND id=$2',[org,id]));
      const period=body.moveOut.slice(0,7)+'-01';
      const incoming=await db.query('SELECT id FROM hisaab_kitaab.leases WHERE org_id=$1 AND unit_id=$2 AND start_month>$3 ORDER BY start_month LIMIT 1',[org,moved.unit_id,moved.start_month]);
      await db.query('INSERT INTO hisaab_kitaab.handovers(org_id,property_id,unit_id,departing_id,month,recipient,incoming_id) VALUES($1,$2,$3,$4,$5,$6,$7)',[org,moved.property_id,moved.unit_id,id,period,body.utilities,incoming.rows[0]?.id??null]);
    }
    return { depositCheck:{lease:id,from:body.end},event: 'lease.ended', details: { id, end, moveOut:body.moveOut,utilities:body.utilities } };
  });

  router.get('/charges', async (req, res) => {
    requireAccess(req.user, 'read');
    const period = month.parse(req.query.month);
    const { page } = paging.parse(req.query);
    const mode = z.enum(['variable', 'rules']).default('rules').parse(req.query.mode);
    const result = await pool.query(`SELECT r.id,r.title,r.credit,r.kind,r.amount,r.interval_months,r.start_month::text,r.end_month::text,
      p.name AS property,e.amount AS entered,e.reading,
      (SELECT count(*)::int FROM hisaab_kitaab.rule_targets t WHERE
        (t.org_id,t.property_id,t.rule_id)=(r.org_id,r.property_id,r.id)) AS target_count
      FROM hisaab_kitaab.charge_rules r JOIN hisaab_kitaab.properties p ON (p.org_id,p.id)=(r.org_id,r.property_id)
      LEFT JOIN hisaab_kitaab.variable_entries e ON (e.org_id,e.property_id,e.rule_id,e.month)=(r.org_id,r.property_id,r.id,$2::date)
      WHERE r.org_id=$1 AND ($5::uuid IS NULL OR r.property_id=$5)
      AND EXISTS(SELECT 1 FROM hisaab_kitaab.rule_targets t WHERE t.org_id=r.org_id AND t.rule_id=r.id AND ($6::uuid IS NULL OR t.unit_id=$6)
      AND ($7='' OR EXISTS(SELECT 1 FROM hisaab_kitaab.leases l WHERE l.org_id=t.org_id AND l.unit_id=t.unit_id AND (t.lease_id IS NULL OR t.lease_id=l.id) AND l.start_month<=$2 AND (l.end_month IS NULL OR l.end_month>=$2) AND strpos(lower(l.resident),lower($7))>0)))
      AND ($3='rules' OR (
        r.kind='variable' AND r.start_month<=$2 AND (r.end_month IS NULL OR r.end_month>=$2)
        AND mod((extract(year FROM $2::date)-extract(year FROM r.start_month))*12
          +extract(month FROM $2::date)-extract(month FROM r.start_month), r.interval_months)=0))
      ORDER BY p.name,r.title,r.id LIMIT 26 OFFSET $4`, [req.user.org_id, billingMonth(period), mode, (page - 1) * 25,uuid.optional().parse(req.query.property),uuid.optional().parse(req.query.unit),paging.shape.q.parse(req.query.tenant)]);
    res.json({ rows: result.rows.slice(0, 25), more: result.rowCount > 25 });
  });

  mutation(router, pool, 'post', '/charges', 'admin', chargeFields, async (db, org, body) => {
    checkEnd(body.start, body.end);
    const ids = body.targets.map(target => target.unitId);
    const units = await db.query('SELECT id FROM hisaab_kitaab.units WHERE org_id=$1 AND property_id=$2 AND id=ANY($3::uuid[])',
      [org, body.propertyId, ids]);
    if (units.rowCount !== ids.length) throw new HttpError(422, 'All selected units must belong to this property.');
    const leaseTargets = body.targets.filter(target => target.leaseId);
    if (leaseTargets.length) {
      const leases = await db.query(`SELECT id,unit_id,start_month::text,end_month::text FROM hisaab_kitaab.leases
        WHERE org_id=$1 AND property_id=$2 AND id=ANY($3::uuid[])`, [org, body.propertyId, leaseTargets.map(target => target.leaseId)]);
      const selected = new Map(leases.rows.map(lease => [lease.id, lease]));
      for (const target of leaseTargets) {
        const lease = selected.get(target.leaseId);
        if (!lease || lease.unit_id !== target.unitId) throw new HttpError(422, 'Each selected tenant must occupy the selected unit.');
        if (lease.start_month.slice(0, 7) > body.start || (lease.end_month && lease.end_month.slice(0, 7) < body.start)) {
          throw new HttpError(422, 'Selected tenants must have an active lease in the first billed month.');
        }
      }
    }
    const row = required(await db.query(`INSERT INTO hisaab_kitaab.charge_rules
      (org_id,property_id,title,kind,amount,interval_months,start_month,end_month,credit) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [org, body.propertyId, body.title, body.kind, body.amount ?? null, body.interval, billingMonth(body.start),
      body.end ? billingMonth(body.end) : null,body.credit]));
    const weights = body.targets.map(target => body.split === 'equal' ? 1 : target.weight);
    await db.query(`INSERT INTO hisaab_kitaab.rule_targets(org_id,property_id,rule_id,unit_id,weight,lease_id)
      SELECT $1,$2,$3,unit_id,weight,lease_id FROM unnest($4::uuid[],$5::integer[],$6::uuid[]) AS target(unit_id,weight,lease_id)`,
    [org, body.propertyId, row.id, ids, weights, body.targets.map(target => target.leaseId ?? null)]);
    return {...created('charge.created', row, body),depositCheck:{rule:row.id,from:body.start}};
  });

  mutation(router, pool, 'patch', '/charges/:id', 'admin', z.object({ end: month }), async (db, org, body, id) => {
    const row = required(await db.query('SELECT start_month::text,end_month::text FROM hisaab_kitaab.charge_rules WHERE org_id=$1 AND id=$2', [org, id]));
    const end = billingMonth(body.end);
    checkEnd(row.start_month, end);
    if (row.end_month && end > row.end_month) throw new HttpError(422, 'Create a new rule to restart this charge.');
    const later = await db.query('SELECT 1 FROM hisaab_kitaab.variable_entries WHERE org_id=$1 AND rule_id=$2 AND month>$3 LIMIT 1', [org, id, end]);
    if (later.rowCount) throw new HttpError(409, 'Entered expenses exist after the requested end month.');
    await db.query('UPDATE hisaab_kitaab.charge_rules SET end_month=$3 WHERE org_id=$1 AND id=$2', [org, id, end]);
    return { depositCheck:{rule:id,from:end},event: 'charge.ended', details: { id, end } };
  });

  mutation(router, pool, 'put', '/charges/:id/entry', 'billing', z.object({ month, amount: cents, reading: note.default('') }),
    async (db, org, body, id) => {
      const rule = required(await db.query(`SELECT property_id,interval_months,start_month::text,end_month::text
        FROM hisaab_kitaab.charge_rules WHERE org_id=$1 AND id=$2 AND kind='variable'`, [org, id]));
      if (!isScheduled(rule, body.month)) throw new HttpError(422, 'That charge is scheduled for a different month.');
      const key = [org, rule.property_id, id, billingMonth(body.month)];
      const previous = await db.query(`SELECT amount,reading FROM hisaab_kitaab.variable_entries
        WHERE org_id=$1 AND property_id=$2 AND rule_id=$3 AND month=$4`, key);
      await db.query(`INSERT INTO hisaab_kitaab.variable_entries(org_id,property_id,rule_id,month,amount,reading)
        VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (org_id,property_id,rule_id,month)
        DO UPDATE SET amount=excluded.amount,reading=excluded.reading`, [...key, body.amount, body.reading]);
      return { depositCheck:{rule:id,from:body.month},event: 'expense.entry_saved', details: { ruleId: id, previous: previous.rows[0] ?? null, ...body } };
    });

  mutation(router, pool, 'post', '/leases/:id/expenses', 'billing',
    z.object({ month, items: z.array(z.object({ title: name, credit:z.boolean().default(false), amount: cents.min(1) })).min(1).max(30) }),
    async (db, org, body, lease) => {
      const period = billingMonth(body.month);
      await leasePeriod(db, org, lease, period);
      const rows = await db.query(`INSERT INTO hisaab_kitaab.expenses(org_id,lease_id,month,title,amount,credit)
        SELECT $1,$2,$3,title,amount,credit FROM unnest($4::text[],$5::bigint[],$6::boolean[]) AS item(title,amount,credit) RETURNING id`,
      [org, lease, period, body.items.map(item => item.title), body.items.map(item => item.amount),body.items.map(item=>item.credit)]);
      const ids = rows.rows.map(row => row.id);
      return { depositCheck:{lease,from:body.month},event: 'expenses.added', details: { lease, ...body, ids }, response: { ids } };
    }, { replay: true });

  mutation(router, pool, 'put', '/leases/:id/note', 'billing',
    z.object({ month, body: note, color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Choose a valid text colour.') }),
    async (db, org, body, id) => {
      const period = billingMonth(body.month);
      await leasePeriod(db, org, id, period, true);
      await db.query(`INSERT INTO hisaab_kitaab.invoice_notes(org_id,lease_id,month,body,color)
        VALUES ($1,$2,$3,$4,$5) ON CONFLICT (org_id,lease_id,month)
        DO UPDATE SET body=excluded.body,color=excluded.color`, [org,id,period,body.body,body.color]);
      return { event: 'invoice.note_updated', details: { lease: id, month: body.month } };
    });

  const movementFields = {
    payment: z.object({ month, amount: cents.min(1), receivedOn: date, method:z.enum(['','Cash','Bank','Cheque','Other']).default(''), note: note.default('') }),
    adjustment: z.object({ month, amount: z.number().int().min(-9999999999).max(9999999999).refine(value => value !== 0), note: note.min(3) }),
  };
  for (const [kind, schema] of Object.entries(movementFields)) {
    mutation(router, pool, 'post', '/leases/:id/' + kind, kind === 'payment' ? 'payments' : 'admin', schema,
      async (db, org, body, lease) => {
        const postedMonth = kind === 'payment' ? body.receivedOn.slice(0, 7) : body.month;
        const period = billingMonth(postedMonth);
        await leasePeriod(db, org, lease, period, true);
        const row = required(await db.query(`INSERT INTO hisaab_kitaab.movements
          (org_id,lease_id,month,kind,amount,note,received_on,method) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [org, lease, period, kind, body.amount, body.note, body.receivedOn ?? null,body.method??'']));
        return {...created('ledger.' + kind, row, { lease, ...body, month:postedMonth }),depositCheck:{lease,from:postedMonth}};
      }, { replay: true });
  }

  router.get('/users', async (req, res) => {
    requireAccess(req.user, 'admin');
    const { q, page } = paging.parse(req.query);
    const result = await pool.query(`SELECT id,name,login,role,permissions,active FROM hisaab_kitaab.users
      WHERE org_id=$1 AND deleted_at IS NULL AND ($2='' OR strpos(lower(name||' '||login),lower($2))>0)
      ORDER BY name,id LIMIT 26 OFFSET $3`, [req.user.org_id, q, (page - 1) * 25]);
    res.json({ rows: result.rows.slice(0, 25), more: result.rowCount > 25 });
  });

  mutation(router, pool, 'post', '/users', 'admin', z.discriminatedUnion('role', [
    z.object({ role: z.literal('manager'), login: username, name, permissions }),
    z.object({ role: z.literal('resident'), login: username, name, leaseId: uuid }),
  ]), async (db, org, body) => {
    if (body.role === 'resident') {
      required(await db.query('SELECT id FROM hisaab_kitaab.leases WHERE org_id=$1 AND id=$2', [org, body.leaseId]));
    }
    const row = required(await db.query(`INSERT INTO hisaab_kitaab.users(org_id,name,login,role,lease_id,permissions)
      VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [org, body.name, body.login, body.role, body.leaseId ?? null, body.permissions ?? []]));
    return { event: 'user.invited', details: { id: row.id, role: body.role }, response: { id: row.id, code: await invite(db, row.id) } };
  });

  mutation(router, pool, 'patch', '/users/:id', 'admin', z.object({ active: z.boolean(), permissions }),
    async (db, org, body, id) => {
      const row = required(await db.query(`UPDATE hisaab_kitaab.users SET active=$3,
        permissions=CASE WHEN role='manager' THEN $4 ELSE '{}'::text[] END
        WHERE org_id=$1 AND id=$2 AND role IN ('manager','resident') AND deleted_at IS NULL RETURNING id`,
      [org, id, body.active, body.permissions]));
      if (!body.active) await db.query('DELETE FROM hisaab_kitaab.sessions WHERE user_id=$1', [id]);
      return { event: 'user.updated', details: { id: row.id, ...body } };
    });

  mutation(router, pool, 'delete', '/users/:id', 'admin', z.object({}).optional(), async (db, org, _body, id) => {
    const target = required(await db.query(
      'SELECT role,deleted_at FROM hisaab_kitaab.users WHERE org_id=$1 AND id=$2 FOR UPDATE', [org,id]));
    if (!['manager','resident'].includes(target.role)) throw new HttpError(403, 'Administrator accounts are protected.');
    if (target.deleted_at) throw new HttpError(404, 'Account already removed.');
    // Consume credentials in the same order as activation. Keep the actor ID and lease for historical joins.
    await db.query('DELETE FROM hisaab_kitaab.invitations WHERE user_id=$1', [id]);
    await db.query(`UPDATE hisaab_kitaab.users SET active=false,deleted_at=now(),password_hash=NULL,permissions='{}'
      WHERE org_id=$1 AND id=$2 AND role IN ('manager','resident')`, [org,id]);
    await db.query('DELETE FROM hisaab_kitaab.sessions WHERE user_id=$1', [id]);
    return {event:'user.deleted',details:{id,role:target.role}};
  });

  mutation(router, pool, 'post', '/users/:id/invite', 'admin', z.object({}), async (db, org, _body, id) => {
    required(await db.query(`SELECT id FROM hisaab_kitaab.users WHERE org_id=$1 AND id=$2
      AND role IN ('manager','resident') AND active FOR UPDATE`, [org, id]));
    return { event: 'user.reinvited', details: { id }, response: { code: await invite(db, id) } };
  });

  router.get('/properties/:id/renewals',async(req,res)=>{
    requireAccess(req.user,'admin');
    const {page}=paging.parse(req.query);
    const rows=await pool.query(`SELECT l.id,l.resident,u.label,f.valid_until::text AS expires,f.valid_until<$3 AS expired
      FROM hisaab_kitaab.leases l JOIN hisaab_kitaab.units u ON u.org_id=l.org_id AND u.id=l.unit_id
      JOIN hisaab_kitaab.identity_files f ON f.org_id=l.org_id AND f.lease_id=l.id AND f.slot='agreement'
      WHERE l.org_id=$1 AND l.property_id=$2 AND coalesce(l.move_in,l.start_month)<=$3
        AND coalesce(l.move_out,(l.end_month+interval '1 month - 1 day')::date,'infinity'::date)>=$3
        AND f.valid_until-coalesce(f.remind_days,30)<=$3 ORDER BY f.valid_until,l.id LIMIT 26 OFFSET $4`,
      [req.user.org_id,uuid.parse(req.params.id),billingToday(),(page-1)*25]);
    res.json({rows:rows.rows.slice(0,25),more:rows.rowCount>25});
  });
  router.get('/properties/:id/occupancies', async (req,res) => {
    requireAccess(req.user,'read');
    const {page,q}=paging.parse(req.query);
    const unit = uuid.optional().parse(req.query.unit);
    const scope = z.enum(['all','former']).default('all').parse(req.query.scope);
    const endOfStay = "coalesce(l.move_out,(l.end_month+interval '1 month - 1 day')::date)";
    const result=await pool.query(`SELECT l.id,l.resident,u.label AS unit,l.start_month::text,l.end_month::text,CASE WHEN $5 THEN l.phone END AS phone,CASE WHEN $5 THEN l.cnic END AS cnic,(SELECT json_agg(json_build_object('month',effective_month::text,'amount',amount) ORDER BY effective_month) FROM hisaab_kitaab.lease_rent_schedule t WHERE t.org_id=l.org_id AND t.lease_id=l.id) AS terms,
        coalesce(l.move_in::text,to_char(l.start_month,'YYYY-MM')) AS arrival,
        coalesce(l.move_out::text,to_char(l.end_month,'YYYY-MM')) AS departure
      FROM hisaab_kitaab.leases l JOIN hisaab_kitaab.units u ON u.org_id=l.org_id AND u.id=l.unit_id
      WHERE l.org_id=$1 AND l.property_id=$2 AND ($6::uuid IS NULL OR l.unit_id=$6)
        AND ($7='all' OR ${endOfStay}<$8::date)
        AND strpos(lower(l.resident||' '||u.label),lower($3))>0
      ORDER BY CASE WHEN $7='former' THEN ${endOfStay} END DESC,coalesce(l.move_in,l.start_month) DESC,u.label,l.id LIMIT 26 OFFSET $4`,
      [req.user.org_id,uuid.parse(req.params.id),q,(page-1)*25,req.user.role==='admin',unit,scope,billingToday()]);
    res.json({rows:result.rows.slice(0,25), more:result.rowCount>25});
  });

  router.get('/audit/years', async (req, res) => {
    requireAccess(req.user, 'admin');
    const {rows}=await pool.query(`SELECT DISTINCT extract(year FROM created_at AT TIME ZONE 'Asia/Karachi')::int AS year
      FROM hisaab_kitaab.audit_events WHERE org_id=$1 ORDER BY year DESC`,[req.user.org_id]);
    res.json(rows.map(row=>row.year));
  });

  router.get('/audit', async (req, res) => {
    requireAccess(req.user, 'admin');
    const documents = z.enum(['all','documents']).default('all').parse(req.query.show);
    const { page,q } = paging.parse(req.query);
    const result = await pool.query(`SELECT a.id,a.action,a.details,a.created_at,u.name AS actor FROM hisaab_kitaab.audit_events a
      JOIN hisaab_kitaab.users u ON u.id=a.actor_id LEFT JOIN hisaab_kitaab.leases l ON l.org_id=a.org_id AND l.id::text=coalesce(a.details->>'lease',a.details->>'leaseId',CASE WHEN a.action LIKE 'lease.%' THEN a.details->>'id' END)
      WHERE strpos(lower(concat_ws(' ',l.resident,a.details->>'resident')),lower($5))>0
      AND strpos(replace(a.action,'.',' '),lower($6))>0
      AND ($7::int IS NULL OR extract(month FROM a.created_at AT TIME ZONE 'Asia/Karachi')=$7)
      AND ($8::int IS NULL OR extract(year FROM a.created_at AT TIME ZONE 'Asia/Karachi')=$8)
      AND a.org_id=$1 AND ($3='all' OR a.action='invoice.issued')
      AND strpos(lower(concat_ws(' ',replace(a.action,'.',' '),l.resident,u.name,a.details->>'resident',a.details->>'unit',a.details->>'month',a.details->>'title',a.details->>'property',a.details->>'filename')),lower($4))>0
      ORDER BY a.id DESC LIMIT 26 OFFSET $2`,
    [req.user.org_id, (page - 1) * 25,documents,q,paging.shape.q.parse(req.query.tenant),paging.shape.q.parse(req.query.action),z.coerce.number().int().min(1).max(12).optional().parse(req.query.month),z.coerce.number().int().min(2000).max(2099).optional().parse(req.query.year)]);
    res.json({ rows: result.rows.slice(0, 25), more: result.rowCount > 25 });
  });
}
