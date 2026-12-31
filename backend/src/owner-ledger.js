import express from 'express';
import {z} from 'zod';
import {requireAccess,limit} from './auth.js';
import {cents,date,uuid} from './validation.js';
import {HttpError,required} from './errors.js';
import {identityCopy} from './identity-copy.js';
import {csvCell} from './workspace-export.js';
import {transaction} from './db.js';

const fields=z.object({propertyId:uuid.nullable(),unitId:uuid.nullable(),date,monthOnly:z.boolean(),
 category:z.enum(['Maintenance','Utilities','Commission','Society dues','Lease administration','Mixed property costs','Other']),
 description:z.string().trim().min(1).max(1500),amount:cents.positive(),review:z.string().trim().max(500)});
const filters=z.object({property:z.union([uuid,z.literal('unassigned')]).optional(),from:date.optional(),to:date.optional(),
 q:z.string().max(120).default(''),review:z.enum(['all','open']).default('all'),page:z.coerce.number().int().min(1).max(100000).default(1)});
const fromClause=` FROM hisaab_kitaab.owner_expenses e
 LEFT JOIN hisaab_kitaab.properties p ON p.id=e.property_id AND p.org_id=e.org_id
 LEFT JOIN hisaab_kitaab.units u ON u.id=e.unit_id AND u.org_id=e.org_id
 WHERE e.org_id=$1 AND ($2::text IS NULL OR coalesce(e.property_id::text,'unassigned')=$2)
 AND ($3::date IS NULL OR e.occurred_on >= $3) AND ($4::date IS NULL OR e.occurred_on <= $4)
 AND ($5='all' OR e.review<>'') AND strpos(lower(concat_ws(' ',e.description,e.category,p.name,u.label,e.review)),lower($6))>0`;
const projection=`e.id,e.property_id,e.unit_id,e.occurred_on::text,e.month_only,e.description,e.amount::float8,e.category,
 e.review,e.version,e.source,e.media_type,p.name AS property,u.label AS unit`;
export function registerOwnerLedger(router,pool,mutation){
 const access='ownerLedger';
 router.get('/owner-expenses/options',async(req,res)=>{
  requireAccess(req.user,access);
  res.json((await pool.query(`SELECT p.id,p.name,coalesce((select json_agg(json_build_object('id',u.id,'label',u.label) order by u.label) from hisaab_kitaab.units u where u.property_id=p.id and u.org_id=p.org_id),'[]') as units FROM hisaab_kitaab.properties p WHERE p.org_id=$1 ORDER BY p.name`,[req.user.org_id])).rows);
 });
 router.get(['/owner-expenses','/owner-expenses/export'],async(req,res)=>{
  requireAccess(req.user,access);
  const f=filters.parse(req.query);
  if(f.from && f.to && f.from>f.to)throw new HttpError(422,'End date must follow start date.');
  const args=[req.user.org_id,f.property??null,f.from??null,f.to??null,f.review,f.q];
  const ordered='SELECT '+projection+fromClause+' ORDER BY e.occurred_on DESC,e.id';
  if(req.path.endsWith('/export')){
   return transaction(pool,async db=>{
    await db.query('DECLARE owner_export NO SCROLL CURSOR FOR '+ordered,args);
    res.attachment('owner-expenses.csv').type('text/csv').write('Date,Property,Unit,Category,Description,PKR,Review\r\n');
    while(!res.destroyed){const {rows}=await db.query('FETCH 250 FROM owner_export');if(!rows.length)break;
     for(const r of rows)res.write([r.month_only?r.occurred_on.slice(0,7):r.occurred_on,r.property,r.unit,r.category,r.description,(r.amount/100).toFixed(2),r.review].map(v=>csvCell(v)).join(',')+'\r\n');}
    res.end();
   },'read');
  }
  const result=await transaction(pool,async db=>{
   const {rows}=await db.query(ordered+' LIMIT 25 OFFSET $7',[...args,(f.page-1)*25]);
   const summaries=await db.query('SELECT e.category,sum(amount)::float8 AS total,count(*)::int AS count'+fromClause+' GROUP BY e.category ORDER BY total DESC',args);
   return {rows,summary:summaries.rows};
  },'read');res.json(result);
 });
 for(const edit of [false,true]){
  mutation(router,pool,edit?'patch':'post','/owner-expenses'+(edit?'/:id':''),access,edit?fields.extend({version:z.number().int().positive()}):fields,async(db,org,b,id)=>{
   const vals=[org,b.propertyId,b.unitId,b.date,b.monthOnly,b.category,b.description,b.amount,b.review];
   if(!b.propertyId&&!b.review)throw new HttpError(422,'Assign a property or explain why this entry needs review.');
   const previous=edit?required(await db.query('SELECT description,amount,category,review,property_id,unit_id,occurred_on::text,month_only,version FROM hisaab_kitaab.owner_expenses WHERE org_id=$1 AND id=$2 FOR UPDATE',[org,id])):null;
   if(previous&&previous.version!==b.version)throw new HttpError(409,'This entry changed. Reopen it to see the latest version.');
   const record=required(await db.query(edit?`UPDATE hisaab_kitaab.owner_expenses SET property_id=$2,unit_id=$3,occurred_on=$4,month_only=$5,category=$6,description=$7,amount=$8,review=$9,version=version+1 WHERE org_id=$1 AND id=$10 RETURNING id`:
    `INSERT INTO hisaab_kitaab.owner_expenses(org_id,property_id,unit_id,occurred_on,month_only,category,description,amount,review) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,edit?[...vals,id]:vals));
   return {event:edit?'owner.expense.updated':'owner.expense.created',details:{entry:record.id},response:record};
  },{replay:true});
 }
 const scoped=async(req)=>{requireAccess(req.user,access);return [req.user.org_id,uuid.parse(req.params.id)]};
 router.get('/owner-expenses/:id/history',async(req,res)=>{
  const args=await scoped(req);res.json((await pool.query(`SELECT a.action,a.created_at,u.name FROM hisaab_kitaab.audit_events a JOIN hisaab_kitaab.users u ON u.id=a.actor_id WHERE a.org_id=$1 AND a.details->>'entry'=$2 AND a.action LIKE 'owner.expense.%' ORDER BY a.id DESC LIMIT 100`,args)).rows);
 });
 router.get('/owner-expenses/:id/receipt',async(req,res)=>{
  const r=required(await pool.query('SELECT receipt,media_type FROM hisaab_kitaab.owner_expenses WHERE org_id=$1 AND id=$2 AND receipt IS NOT NULL',await scoped(req)));
  res.attachment('receipt.'+(r.media_type==='application/pdf'?'pdf':'jpg')).type(r.media_type).send(r.receipt);
 });
 router.put('/owner-expenses/:id/receipt',(req,res,next)=>{requireAccess(req.user,access);next()},express.raw({type:['application/pdf','image/png','image/jpeg'],limit:'5mb'}),async(req,res)=>{
  const args=await scoped(req);await limit(pool,'owner-receipt:'+req.user.id,40);
  const copy=await identityCopy(req.body,req.get('content-type'));
  await transaction(pool,async db=>{
   required(await db.query('UPDATE hisaab_kitaab.owner_expenses SET receipt=$3,media_type=$4,version=version+1 WHERE org_id=$1 AND id=$2 RETURNING id',[...args,copy.content,copy.type]));
   await db.query("INSERT INTO hisaab_kitaab.audit_events(org_id,actor_id,action,details) VALUES($1,$2,'owner.expense.receipt',$3)",[args[0],req.user.id,{entry:args[1]}]);
  });res.sendStatus(204);
 });
}
