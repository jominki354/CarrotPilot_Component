import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import solidPlugin from '@solidjs/vite-plugin';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const playgroundDir = path.resolve(rootDir, '../..');

export default defineConfig({
  // Relative base + hash history lets the built template be served from any
  // static subpath (e.g. /apps/intro/dist/) without server rewrites.
  base: './',
  plugins: [solidPlugin()],
  resolve: {
    dedupe: ['solid-js', '@solidjs/web'],
    alias: {
      '@carrot/ui/styles.css': path.resolve(playgroundDir, 'packages/ui/src/styles.css'),
      '@carrot/ui': path.resolve(playgroundDir, 'packages/ui/src/index.ts'),
      '@': path.resolve(rootDir, 'src'),
      '@carrot/tokens/tokens.css': path.resolve(playgroundDir, 'packages/tokens/dist/tokens.css'),
      '@carrot/brand': path.resolve(playgroundDir, 'packages/brand'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5178,
    strictPort: true,
    fs: { allow: [playgroundDir] },
  },
  preview: {
    host: '127.0.0.1',
    port: 5179,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
  },
});
