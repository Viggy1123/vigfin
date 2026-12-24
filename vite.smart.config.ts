import { defineConfig } from 'vite';

// The picks service for the TV apps, bundled into one file so the container needs no node_modules.
export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true },
  build: { ssr: 'smart/main.ts', target: 'node20', outDir: 'dist-smart', emptyOutDir: true, rollupOptions: { output: { entryFileNames: 'server.mjs' } } },
});
