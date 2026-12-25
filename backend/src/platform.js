import { z } from 'zod';
import { invite, requireAccess } from './auth.js';
import { transaction } from './db.js';
import { required } from './errors.js';
import { login, name, paging, slug, uuid } from './validation.js';

export function registerPlatform(router, pool) {
  router.get('/organizations', async (req, res) => {
    requireAccess(req.user, 'platform');
    const { q, page } = paging.parse(req.query);
    const result = await pool.query(`SELECT id,name,slug,active FROM hisaab_kitaab.organizations
      WHERE strpos(lower(name),lower($1))>0 OR $1='' ORDER BY name,id LIMIT 26 OFFSET $2`, [q, (page - 1) * 25]);
    res.json({ rows: result.rows.slice(0, 25), more: result.rowCount > 25 });
  });
  router.post('/organizations', async (req, res) => {
    requireAccess(req.user, 'platform');
    const body = z.object({ name, slug, adminName: name, login }).parse(req.body);
    const result = await transaction(pool, async db => {
      const org = required(await db.query(`INSERT INTO hisaab_kitaab.organizations(name,slug)
        VALUES ($1,$2) RETURNING id`, [body.name, body.slug]));
      const admin = required(await db.query(`INSERT INTO hisaab_kitaab.users(org_id,name,login,role)
        VALUES ($1,$2,$3,'admin') RETURNING id`, [org.id, body.adminName, body.login]));
      await db.query(`INSERT INTO hisaab_kitaab.audit_events(org_id,actor_id,action,details)
        VALUES ($1,$2,'organization.created',$3)`, [org.id, req.user.id, { adminId: admin.id }]);
      return { id: org.id, code: await invite(db, admin.id) };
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
