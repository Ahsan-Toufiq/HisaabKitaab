import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createPool, transaction } from './db.js';

const directory = new URL('../sql/', import.meta.url);
const versions = (await readdir(directory)).filter(name => /^\d{3}_.+\.sql$/.test(name)).sort();
const pool = createPool(process.env.HK_MIGRATION_DATABASE_URL, 1);

try {
  await transaction(pool, async db => {
    await db.query("SELECT pg_advisory_xact_lock(hashtext('hisaab_kitaab:migrations'))");
    const schema = await db.query("SELECT 1 FROM pg_namespace WHERE nspname='hisaab_kitaab'");
    if (!schema.rowCount) await db.query('CREATE SCHEMA hisaab_kitaab');
    await db.query('REVOKE ALL ON SCHEMA hisaab_kitaab FROM PUBLIC');
    await db.query(`CREATE TABLE IF NOT EXISTS hisaab_kitaab.schema_migrations (
      name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    for (const name of versions) {
      const sql = await readFile(new URL(name, directory), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const previous = await db.query('SELECT checksum FROM hisaab_kitaab.schema_migrations WHERE name = $1', [name]);
      if (previous.rowCount) {
        if (previous.rows[0].checksum !== checksum) throw new Error('Applied migration changed: ' + name);
        continue;
      }
      await db.query(sql);
      await db.query('INSERT INTO hisaab_kitaab.schema_migrations(name,checksum) VALUES ($1,$2)', [name, checksum]);
      console.log('Applied ' + name);
    }
  });
} finally {
  await pool.end();
}
