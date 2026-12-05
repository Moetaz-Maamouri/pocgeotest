import process from 'node:process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev server: http://<IP_VM>:5173 works from another computer.
// /api and /socket.io are proxied to the local backend, so no VITE_API_URL is
// needed in development and there is no CORS issue.
const backend = process.env.VITE_DEV_BACKEND || 'http://127.0.0.1:5000';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
 allowedHosts: [
      'moetaz.com',
      'www.moetaz.com',
    ],
    port: 80,
    strictPort: true,
    proxy: {
      '/api': { target: backend, changeOrigin: true },
      '/socket.io': { target: backend, changeOrigin: true, ws: true },
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
