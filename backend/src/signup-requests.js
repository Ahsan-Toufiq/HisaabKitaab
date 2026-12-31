import { z } from 'zod';
import { requireAccess, limit } from './auth.js';
import { transaction } from './db.js';
import { HttpError, required } from './errors.js';
import { paging, uuid, name } from './validation.js';
import { organizationFields, provisionOrganization } from './platform.js';

const statuses = ['New','Contacted','In discussion','Approved','Rejected'];
const sizes = ['1–5','6–20','21–50','51+'];
const submission = z.object({
  fullName:name, email:z.email().trim().max(254).toLowerCase(),
  phone:z.string().trim().regex(/^\+[1-9]\d{6,14}$/, 'Enter an international number with country code.').optional(),
  company:z.string().trim().max(120).optional(), units:z.enum(sizes).optional(),
  requirements:z.string().trim().max(1500).optional()
}).strict();

export function registerPublicRequests(router, pool, clientAddress) {
  router.post('/signup-requests', async (req,res) => {
    await limit(pool,'signup-request:'+clientAddress(req),12);
    if (req.body?.website) return res.sendStatus(202);
    const {website, ...values} = req.body ?? {};
    const {fullName,email,phone,company,units,requirements} = submission.parse(values);
    await pool.query(`INSERT INTO hisaab_kitaab.signup_requests(full_name,email,phone,company,units,requirements)
      VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT(email) DO NOTHING`,
      [fullName,email,phone||null,company||null,units||null,requirements||null]);
    res.sendStatus(202);
  });
}

async function lockRequest(db,id,version) {
  const row=required(await db.query('SELECT * FROM hisaab_kitaab.signup_requests WHERE id=$1 FOR UPDATE',[id]));
  if(row.version!==version) throw new HttpError(409,'This request changed. Reopen it for the latest details.');
  return row;
}
async function event(db,row,actor,status,note='',organization=null) {
  await db.query('UPDATE hisaab_kitaab.signup_requests SET status=$2,version=version+1,organization_id=coalesce($3,organization_id) WHERE id=$1',[row.id,status,organization]);
  await db.query('INSERT INTO hisaab_kitaab.signup_request_events(request_id,actor_id,status,note) VALUES ($1,$2,$3,$4)',[row.id,actor,status,note]);
}

export function registerRequestManagement(router,pool) {
  const base='/platform/signup-requests';
  router.use(base,(req,_res,next)=>{requireAccess(req.user,'platform');next()});
  router.get(base,async(req,res)=>{
    const {q,page,status}=paging.extend({status:z.enum([...statuses,'Onboarded','All']).default('All')}).parse(req.query);
    const result=await pool.query(`SELECT id,full_name,company,status,created_at FROM hisaab_kitaab.signup_requests
      WHERE ($1='All' OR status=$1) AND ($2='' OR strpos(lower(concat_ws(' ',full_name,email,phone,company)),lower($2))>0)
      ORDER BY created_at DESC,id LIMIT 26 OFFSET $3`,[status,q,(page-1)*25]);
    res.json({rows:result.rows.slice(0,25),more:result.rowCount>25});
  });
  router.get(base+'/:id',async(req,res)=>{
    const id=uuid.parse(req.params.id);
    const result=await transaction(pool,async db=>{
      const row=required(await db.query('SELECT * FROM hisaab_kitaab.signup_requests WHERE id=$1',[id]));
      const events=await db.query(`SELECT e.id,e.status,e.note,e.created_at,u.name AS actor FROM hisaab_kitaab.signup_request_events e
        JOIN hisaab_kitaab.users u ON u.id=e.actor_id WHERE e.request_id=$1 ORDER BY e.created_at DESC,e.id`,[id]);
      return {...row,events:events.rows};
    },'read');
    res.json(result);
  });
  router.patch(base+'/:id',async(req,res)=>{
    const id=uuid.parse(req.params.id);
    const {version,status,note}=z.object({version:z.number().int().positive(),status:z.enum([...statuses,'Onboarded']),note:z.string().trim().max(1500).default('')}).parse(req.body);
    await transaction(pool,async db=>{
      const row=await lockRequest(db,id,version);
      if ((status==='Onboarded') !== (row.status==='Onboarded')) throw new HttpError(409,'Use workspace onboarding to complete an approved request.');
      if(status===row.status && !note)throw new HttpError(422,'Change the status or enter a discussion note.');
      await event(db,row,req.user.id,status,note);
    });
    res.sendStatus(204);
  });
  router.post(base+'/:id/onboard',async(req,res)=>{
    const id=uuid.parse(req.params.id);
    const body=organizationFields.extend({version:z.number().int().positive()}).parse(req.body);
    const invitation=await transaction(pool,async db=>{
      const row=await lockRequest(db,id,body.version);
      if(row.status!=='Approved') throw new HttpError(409,'Approve this request before creating a workspace.');
      const result=await provisionOrganization(db,body,req.user.id);
      await event(db,row,req.user.id,'Onboarded','Workspace created.',result.id);
      return result;
    });
    res.status(201).json(invitation);
  });
}
