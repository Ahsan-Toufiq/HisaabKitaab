import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react(), {
    name: 'static-workspace-routes',
    enforce: 'post',
    generateBundle(_, bundle) {
      const shell=bundle['index.html'];
      if(shell?.type!=='asset')throw new Error('Workspace HTML is missing');
      for(const route of ['dashboard','ledgers','billing','properties','access','logs','sign-in','admin/sign-in']){
        this.emitFile({type:'asset',fileName:route+'.html',source:shell.source});
      }
    },
  }],
  build: {
    rollupOptions: {
      input: {
        workspace: fileURLToPath(new URL('./index.html', import.meta.url)),
        admin: fileURLToPath(new URL('./admin.html', import.meta.url)),
      },
    },
  },
  server: { proxy: { '/api/hk': { target: 'http://127.0.0.1:4100', changeOrigin: true } } },
});
