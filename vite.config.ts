import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev, proxy to the real server so the app runs same-origin like in production.
const JELLYFIN = process.env.JELLYFIN_URL ?? 'http://192.168.86.27:8096';
const SEERR = process.env.SEERR_URL ?? 'http://192.168.86.27:5055';

export default defineConfig({
  plugins: [react()],
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/hls.js')) return 'hls';
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) return 'react';
          if (id.includes('node_modules/@tanstack')) return 'query';
        },
      },
    },
  },
  server: {
    proxy: {
      '/jf': { target: JELLYFIN, changeOrigin: true, ws: true, rewrite: (p) => p.replace(/^\/jf/, '') },
      '/watch-party': { target: process.env.PARTY_URL ?? 'http://127.0.0.1:8790', ws: true }, // npm run dev:party
      '/smart': { target: process.env.SMART_URL ?? 'http://127.0.0.1:8791' }, // npm run dev:smart
      '/seerr': { target: SEERR, changeOrigin: true, rewrite: (p) => p.replace(/^\/seerr/, '') },
    },
  },
});
