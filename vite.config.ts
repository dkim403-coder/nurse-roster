import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { licenses } from './licenses.ts';

export default defineConfig({
  base: './',
  plugins: [react(), licenses()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
