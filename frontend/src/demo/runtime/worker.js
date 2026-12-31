import { openStore } from './store';
import { registerWorkspace } from '../../../../backend/src/workspace.js';
import { registerDashboard } from '../../../../backend/src/dashboard.js';
import { registerInvoices } from '../../../../backend/src/invoice-routes.js';
import { createRouter } from './router';
import { registerExports, renderInvoice } from './files';
import { limit } from './local-services';
import { seedMeters } from './seed-meters';
import { sampleOrg, sampleUser } from '../identity';
import seed from './seed.sql?raw';
import metadata from '../../../../backend/package.json';
const migrations = import.meta.glob('../../../../backend/sql/[0-9]*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const user = {
  id: sampleUser,
  org_id: sampleOrg,
  role: 'admin',
  permissions: [],
  lease_id: null,
  name: 'Sample Landlord',
  login: 'sample',
  workspace: 'sample',
  organization: 'Garden Court Portfolio · Sample',
};
async function initialize() {
  const db = await openStore(
    Object.keys(migrations)
      .sort()
      .map((path) => migrations[path]),
    seed,
  );
  const { router, dispatch } = createRouter(user);
  router.get('/me', (_req, res) => res.json(user));
  router.get('/health', (_req, res) =>
    res.json({ ok: true, version: metadata.version }),
  );
  registerWorkspace(router, db);
  registerDashboard(router, db);
  registerExports(router, db);
  registerInvoices(router, db, { limit, renderInvoice });
  await seedMeters(db, dispatch);
  return dispatch;
}
// One connection, owned by one page. Serialize whole requests so two component
// reads cannot interleave their BEGIN/COMMIT boundaries on that connection.
const ready = initialize();
ready.catch(() => {});
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try {
      const dispatch = await ready;
      self.postMessage({ id: data.id, ...(await dispatch(data)) });
    } catch (error) {
      const status =
        error.status ??
        (error.issues
          ? 422
          : error.code === '23505'
            ? 409
            : ['23514', '23503'].includes(error.code)
              ? 422
              : 500);
      const message =
        error.issues?.[0]?.message ??
        (error.status
          ? error.message
          : status === 409
            ? 'A matching record already exists.'
            : status === 422
              ? 'Check the record details.'
              : 'The practice workspace could not complete this request. Refresh to start again.');
      if (import.meta.env.DEV) console.error(error);
      self.postMessage({
        id: data.id,
        status,
        body: JSON.stringify({ error: message }),
        headers: { 'Content-Type': 'application/json' },
      });
    }
  });
};
