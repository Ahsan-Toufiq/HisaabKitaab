import pg from 'pg';

export function createPool(connectionString, max = 4) {
  if (!connectionString) throw new Error('An HK database URL is required.');
  return new pg.Pool({
    connectionString, max, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000,
    statement_timeout: 10000, lock_timeout: 5000, idle_in_transaction_session_timeout: 10000,
    options: '-c search_path=pg_catalog,hisaab_kitaab', application_name: 'hisaab-kitaab',
  });
}

export async function transaction(pool, run, mode = 'write') {
  const client = await pool.connect();
  try {
    await client.query(mode === 'read' ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : mode === 'snapshot' ? 'BEGIN ISOLATION LEVEL REPEATABLE READ' : 'BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* Connection may have closed. */ }
    throw error;
  } finally {
    client.release();
  }
}
