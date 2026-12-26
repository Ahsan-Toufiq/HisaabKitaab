import { identityCopy } from './identity-copy.js';
import express from 'express';
import { z } from 'zod';
import { requireAccess, limit } from './auth.js';
import { transaction } from './db.js';
import { required, HttpError } from './errors.js';
import { cents, date, note, uuid } from './validation.js';
import { billingToday } from './billing.js';

export function registerTenantAssets(router, pool, mutation) {
  router.get('/leases/:id/deposit', async (req, res) => {
    requireAccess(req.user, 'admin');
    const params = [req.user.org_id, uuid.parse(req.params.id)];
    const lease = required(
      await pool.query(
        'SELECT deposit_agreed AS agreed FROM hisaab_kitaab.leases WHERE org_id=$1 AND id=$2',
        params,
      ),
    );
    const events = await pool.query(
      'SELECT kind,amount,occurred_on::text,note FROM hisaab_kitaab.deposit_events WHERE org_id=$1 AND lease_id=$2 ORDER BY occurred_on,created_at',
      params,
    );
    res.json({ ...lease, events: events.rows });
  });
  mutation(
    router,
    pool,
    'post',
    '/leases/:id/deposit',
    'admin',
    z.object({
      kind: z.enum(['received', 'returned']),
      amount: cents.min(1),
      on: date,
      note: note.default(''),
    }),
    async (db, org, b, id) => {
      required(await db.query('SELECT id FROM hisaab_kitaab.leases WHERE org_id=$1 AND id=$2', [org, id]));
      if (b.on > billingToday()) throw new HttpError(422, 'Choose a date on or before today.');
      const row = required(
        await db.query(
          'INSERT INTO hisaab_kitaab.deposit_events(org_id,lease_id,kind,amount,occurred_on,note) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
          [org, id, b.kind, b.amount, b.on, b.note],
        ),
      );
      const deficit = await db.query(
        `SELECT 1 FROM (SELECT sum(CASE WHEN kind='received' THEN amount ELSE -amount END)
        OVER (ORDER BY occurred_on,created_at,id) AS held FROM hisaab_kitaab.deposit_events WHERE org_id=$1 AND lease_id=$2) history WHERE held<0 LIMIT 1`,
        [org, id],
      );
      if (deficit.rowCount) throw new HttpError(422, 'The return exceeds the deposit held on that date.');
      return { event: 'deposit.' + b.kind, response: row, details: { lease: id, ...b } };
    },
    { replay: true },
  );
  const path = '/leases/:id/cnic';
  const admin = (req, _res, next) => {
    requireAccess(req.user, 'admin');
    next();
  };
  router.get(path, admin, async (req, res) => {
    const rows = await pool.query(
      'SELECT slot,media_type FROM hisaab_kitaab.identity_files WHERE org_id=$1 AND lease_id=$2 ORDER BY slot',
      [req.user.org_id, uuid.parse(req.params.id)],
    );
    res.json(rows.rows);
  });
  const action = async (req, res) => {
    const lease = uuid.parse(req.params.id),
      slot = z.enum(['front', 'back', 'document']).parse(req.params.slot);
    const keys = [req.user.org_id, lease, slot];
    const copy = req.method === 'PUT' ? await identityCopy(req.body, req.get('content-type')) : null;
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
        await db.query(
          `INSERT INTO hisaab_kitaab.identity_files(org_id,lease_id,slot,media_type,content) VALUES($1,$2,$3,$4,$5)
          ON CONFLICT(org_id,lease_id,slot) DO UPDATE SET content=excluded.content,media_type=excluded.media_type`,
          [...keys, copy.type, copy.content],
        );
      } else if (req.method === 'DELETE')
        required(
          await db.query('DELETE FROM hisaab_kitaab.identity_files' + condition + ' RETURNING id', keys),
        );
      else
        file = required(
          await db.query('SELECT media_type,content FROM hisaab_kitaab.identity_files' + condition, keys),
        );
      await db.query(
        'INSERT INTO hisaab_kitaab.audit_events(org_id,actor_id,action,details) VALUES($1,$2,$3,$4)',
        [
          keys[0],
          req.user.id,
          'identity.' + { PUT: 'saved', DELETE: 'removed', GET: 'downloaded' }[req.method],
          { lease, slot },
        ],
      );
      return file;
    });
    if (contents)
      res
        .attachment(
          'CNIC-' +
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
    path + '/:slot',
    admin,
    reserve,
    async (req, _res, next) => {
      await limit(pool, 'cnic-upload:' + req.user.id, 30);
      next();
    },
    express.raw({ type: ['application/pdf', 'image/png', 'image/jpeg'], limit: '5mb' }),
    action,
  );
  router.delete(path + '/:slot', admin, action);
  router.get(path + '/:slot', admin, action);
}
