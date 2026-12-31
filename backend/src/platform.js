import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { invite, requireAccess } from './auth.js';
import { transaction } from './db.js';
import { HttpError, required } from './errors.js';
import { name, paging, slug, username, uuid } from './validation.js';

export const organizationFields = z.object({
  name: z.string().trim().max(120).optional(),
  slug: slug.optional(),
  adminName: name,
  login: username,
});

async function createOrganization(db, displayName, slug) {
  const prefix = displayName.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 41).replace(/-+$/, '') || 'workspace';

  for (let attempt = 0; attempt < 4; attempt++) {
    const workspace = slug ?? prefix + '-' + randomBytes(4).toString('hex');
    const result = await db.query(`INSERT INTO hisaab_kitaab.organizations(name,slug)
      VALUES ($1,$2) ON CONFLICT (slug) DO NOTHING RETURNING id,slug`, [displayName, workspace]);
    if (result.rowCount) return result.rows[0];
    if (slug) throw new HttpError(409, 'That workspace code is already in use.');
  }
  throw new HttpError(503, 'Unable to assign a workspace code. Try again.');
}

export async function provisionOrganization(db, body, actorId) {
  const org = await createOrganization(db, body.name || body.adminName, body.slug);
  const admin = required(await db.query(`INSERT INTO hisaab_kitaab.users(org_id,name,login,role)
    VALUES ($1,$2,$3,'admin') RETURNING id`, [org.id, body.adminName, body.login]));
  await db.query(`INSERT INTO hisaab_kitaab.audit_events(org_id,actor_id,action,details)
    VALUES ($1,$2,'organization.created',$3)`, [org.id, actorId, { adminId: admin.id }]);
  return { id: org.id, workspace: org.slug, login: body.login, code: await invite(db, admin.id) };
}

export function registerPlatform(router, pool) {
  router.get('/organizations', async (req, res) => {
    requireAccess(req.user, 'platform');
    const { q, page } = paging.parse(req.query);
    const result = await pool.query(`SELECT id,name,slug,active FROM hisaab_kitaab.organizations
      WHERE $1='' OR strpos(lower(name),lower($1))>0 OR strpos(slug,lower($1))>0 ORDER BY name,id LIMIT 26 OFFSET $2`, [q, (page - 1) * 25]);
    res.json({ rows: result.rows.slice(0, 25), more: result.rowCount > 25 });
  });
  router.post('/organizations', async (req, res) => {
    requireAccess(req.user, 'platform');
    const body = organizationFields.parse(req.body);
    const result = await transaction(pool, async db => {
      return provisionOrganization(db, body, req.user.id);
    });
    res.status(201).json(result);
  });
  router.patch('/organizations/:id', async (req, res) => {
    requireAccess(req.user, 'platform');
    const id = uuid.parse(req.params.id);
    const { active } = z.object({ active: z.boolean() }).parse(req.body);
    await transaction(pool, async db => {
      required(await db.query('UPDATE hisaab_kitaab.organizations SET active=$2 WHERE id=$1 RETURNING id', [id, active]));
      if (!active) await db.query(`DELETE FROM hisaab_kitaab.sessions WHERE user_id IN
        (SELECT id FROM hisaab_kitaab.users WHERE org_id=$1)`, [id]);
      await db.query(`INSERT INTO hisaab_kitaab.audit_events(org_id,actor_id,action,details)
        VALUES ($1,$2,'organization.status',$3)`, [id, req.user.id, { active }]);
    });
    res.status(204).end();
  });
}
