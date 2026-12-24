import { defineConfig } from 'vite';

// The watch party service, bundled into one file so the container needs no node_modules.
export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true },
  build: { ssr: 'party/main.ts', target: 'node20', outDir: 'dist-party', emptyOutDir: true, rollupOptions: { output: { entryFileNames: 'server.mjs' }, external: ['bufferutil', 'utf-8-validate'] } },
});
