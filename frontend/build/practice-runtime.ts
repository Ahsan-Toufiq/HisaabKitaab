// Only the public practice worker imports server route modules. Map their host
// services to the local database and browser file APIs at this boundary.
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
const runtime = fileURLToPath(new URL('../src/demo/runtime/', import.meta.url));
const core = fileURLToPath(new URL('../../backend/src/', import.meta.url));
const adapters: Record<string, string> = {
  './auth.js': runtime + 'local-services.js',
  './db.js': core + 'transaction.js',
  'node:crypto': runtime + 'local-services.js',
  './identity-copy.js': runtime + 'local-services.js',
  express: runtime + 'local-services.js',
};
export function practiceRuntime(): Plugin {
  return {
    name: 'estate-practice-runtime',
    enforce: 'pre',
    resolveId(id, importer) {
      if (importer?.startsWith(core) && Object.hasOwn(adapters, id))
        return adapters[id];
    },
  };
}
