import { registerPublicRequests, registerRequestManagement } from './signup-requests.js';
import metadata from '../package.json' with { type: 'json' };
import {statementDetails,filenameFor} from './statement-details.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { billingToday } from './billing.js';
import { createPool, transaction } from './db.js';
import { limit, registerAuth, requireAccess } from './auth.js';
import { HttpError, required } from './errors.js';
import { renderInvoice } from './invoice.js';
import { loadLedger } from './ledger-repository.js';
import { registerPlatform } from './platform.js';
import { registerWorkspace } from './workspace.js';
import { registerWorkspaceExport } from './workspace-export.js';
import { registerDashboard } from './dashboard.js';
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

  async function bill(req, pdf = false) {
    requireAccess(req.user, req.user.role === 'resident' ? 'resident' : pdf ? 'invoices' : 'read');
    const period = month.parse(req.query.month);
    const today = billingToday();
    if (req.user.role === 'resident' && period > today.slice(0, 7)) {
      throw new HttpError(404, 'That monthly statement is not available yet.');
    }
    const id = uuid.parse(req.params.id);
    if (pdf) await limit(pool, 'issue-pdf:' + req.user.id, 120);
    return transaction(pool, async db => {
      const result = await loadLedger(db, req.user, id, period, { today, includeMonths: !pdf });
      if (pdf) {
        const filename=filenameFor(result.lease,period);
        const details=await statementDetails(db,req.user.org_id,result.lease,period+'-01');
        const bytes = await renderInvoice({...result,details});
        const issued = required(await db.query(`INSERT INTO hisaab_kitaab.issued_invoices(org_id,lease_id,month,pdf,filename)
          VALUES ($1,$2,$3,$4,$5) RETURNING id`, [req.user.org_id,id,period + '-01',bytes,filename]));
        await db.query(`INSERT INTO hisaab_kitaab.audit_events(org_id,actor_id,action,details)
          VALUES ($1,$2,'invoice.issued',$3)`, [req.user.org_id,req.user.id,
          { filename,documentId: issued.id, lease: id, month: period, resident: result.lease.resident, unit: result.lease.label, provisional: result.current.status === 'draft' }]);
        return { filename,pdf: bytes, month: period };
      }
      const {deposit, ...current}=result.current;
      return { ...result,current, pendingMonths:result.history.filter(row=>row.missing.length).map(row=>({month:row.month,entries:row.missing,awaiting:row.awaiting})), history: result.history.map(({ items, activity, missing, deposit,awaiting, ...row }) => row) };
    }, pdf ? 'snapshot' : 'read');
  }

  function sendPdf(res, document) {
    res.attachment(document.filename || document.month+'-statement.pdf').send(document.pdf);
  }
  router.get('/leases/:id/ledger', async (req, res) => res.json(await bill(req)));
  const issue = async (req, res) => sendPdf(res, await bill(req, true));
  router.head('/leases/:id/invoice', (_req, res) => res.sendStatus(405));
  router.post('/leases/:id/invoice', issue);
  router.get('/leases/:id/invoice', issue); // Previously deployed clients use GET.
  router.get('/documents/:id', async (req, res) => {
    requireAccess(req.user, 'admin');
    const doc = required(await pool.query(`SELECT i.pdf,i.filename,to_char(i.month,'YYYY-MM') AS month,l.resident,u.label,p.name AS property
      FROM hisaab_kitaab.issued_invoices i JOIN hisaab_kitaab.leases l ON l.org_id=i.org_id AND l.id=i.lease_id
      JOIN hisaab_kitaab.units u ON u.org_id=l.org_id AND u.id=l.unit_id JOIN hisaab_kitaab.properties p ON p.org_id=l.org_id AND p.id=l.property_id
      WHERE i.org_id=$1 AND i.id=$2`, [req.user.org_id,uuid.parse(req.params.id)]));
    sendPdf(res, {...doc,filename:doc.filename ?? filenameFor(doc,doc.month)});
  });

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
