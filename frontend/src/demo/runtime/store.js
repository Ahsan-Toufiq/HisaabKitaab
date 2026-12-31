import { PGlite } from '@electric-sql/pglite';

export async function openStore(migrations, seed) {
  const pg = await PGlite.create({
    dataDir: 'memory://',
    parsers: { 20: (v) => v },
  });
  await pg.exec(
    "CREATE SCHEMA hisaab_kitaab; SET search_path=pg_catalog,hisaab_kitaab; SET TIME ZONE 'Asia/Karachi';",
  );
  for (const sql of migrations) await pg.exec(sql);
  await pg.exec(seed);
  const db = {
    async query(sql, args) {
      const result = await pg.query(sql, args);
      return {
        ...result,
        rowCount: result.rows.length || result.affectedRows || 0,
      };
    },
    async connect() {
      return db;
    },
    release() {},
    close: () => pg.close(),
  };
  return db;
}
