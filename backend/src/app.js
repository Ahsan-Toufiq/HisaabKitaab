import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { createPool, transaction } from './db.js';
import { registerAuth, requireAccess } from './auth.js';
import { HttpError } from './errors.js';
import { streamInvoice } from './invoice.js';
import { loadLedger } from './ledger-repository.js';
import { registerPlatform } from './platform.js';
import { registerWorkspace } from './workspace.js';
import { month, uuid } from './validation.js';

export function createHkApi({
  databaseUrl, origins, poolSize = 4, log = console,
  clientAddress = req => req.ip,
}) {
  if (!origins?.length || origins.some(origin => {
    const url = new URL(origin);
    return origin !== url.origin || (url.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(url.hostname));
  })) throw new Error('Configure exact frontend origins. Use HTTPS outside local development.');
  if (!Number.isInteger(poolSize) || poolSize < 1 || poolSize > 20) throw new Error('Invalid HK pool size.');
  const pool = createPool(databaseUrl, poolSize);
  pool.on('error', error => log.error('HK database pool error', { code: error.code }));
  const router = express.Router();
  router.use(helmet(), (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const origin = req.get('origin');
    if (origin && !origins.includes(origin)) return next(new HttpError(403, 'This origin is not allowed.'));
    next();
  });
  router.use(cors({
    origin: origins,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'],
    maxAge: 600,
  }), express.json({ limit: '48kb' }));

  router.get('/health', async (_req, res) => {
    await pool.query('SELECT 1 FROM hisaab_kitaab.schema_migrations LIMIT 1');
    res.json({ ok: true });
  });
  registerAuth(router, pool, clientAddress);
  registerPlatform(router, pool);
  registerWorkspace(router, pool);

  async function bill(req, pdf = false) {
    requireAccess(req.user, req.user.role === 'resident' ? 'resident' : pdf ? 'invoices' : 'read');
    const period = month.parse(req.query.month);
    if (req.user.role === 'resident') {
      const present = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit' }).format(new Date());
      if (period > present) throw new HttpError(404, 'That monthly statement is not available yet.');
    }
    const id = uuid.parse(req.params.id);
    return transaction(pool, async db => {
      const result = await loadLedger(db, req.user, id, period);
      // Exclude older invoice line items from the wire while retaining monthly totals.
      return { ...result, history: result.history.map(({ items, activity, missing, ...row }) => row) };
    }, 'read');
  }
  router.get('/leases/:id/ledger', async (req, res) => res.json(await bill(req)));
  router.get('/leases/:id/invoice', async (req, res) => {
    const result = await bill(req, true);
    if (result.current.status === 'draft') {
      throw new HttpError(409, 'Complete the outstanding variable charges in this or an earlier period before exporting.');
    }
    streamInvoice(res, result);
  });

  router.use((_req, _res, next) => next(new HttpError(404, 'Endpoint not found.')));
  router.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ZodError) return res.status(422).json({ error: error.issues[0]?.message || 'Check the form values.' });
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON request.' });
    if (error.code === '23505') return res.status(409).json({ error: 'A record with those details already exists.' });
    if (['23503', '23514'].includes(error.code)) return res.status(422).json({ error: 'The record conflicts with existing ledger data.' });
    if (['55P03', '57014', '40001'].includes(error.code)) return res.status(503).json({ error: 'Ledger is busy. Please retry.' });
    log.error('HK request error', { type: error.name, code: error.code });
    return res.status(500).json({ error: 'The request could not be completed.' });
  });

  return { router, close: () => pool.end() };
}
