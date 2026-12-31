import {statementDetails,filenameFor} from './statement-details.js';
import { billingToday } from './billing.js';
import { transaction } from './transaction.js';
import { requireAccess } from './access.js';
import { HttpError, required } from './errors.js';
import { loadLedger } from './ledger-repository.js';
import { month, uuid } from './validation.js';

export function registerInvoices(router,pool,{limit,renderInvoice}) {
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

}
