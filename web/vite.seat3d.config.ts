import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

// Standalone bundle for the public website (plain HTML/JS): exposes window.CDMSeat3D.mount(container, options).
export default defineConfig({
  root: rootDir,
  plugins: [react()],
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  build: {
    outDir: path.resolve(rootDir, 'public-site/assets/seat3d'),
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: path.resolve(rootDir, 'src/seat3d/entry.tsx'),
      name: 'CDMSeat3D',
      formats: ['iife'],
      fileName: () => 'seat3d.js',
      cssFileName: 'seat3d',
    },
    rollupOptions: {
      output: {
        assetFileNames: (asset) => (asset.names?.[0] || asset.name || '').endsWith('.css') ? 'seat3d.css' : 'assets/[name][extname]',
      },
    },
  },
});
