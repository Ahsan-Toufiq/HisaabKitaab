import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { openStore } from '../src/demo/runtime/store.js';
import { createRouter } from '../src/demo/runtime/router.js';
import { loadLedger } from '../../backend/src/ledger-repository.js';
import { billingToday } from '../../backend/src/billing.js';
import { firstLease, sampleUser, sampleOrg } from '../src/demo/identity.ts';
const user = {
  id: sampleUser,
  org_id: sampleOrg,
  role: 'admin',
  permissions: [],
};
test('practice pages have independent ephemeral ledgers, with current and prior-year activity', async () => {
  const sql = new URL('../../backend/sql/', import.meta.url);
  const names = (await readdir(sql))
    .filter((n) => /^\d{3}_.*\.sql$/.test(n))
    .sort();
  const migrations = await Promise.all(
    names.map((n) => readFile(new URL(n, sql), 'utf8')),
  );
  const seed = await readFile(
    new URL('../src/demo/runtime/seed.sql', import.meta.url),
    'utf8',
  );
  const month = billingToday().slice(0, 7);
  const open = () => openStore(migrations, seed);
  const ledger = (db) => loadLedger(db, user, firstLease, month);
  const db = await open();
  let baseline;
  try {
    const original = await ledger(db);
    baseline = original.current.balance;
    assert.ok(original.current.charges > 0 && original.current.paid > 0);
    assert.ok(
      original.history.some(
        (s) => s.month.slice(0, 4) < month.slice(0, 4) && s.paid > 0,
      ),
    );
    await db.query(
      "INSERT INTO hisaab_kitaab.movements(org_id,lease_id,month,kind,amount,note,received_on,method) VALUES($1,$2,$3,'payment',500000,'',$4,'Bank')",
      [sampleOrg, firstLease, month + '-01', billingToday()],
    );
    assert.equal((await ledger(db)).current.balance, baseline + 500000);
  } finally {
    await db.close();
  }
  const fresh = await open();
  try {
    assert.equal((await ledger(fresh)).current.balance, baseline);
  } finally {
    await fresh.close();
  }
});
test('practice dispatcher refuses access management even for the sample landlord', async () => {
  const { router, dispatch } = createRouter(user);
  router.post('/users/:id/invite', () =>
    assert.fail('account handler must never run'),
  );
  await assert.rejects(
    dispatch({ path: '/users/123/invite', method: 'POST' }),
    { status: 403 },
  );
  await assert.rejects(dispatch({ path: '/me/password', method: 'POST' }), {
    status: 404,
  });
});
