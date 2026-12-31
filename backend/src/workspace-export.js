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

import {catalog,all,binary,pathFor,batches,csv} from './export-records.js';
export {csvCell} from './export-records.js';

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
