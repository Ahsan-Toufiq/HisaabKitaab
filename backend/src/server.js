import { createServer } from 'node:http';
import { createHkListener } from './listener.js';

const api = createHkListener({
  databaseUrl: process.env.HK_DATABASE_URL,
  origins: process.env.HK_FRONTEND_ORIGINS?.split(',').map(value => value.trim()),
  poolSize: Number(process.env.HK_POOL_SIZE || 4),
  trustProxyHops: Number(process.env.HK_TRUST_PROXY_HOPS || 0),
});
const server = createServer(api.handle);
server.on('error', async error => {
  console.error('HK API could not listen', { code: error.code });
  await api.close();
  process.exitCode = 1;
});
server.listen(Number(process.env.HK_PORT || process.env.PORT || 4100),
  process.env.HK_BIND || '127.0.0.1', () => console.log('HK API listening on port ' + server.address().port));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => api.close()));
}
