import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { practiceRuntime } from './build/practice-runtime';
import react from '@vitejs/plugin-react';
import { workspaceRoutes } from './src/routes.ts';

const protectedPages = [
  ...workspaceRoutes,
  '/login',
  '/sign-in',
  '/admin/requests',
  '/admin/sign-in',
];
const html = (name: string) =>
  fileURLToPath(new URL('./' + name + '.html', import.meta.url));
export default defineConfig({
  worker: { format: 'es', plugins: () => [practiceRuntime()] },
  plugins: [
    practiceRuntime(),
    {
      name: 'document-script-policy',
      apply: 'build',
      // The worker needs WebAssembly. HTML documents keep the stricter script policy.
      transformIndexHtml: () => [
        {
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: "script-src 'self'",
          },
          injectTo: 'head-prepend',
        },
      ],
    },
    react(),
    {
      name: 'static-workspace-routes',
      enforce: 'post',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          const path = req.url?.split('?')[0].replace(/\/$/, '');
          if (path && protectedPages.includes(path))
            req.url = '/workspace.html';
          else if (path === '/demo') req.url = '/demo.html';
          else if (path === '/request-access') req.url = '/request-access.html';
          next();
        });
      },
      generateBundle(_, bundle) {
        const shell = bundle['workspace.html'];
        if (shell?.type !== 'asset')
          throw new Error('Workspace HTML is missing');
        for (const route of [...protectedPages, '/404']) {
          this.emitFile({
            type: 'asset',
            fileName: route.slice(1) + '.html',
            source: shell.source,
          });
        }
        delete bundle['workspace.html'];
      },
    },
  ],
  build: {
    assetsInlineLimit: (file) => (/\.woff2?$/.test(file) ? false : undefined),
    rollupOptions: {
      input: {
        public: html('index'),
        demo: html('demo'),
        request: html('request-access'),
        workspace: html('workspace'),
        admin: html('admin'),
      },
    },
  },
  server: {
    proxy: {
      '/api/hk': { target: 'http://127.0.0.1:4100', changeOrigin: true },
    },
  },
});
