import { registerPublicRequests, registerRequestManagement } from './signup-requests.js';
import metadata from '../package.json' with { type: 'json' };
import { registerInvoices } from './invoice-routes.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { createPool } from './db.js';
import { limit, registerAuth } from './auth.js';
import { HttpError } from './errors.js';
import { renderInvoice } from './invoice.js';

import { registerPlatform } from './platform.js';
import { registerWorkspace } from './workspace.js';
import { registerWorkspaceExport } from './workspace-export.js';
import { registerDashboard } from './dashboard.js';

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
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    exposedHeaders:['Content-Disposition'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'],
    maxAge: 600,
  }), express.json({ limit: '48kb' }));

  router.get('/health', async (_req, res) => {
    await pool.query('SELECT 1 FROM hisaab_kitaab.schema_migrations LIMIT 1');
    res.json({ ok: true, version: metadata.version });
  });
  registerPublicRequests(router, pool, clientAddress);
  registerAuth(router, pool, clientAddress);
  registerRequestManagement(router, pool);
  registerPlatform(router, pool);
  registerWorkspace(router, pool);
  registerDashboard(router, pool);
  registerWorkspaceExport(router, pool);

  registerInvoices(router,pool,{limit,renderInvoice});

  router.use((_req, _res, next) => next(new HttpError(404, 'Endpoint not found.')));
  router.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ZodError) return res.status(422).json({ error: error.issues[0]?.message || 'Check the form values.' });
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON request.' });
    if (error.code === '23505' && ['hk_users_login_unique', 'users_org_id_login_key'].includes(error.constraint)) {
      return res.status(409).json({ error: 'That username is already in use. Choose another username.' });
    }
    if (error.code === '23505' && error.constraint === 'hk_shared_series_period') {
      return res.status(409).json({ error: 'A bill using this split already exists in that month. Open it to make a correction.' });
    }
    if (error.code === '23505') return res.status(409).json({ error: 'A record with those details already exists.' });
    if (['23503', '23514'].includes(error.code)) return res.status(422).json({ error: 'The record conflicts with existing ledger data.' });
    if (['55P03', '57014', '40001'].includes(error.code)) return res.status(503).json({ error: 'Ledger is busy. Please retry.' });
    log.error('HK request error', { type: error.name, code: error.code });
    return res.status(500).json({ error: 'The request could not be completed.' });
  });

  return { router, close: () => pool.end() };
}
