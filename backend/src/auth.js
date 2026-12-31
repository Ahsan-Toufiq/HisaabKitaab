import { randomBytes, createHash } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { z } from 'zod';
import { HttpError } from './errors.js';
import { transaction } from './db.js';
import { login, password, slug } from './validation.js';

export const digest = value => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
export const hashPassword = password => hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
let dummyHash;
const credential = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const matchingPasswords = body => body.password === body.confirmPassword;
const mismatch = { message: 'The new passwords must match.', path: ['confirmPassword'] };
const activeUser = 'u.active AND (u.org_id IS NULL OR o.active)';
const userColumns = 'u.id, u.name, u.login, u.org_id, u.lease_id, u.role, u.permissions, o.name AS organization, o.slug AS workspace';

export async function invite(db, userId) {
  const code = secret();
  await db.query('DELETE FROM hisaab_kitaab.invitations WHERE user_id=$1', [userId]);
  await db.query(`INSERT INTO hisaab_kitaab.invitations(digest,user_id,expires_at)
    VALUES ($1,$2,now()+interval '48 hours')`, [digest(code), userId]);
  return code;
}

export async function limit(pool, key, max) {
  const result = await pool.query(`INSERT INTO hisaab_kitaab.rate_limits(bucket,hits,expires_at)
    VALUES ($1,1,now()+interval '15 minutes')
    ON CONFLICT (bucket) DO UPDATE SET
      hits=CASE WHEN rate_limits.expires_at<=now() THEN 1 ELSE least(rate_limits.hits+1,100000) END,
      expires_at=CASE WHEN rate_limits.expires_at<=now() THEN excluded.expires_at ELSE rate_limits.expires_at END
    RETURNING hits`, [digest(key)]);
  if (result.rows[0].hits > max) throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.');
}

