import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The ERP admin app is served under /interprogrest/erp/ (same origin as the public site).
export default defineConfig({
  base: process.env.VITE_BASE || '/interprogrest/erp/',
  plugins: [react()],
  server: {
    proxy: {
      '/interprogrest/api': {
        target: 'http://127.0.0.1:4000',
        rewrite: (path) => path.replace(/^\/interprogrest\/api/, '/api'),
      },
      '/api': 'http://127.0.0.1:4000',
    },
  },
});
