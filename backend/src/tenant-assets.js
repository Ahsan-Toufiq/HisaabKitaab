import { identityCopy } from './identity-copy.js';
import express from 'express';
import { z } from 'zod';
import { requireAccess, limit } from './auth.js';
import { transaction } from './db.js';
import { required, HttpError } from './errors.js';
import { cents, date, note, uuid } from './validation.js';
import { loadLedger } from './ledger-repository.js';
import { billingToday } from './billing.js';

export function registerTenantAssets(router, pool, mutation) {
  router.get('/leases/:id/deposit', async (req, res) => {
    const resident = req.user.role === 'resident';
    requireAccess(req.user, resident ? 'resident' : 'admin');
    if (resident && req.params.id !== req.user.lease_id) throw new HttpError(404, 'Lease not found.');
    const params = [req.user.org_id, uuid.parse(req.params.id)];
    const register = await transaction(
      pool,
      async (db) => {
        const lease = required(
          await db.query(
            'SELECT start_month::text,deposit_agreed AS agreed,opening_deposit_held FROM hisaab_kitaab.leases WHERE org_id=$1 AND id=$2',
            params,
          ),
        );
        const events = await db.query(
          'SELECT kind,amount,occurred_on::text,note FROM hisaab_kitaab.deposit_events WHERE org_id=$1 AND lease_id=$2 ORDER BY occurred_on,created_at',
          params,
        );
        const increases = events.rows.filter((e) => ['increased', 'waived'].includes(e.kind));
        const first = lease.start_month.slice(0, 7);
        const period = billingToday().slice(0, 7);
        const ledger =
          first <= period
            ? await loadLedger(db, req.user, params[1], period, { asOf: billingToday() })
            : null;
        const allocated = (ledger?.history ?? []).flatMap((m) =>
          m.deposit.transactions.filter((e) => e.kind === 'funded'),
        );
        const agreed =
          Number(lease.agreed) +
          increases
            .filter((e) => e.occurred_on <= billingToday())
            .reduce((s, e) => s + Number(e.amount) * (e.kind === 'waived' ? -1 : 1), 0);
        return {
          agreed,
          held: ledger?.current.deposit.held ?? 0,
          unfunded: ledger?.current.deposit.unfunded ?? 0,
          initial: lease.agreed,
          increases,
          events: [
            ...(Number(lease.opening_deposit_held)>0?[{kind:'opening',amount:Number(lease.opening_deposit_held),occurred_on:lease.start_month,note:'Held before the first imported bill'}]:[]),
            ...events.rows.filter((e) => !['increased', 'waived'].includes(e.kind)),
            ...allocated,
          ].sort((a, b) => a.occurred_on.localeCompare(b.occurred_on)),
        };
      },
      'read',
    );
    res.json(register);
  });
  mutation(
    router,
    pool,
    'post',
    '/leases/:id/deposit',
    'admin',
    z.object({
      kind: z.enum(['received', 'returned', 'increased', 'deducted', 'applied', 'waived']),
      amount: cents.min(1),
      on: date,
      note: note.default(''),
    }),
    async (db, org, b, id) => {
      required(
        await db.query('SELECT id FROM hisaab_kitaab.leases WHERE org_id=$1 AND id=$2 FOR UPDATE', [org, id]),
      );
      if (b.kind === 'deducted' && !b.note.trim())
        throw new HttpError(422, 'Give a reason for this deduction.');
      if (b.kind !== 'increased' && b.on > billingToday())
        throw new HttpError(422, 'Choose a date on or before today.');
      const lease = required(
        await db.query('SELECT start_month::text FROM hisaab_kitaab.leases WHERE org_id=$1 AND id=$2', [
          org,
          id,
        ]),
      );
      if (b.on < lease.start_month)
        throw new HttpError(422, 'Choose a date within or after the first billed month.');
      if (b.kind === 'received') {
        const before = await loadLedger(db, { org_id: org }, id, b.on.slice(0, 7), { asOf: b.on });
        if (b.amount > before.current.deposit.unfunded)
          throw new HttpError(422, 'Receipt exceeds the unpaid deposit.');
      }
      const row = required(
        await db.query(
          'INSERT INTO hisaab_kitaab.deposit_events(org_id,lease_id,kind,amount,occurred_on,note) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
          [org, id, b.kind, b.amount, b.on, b.note],
        ),
      );
      const last = required(
        await db.query(
          'SELECT greatest($3::date,max(occurred_on))::text AS day FROM hisaab_kitaab.deposit_events WHERE org_id=$1 AND lease_id=$2',
          [org, id, b.on],
        ),
      ).day;
      const after = await loadLedger(db, { org_id: org }, id, last.slice(0, 7));
      if (after.current.deposit.invalid)
        throw new HttpError(422, 'This amount exceeds the available deposit on the transaction date.');
      return { event: 'deposit.' + b.kind, response: row, details: { lease: id, ...b } };
    },
    { replay: true },
  );
  const path = '/leases/:id/cnic';
  const admin = (req, _res, next) => {
    requireAccess(req.user, 'admin');
    next();
  };
  const agreementPath = '/leases/:id/agreements';
  router.get([path, agreementPath], admin, async (req, res) => {
    const rows = await pool.query(
      "SELECT slot,media_type,uploaded_at,valid_from::text,valid_until::text,remind_days,null::uuid AS version FROM hisaab_kitaab.identity_files WHERE org_id=$1 AND lease_id=$2 AND (slot='agreement')=$3 UNION ALL SELECT slot,media_type,uploaded_at,valid_from::text,valid_until::text,null,id FROM hisaab_kitaab.document_versions WHERE org_id=$1 AND lease_id=$2 AND (slot='agreement')=$3 ORDER BY slot",
      [req.user.org_id, uuid.parse(req.params.id), req.path.endsWith('/agreements')],
    );
    res.json(
      rows.rows.sort(
        (a, b) =>
          a.slot.localeCompare(b.slot) ||
          Number(!!a.version) - Number(!!b.version) ||
          Number(b.uploaded_at) - Number(a.uploaded_at),
      ),
    );
  });
  const action = async (req, res) => {
    const lease = uuid.parse(req.params.id),
      slot = req.path.includes('/agreements/')
        ? z.literal('agreement').parse(req.params.slot)
        : z.enum(['front', 'back', 'document']).parse(req.params.slot);
    const mode = z.enum(['update', 'replace']).default('update').parse(req.query.mode);
    const version = uuid.optional().parse(req.query.version);
    if (version && req.method !== 'GET') throw new HttpError(422, 'Select the current copy to change it.');
    const fields = z
      .object({
        from: date.optional(),
        until: date.optional(),
        days: z.coerce.number().int().min(0).max(730).optional(),
      })
      .parse(req.query);
    if (fields.from && fields.until && fields.from > fields.until)
      throw new HttpError(422, 'Agreement end must follow its start.');
    const keys = [req.user.org_id, lease, slot];
    const copy =
      req.method === 'PUT'
        ? await identityCopy(req.body, req.get('content-type'), slot === 'agreement' ? 20 : 4)
        : null;
    const contents = await transaction(pool, async (db) => {
      required(
        await db.query(
          "SELECT o.id FROM hisaab_kitaab.organizations o JOIN hisaab_kitaab.users u ON u.org_id=o.id WHERE o.id=$1 AND o.active AND u.id=$2 AND u.active AND u.role='admin' FOR SHARE OF o,u",
          [keys[0], req.user.id],
        ),
      );
      required(
        await db.query(
          'SELECT id FROM hisaab_kitaab.leases WHERE org_id=$1 AND id=$2 FOR UPDATE',
          keys.slice(0, 2),
        ),
      );
      const condition = ' WHERE org_id=$1 AND lease_id=$2 AND slot=$3';
      let file;
      if (req.method === 'PUT') {
        if (mode === 'update')
          await db.query(
            `INSERT INTO hisaab_kitaab.document_versions(org_id,lease_id,slot,media_type,content,uploaded_at,valid_from,valid_until)
          SELECT org_id,lease_id,slot,media_type,content,uploaded_at,valid_from,valid_until FROM hisaab_kitaab.identity_files` +
              condition,
            keys,
          );
        await db.query(
          `INSERT INTO hisaab_kitaab.identity_files(org_id,lease_id,slot,media_type,content,uploaded_at,valid_from,valid_until,remind_days) VALUES($1,$2,$3,$4,$5,now(),$6,$7,$8)
          ON CONFLICT(org_id,lease_id,slot) DO UPDATE SET content=excluded.content,media_type=excluded.media_type,uploaded_at=excluded.uploaded_at,valid_from=excluded.valid_from,valid_until=excluded.valid_until,remind_days=excluded.remind_days`,
          [...keys, copy.type, copy.content, fields.from, fields.until, fields.days],
        );
      } else if (req.method === 'DELETE')
        required(
          await db.query('DELETE FROM hisaab_kitaab.identity_files' + condition + ' RETURNING id', keys),
        );
      else
        file = required(
          await db.query(
            'SELECT media_type,content FROM hisaab_kitaab.' +
              (version ? 'document_versions' : 'identity_files') +
              condition +
              (version ? ' AND id=$4' : ''),
            version ? [...keys, version] : keys,
          ),
        );
      await db.query(
        'INSERT INTO hisaab_kitaab.audit_events(org_id,actor_id,action,details) VALUES($1,$2,$3,$4)',
        [
          keys[0],
          req.user.id,
          (slot === 'agreement' ? 'agreement.' : 'identity.') +
            { PUT: 'saved', DELETE: 'removed', GET: 'downloaded' }[req.method],
          { lease, slot, mode, version },
        ],
      );
      return file;
    });
    if (contents)
      res
        .attachment(
          (slot === 'agreement' ? 'Lease-' : 'CNIC-') +
            slot +
            '.' +
            { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }[contents.media_type],
        )
        .type(contents.media_type)
        .send(contents.content);
    else res.status(204).end();
  };
  let processing = 0;
  const reserve = (req, res, next) => {
    if (processing >= 2)
      throw new HttpError(429, 'Two identity copies are being processed. Try again shortly.');
    processing++;
    let released = false;
    const release = () => {
      if (!released) {
        released = true;
        processing--;
      }
    };
    res.once('finish', release);
    res.once('close', release);
    next();
  };
  router.put(
    [path + '/:slot', agreementPath + '/:slot'],
    admin,
    reserve,
    async (req, _res, next) => {
      await limit(pool, 'cnic-upload:' + req.user.id, 30);
      next();
    },
    express.raw({ type: ['application/pdf', 'image/png', 'image/jpeg'], limit: '5mb' }),
    action,
  );
  router.delete([path + '/:slot', agreementPath + '/:slot'], admin, action);
  router.get([path + '/:slot', agreementPath + '/:slot'], admin, action);
}
