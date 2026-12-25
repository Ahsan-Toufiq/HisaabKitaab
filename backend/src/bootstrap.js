import { createPool, transaction } from './db.js';
import { invite } from './auth.js';
import { username as loginSchema, name as nameSchema } from './validation.js';

const login = loginSchema.parse(process.env.HK_PLATFORM_LOGIN);
const name = nameSchema.parse(process.env.HK_PLATFORM_NAME);
const pool = createPool(process.env.HK_DATABASE_URL, 1);
try {
  const code = await transaction(pool, async db => {
    const found = await db.query(`INSERT INTO hisaab_kitaab.users(name,login,role)
      VALUES ($1,$2,'platform') ON CONFLICT (org_id,login) DO NOTHING RETURNING id`, [name, login]);
    if (!found.rowCount) throw new Error('That platform account already exists.');
    return invite(db, found.rows[0].id);
  });
  console.log('One-time platform activation code (expires after 48 hours): ' + code);
} finally {
  await pool.end();
}
