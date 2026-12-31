import pg from 'pg';

export function createPool(connectionString, max = 4) {
  if (!connectionString) throw new Error('An HK database URL is required.');
  return new pg.Pool({
    connectionString, max, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000,
    statement_timeout: 10000, lock_timeout: 5000, idle_in_transaction_session_timeout: 10000,
    options: '-c search_path=pg_catalog,hisaab_kitaab', application_name: 'hisaab-kitaab',
  });
}

export { transaction } from './transaction.js';
