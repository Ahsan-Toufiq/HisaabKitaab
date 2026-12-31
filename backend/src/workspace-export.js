import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import ZipStream from 'zip-stream';
import { requireAccess, limit } from './auth.js';
import { transaction } from './db.js';
import { HttpError } from './errors.js';

// Only these business records and columns can leave a workspace through an export.
const catalog = {
  workspace: {
    organizations:'id,name,slug,active,created_at',
    users:'id,org_id,lease_id,name,login,role,permissions,active,deleted_at',
  },
  tenancy: {
    properties:'id,org_id,name,address,due_day,payable_from,payment_instructions',
    units:'id,org_id,property_id,label,floor',
    leases:'id,org_id,property_id,unit_id,resident,start_month,end_month,cnic,phone,move_in,move_out,deposit_agreed,opening_balance,opening_deposit_held',
    rent_terms:'org_id,lease_id,effective_month,amount',
    unit_rent_terms:'org_id,property_id,unit_id,effective_month,amount',
    handovers:'org_id,property_id,unit_id,departing_id,month,recipient,incoming_id',
  },
  billing: {
    charge_rules:'id,org_id,property_id,title,kind,amount,interval_months,start_month,end_month,credit',
    rule_targets:'org_id,property_id,rule_id,unit_id,weight,lease_id',
    variable_entries:'org_id,property_id,rule_id,month,amount,reading',
    expenses:'id,org_id,lease_id,month,title,amount,credit',
    movements:'id,org_id,lease_id,month,kind,amount,note,received_on,created_at,method',
    invoice_notes:'org_id,lease_id,month,body,color',
  },
  utilities: {
    utility_share_labels:'org_id,property_id,series_id,component,statement_label',
    utility_schedules:'org_id,property_id,series_id,start_month,end_month,title,template,occupied_only,provider,payer,payer_lease,reimbursement_label',
    utility_revisions:'org_id,property_id,series_id,effective_month,title,template,occupied_only,provider,payer,payer_lease,reimbursement_label',
    shared_bills:'id,org_id,property_id,month,title,total,version,recipe,cancelled_reason,series_id,occupied_only,applied_recipe,service_start,provider',
    bill_shares:'id,org_id,property_id,bill_id,version,component,unit_id,lease_id,amount,handover_month',
    supplier_payments:'id,org_id,property_id,bill_id,payer,lease_id,unit_id,paid_on,amount,note,created_at,void_reason',
  },
  deposits:{deposit_events:'id,org_id,lease_id,occurred_on,kind,amount,note,created_at'},
  documents:{
    identity_files:'id,org_id,lease_id,slot,media_type,uploaded_at,valid_from,valid_until,remind_days',
    document_versions:'id,org_id,lease_id,slot,media_type,uploaded_at,valid_from,valid_until',
    issued_invoices:'id,org_id,lease_id,month,filename',
  },
  owner:{owner_expenses:'id,org_id,property_id,unit_id,occurred_on,month_only,category,description,amount,review,source,version,media_type'},
  history:{
    audit_events:'id,org_id,actor_id,action,details,created_at',
    legacy_imports:'org_id,source_hash,recorded_at,row_count',
  },
};
const all = Object.assign({}, ...Object.values(catalog));
export function csvCell(value, numeric=false) {
  const text = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  const safe = !numeric && /^(?:\s*[=+@-]|[\t\r\n])/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"','""') + '"';
}
const binary = {issued_invoices:'pdf', identity_files:'content', document_versions:'content'};
const mimeExtensions = {'application/pdf':'pdf','image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
const pathFor = (table,row) => 'files/' + table + '/' + row.id + '.' + (table === 'issued_invoices' ? 'pdf' : mimeExtensions[row.media_type] ?? 'bin');

async function* batches(db, projection, table, org, size) {
  const where = table === 'organizations' ? 'id' : 'org_id';
  await db.query('DECLARE export_cursor NO SCROLL CURSOR FOR SELECT '+projection+' FROM hisaab_kitaab.'+table+' WHERE '+where+'=$1',[org]);
  try {
    for (;;) {
      const batch = await db.query('FETCH FORWARD '+size+' FROM export_cursor');
      if (!batch.rowCount) break;
      yield batch;
    }
  } finally { await db.query('CLOSE export_cursor'); }
}

async function* csv(db,table,columns,org) {
  const files = Object.hasOwn(binary,table);
  yield '\uFEFF'+columns+(files?',archive_path':'')+'\r\n';
  for await (const batch of batches(db,columns,table,org,100)) {
    for (const row of batch.rows) {
      const cells = batch.fields.map(field => {
        let value = row[field.name];
        if (value instanceof Date) {
          value = field.dataTypeID === 1082 ? [value.getFullYear(),String(value.getMonth()+1).padStart(2,'0'),String(value.getDate()).padStart(2,'0')].join('-') : value.toISOString();
        }
        return csvCell(value,[20,21,23,700,701,1700].includes(field.dataTypeID));
      });
      if(files) cells.push(csvCell(pathFor(table,row)));
      yield cells.join(',')+'\r\n';
    }
  }
}

export function registerWorkspaceExport(router,pool) {
  router.get('/workspace-export/catalog', (req,res) => {
    requireAccess(req.user,'admin');
    res.json(Object.fromEntries(Object.entries(catalog).map(([group,tables])=>[group,Object.keys(tables)])));
  });
  router.get('/workspace-export', async (req,res) => {
    requireAccess(req.user,'admin');
    const scope = req.query.scope ?? 'all';
    const selection = scope === 'all' ? all : typeof scope === 'string' && Object.hasOwn(catalog,scope) ? catalog[scope] :
      typeof scope === 'string' && Object.hasOwn(all,scope) ? {[scope]:all[scope]} : null;
    if (!selection) throw new HttpError(422,'Choose an export category or table.');
    const org=req.user.org_id;
    await limit(pool,'workspace-export:'+req.user.id,12);
    const dir = await mkdtemp(join(tmpdir(),'estate-export-'));
    const filename = join(dir,'workspace.zip');
    const archive = new ZipStream();
    const written = pipeline(archive,createWriteStream(filename,{mode:0o600}));
    written.catch(()=>{});
    const entry = (data,name) => new Promise((resolve,reject) => archive.entry(data,{name},error=>error?reject(error):resolve()));
    try {
      await transaction(pool,async db=>{
        await entry('The Estate Journal workspace export\nMonetary amounts are integer paisas (100 = PKR 1). Source lease opening_balance uses positive for an advance. Documents are linked by archive_path. Dates use YYYY-MM-DD.\n','README.txt');
        for (const [table,columns] of Object.entries(selection)) {
          if(res.destroyed) throw new Error('Export cancelled');
          const csvStream = Readable.from(csv(db,table,columns,org));
          csvStream.once('error',e=>archive.destroy(e));
          await Promise.race([entry(csvStream,table+'.csv'),written]);
          if (!Object.hasOwn(binary,table)) continue;
          const projection = table==='issued_invoices' ? 'id,pdf' : 'id,media_type,content';
          for await (const batch of batches(db,projection,table,org,1)) {
            if(res.destroyed) throw new Error('Export cancelled');
            const row = batch.rows[0];
            await Promise.race([entry(row[binary[table]],pathFor(table,row)),written]);
          }
        }
      },'read');
      archive.finalize();
      await written;
      await pool.query("INSERT INTO hisaab_kitaab.audit_events(org_id,actor_id,action,details) VALUES($1,$2,'workspace.exported',$3)",[org,req.user.id,{scope}]);
      await new Promise((resolve,reject)=>res.download(filename,'estate-journal-'+scope+'.zip',e=>e?reject(e):resolve()));
    } finally {
      archive.destroy();
      await written.catch(()=>{});
      await rm(dir,{recursive:true,force:true});
    }
  });
}
