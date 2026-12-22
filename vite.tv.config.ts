import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config';

const baseChunks = (base.build!.rollupOptions!.output as { manualChunks(id: string): string | undefined }).manualChunks;

// The TV app: a second build of the same code base, served at /tv/.
// chrome68 is LG webOS 5 (2020), the oldest engine supported; Samsung 2020 is 69.
export default mergeConfig(
  base,
  defineConfig({
    root: 'src/tv',
    base: '/tv/',
    publicDir: '../../public',
    build: {
      target: 'chrome68',
      cssTarget: 'chrome68',
      outDir: '../../dist/tv',
      emptyOutDir: true,
      copyPublicDir: false,
      // polyfills get their own chunk so they run before any library code
      rollupOptions: { output: { manualChunks: (id: string) => (id.includes('node_modules/core-js') ? 'polyfills' : baseChunks(id)) } },
    },
  }),
);