const cookieOptions = {httpOnly:true,secure:true,sameSite:'strict',path:'/'};
const cookieName = portal => '__Host-estate-' + portal;
function browserToken(req,portal) {
  const prefix=cookieName(portal)+'=';
  const raw=(req.get('cookie')??'').split(';').map(v=>v.trim()).find(v=>v.startsWith(prefix));
  return credential.safeParse(raw?.slice(prefix.length)).data;
}
const contextFor=(portal,token)=>'cookie:'+portal+':'+digest('browser-context:'+token).slice(0,32);
function requireBrowserRequest(req){
  const site=req.get('sec-fetch-site');
  if ((site && site!=='same-origin') || (req.method!=='GET' && !req.get('origin')))
    throw new HttpError(403,'Open the application to continue.');
}
export function registerAuth(router, pool, clientAddress) {
  router.post('/login', async (req, res) => {
    const body = z.object({ workspace: z.union([slug, z.literal('')]).optional(), portal: z.enum(['workspace', 'platform']).optional(), remember:z.boolean().default(false), login, password: z.string().min(1).max(128) }).parse(req.body);
    await limit(pool, 'login-ip:' + clientAddress(req), 30);
    await limit(pool, 'login-user:' + body.login, 8);
    const result = await pool.query(`SELECT ${userColumns}, u.password_hash FROM hisaab_kitaab.users u
      LEFT JOIN hisaab_kitaab.organizations o ON o.id=u.org_id
      WHERE lower(u.login)=$1 AND ($2::text IS NULL OR coalesce(o.slug,'')=$2)
        AND ($3::text IS NULL OR (u.role='platform')=($3='platform'))
        AND ${activeUser}`, [body.login, body.workspace ?? null, body.portal ?? null]);
    const user = result.rows[0];
    const valid = await verify(user?.password_hash ?? await (dummyHash ??= hashPassword(secret())), body.password);
    if (!user?.password_hash || !valid) throw new HttpError(401, 'The username or password is incorrect for this sign-in page.');
    const token = secret();
    const portal=user.role==='platform'?'platform':'workspace';
    const previous=browserToken(req,portal);
    if(body.remember || previous)requireBrowserRequest(req);
    await transaction(pool,async db=>{
      const locked=await db.query('SELECT id FROM hisaab_kitaab.users WHERE id=$1 AND active AND password_hash=$2 FOR UPDATE',[user.id,user.password_hash]);
      if(!locked.rowCount)throw new HttpError(401,'Sign-in details changed. Try again.');
      if(previous)await db.query('DELETE FROM hisaab_kitaab.sessions WHERE digest=$1',[digest(previous)]);
      await db.query(`INSERT INTO hisaab_kitaab.sessions(digest,user_id,expires_at) VALUES($1,$2,now()+$3::interval)`,
        [digest(token),user.id,body.remember?'30 days':'8 hours']);
    });
    if(body.remember)res.cookie(cookieName(portal),token,{...cookieOptions,maxAge:30*86400000});
    else if(previous)res.clearCookie(cookieName(portal),cookieOptions);
    const {password_hash:_hash,...profile}=user;
    res.json({user:profile,token:body.remember?contextFor(portal,token):token});
  });

  router.post('/activate', async (req, res) => {
    const body = z.object({ code: credential, password, confirmPassword: z.string().max(128), returnSignInDetails: z.boolean().optional() }).refine(matchingPasswords, mismatch).parse(req.body);
    await limit(pool, 'activate-ip:' + clientAddress(req), 12);
    const key = digest(body.code);
    const exists = await pool.query('SELECT 1 FROM hisaab_kitaab.invitations WHERE digest=$1 AND expires_at>now()', [key]);
    if (!exists.rowCount) throw new HttpError(400, 'This invitation has expired or already been used.');
    const hashed = await hashPassword(body.password);
    const details = await transaction(pool, async db => {
      const candidate = await db.query('SELECT user_id FROM hisaab_kitaab.invitations WHERE digest=$1', [key]);
      if (candidate.rowCount) await db.query('SELECT id FROM hisaab_kitaab.users WHERE id=$1 FOR UPDATE', [candidate.rows[0].user_id]);
      const found = await db.query(`DELETE FROM hisaab_kitaab.invitations
        WHERE digest=$1 AND expires_at>now() RETURNING user_id`, [key]);
      if (!found.rowCount) throw new HttpError(400, 'This invitation has expired or already been used.');
      const userId = found.rows[0].user_id;
      const { rows } = await db.query(`UPDATE hisaab_kitaab.users u SET password_hash=$1 WHERE id=$2
        RETURNING login, (SELECT slug FROM hisaab_kitaab.organizations WHERE id=u.org_id) AS workspace`, [hashed, userId]);
      await db.query('DELETE FROM hisaab_kitaab.sessions WHERE user_id=$1', [userId]);
      return rows[0];
    });
    if (body.returnSignInDetails) res.json(details);
    else res.status(204).end();
  });

  router.use(async (req, _res, next) => {
    const context=req.get('x-estate-context');
    const restoring=req.method==='GET' && req.path==='/browser-session';
    const parts=/^cookie:(platform|workspace):(restore|[a-f0-9]{32})$/.exec(context??'');
    if(context || restoring){
      requireBrowserRequest(req);
      if(!parts || (parts[2]==='restore')!==restoring)throw new HttpError(403,'Invalid session context.');
      const token=browserToken(req,parts[1]);
      if(!token && restoring)return _res.sendStatus(204);
      if(!token || (!restoring && contextFor(parts[1],token)!==context))throw new HttpError(401,'Sign in again.');
      req.session=digest(token);req.browserPortal=parts[1];req.browserContext=contextFor(parts[1],token);
    }else{
      const parsed=credential.safeParse(req.get('authorization')?.match(/^Bearer (.+)$/)?.[1]);
      if(!parsed.success)throw new HttpError(401,'Sign in to continue.');
      req.session=digest(parsed.data);
    }
    const result = await pool.query(`SELECT ${userColumns} FROM hisaab_kitaab.sessions s
      JOIN hisaab_kitaab.users u ON u.id=s.user_id
      LEFT JOIN hisaab_kitaab.organizations o ON o.id=u.org_id
      WHERE s.digest=$1 AND s.expires_at>now() AND ${activeUser}`, [req.session]);
    if (!result.rowCount) {
      if(req.browserPortal)_res.clearCookie(cookieName(req.browserPortal),cookieOptions);
      throw new HttpError(401,'Your session has ended. Sign in again.');
    }
    req.user = result.rows[0];
    if(req.browserPortal && (req.user.role==='platform')!==(req.browserPortal==='platform'))throw new HttpError(403,'Invalid portal.');
    if(restoring)return _res.json({user:req.user,token:req.browserContext});
    next();
  });
  router.post('/me/password', async (req, res) => {
    const body = z.object({
      currentPassword: z.string().min(1).max(128), password, confirmPassword: z.string().max(128),
    }).refine(matchingPasswords, mismatch).parse(req.body);
    await limit(pool, 'change-password:' + req.user.id, 10);
    const { rows: [account] } = await pool.query('SELECT password_hash FROM hisaab_kitaab.users WHERE id=$1', [req.user.id]);
    if (!account?.password_hash || !await verify(account.password_hash, body.currentPassword))
      throw new HttpError(403, 'The current password is incorrect.');
    if (body.currentPassword === body.password) throw new HttpError(422, 'Choose a different new password.');
    const hashed = await hashPassword(body.password);
    await transaction(pool, async db => {
      const result = await db.query(`UPDATE hisaab_kitaab.users SET password_hash=$1 WHERE id=$2 AND password_hash=$3
        AND EXISTS (SELECT 1 FROM hisaab_kitaab.sessions WHERE digest=$4 AND user_id=$2 AND expires_at>now())`,
        [hashed, req.user.id, account.password_hash, req.session]);
      if (!result.rowCount) throw new HttpError(409, 'Your sign-in details changed. Sign in again.');
      await db.query('DELETE FROM hisaab_kitaab.sessions WHERE user_id=$1 AND digest<>$2', [req.user.id, req.session]);
      await db.query('DELETE FROM hisaab_kitaab.invitations WHERE user_id=$1', [req.user.id]);
    });
    res.sendStatus(204);
  });
  router.get('/me', (req, res) => res.json(req.user));
  router.post('/logout', async (req, res) => {
    await pool.query('DELETE FROM hisaab_kitaab.sessions WHERE digest=$1', [req.session]);
    if(req.browserPortal)res.clearCookie(cookieName(req.browserPortal),cookieOptions);
    res.status(204).end();
  });
}

export function requireAccess(user, ability) {
  if (ability === 'platform' && user.role === 'platform') return;
  if (user.role === 'admin' && ability !== 'platform') return;
  if (user.role === 'manager' && (ability === 'read' || user.permissions.includes(ability))) return;
  if (user.role === 'resident' && ability === 'resident') return;
  throw new HttpError(403, 'Your account does not have access to this action.');
}
