import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import solidPlugin from '@solidjs/vite-plugin';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const playgroundDir = path.resolve(rootDir, '../..');

export default defineConfig({
  // Relative base + hash history: the built app can be served from any static
  // subpath (/apps/web/dist/) without server rewrites or absolute asset paths.
  base: './',
  plugins: [solidPlugin()],
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(rootDir, 'src') },
      {
        find: '@carrot/tokens/tokens.css',
        replacement: path.resolve(playgroundDir, 'packages/tokens/dist/tokens.css'),
      },
      { find: '@carrot/brand', replacement: path.resolve(playgroundDir, 'packages/brand') },
      {
        find: '@carrot/ui/styles.css',
        replacement: path.resolve(playgroundDir, 'packages/ui/src/styles.css'),
      },
      {
        find: '@carrot/ui/meta',
        replacement: path.resolve(playgroundDir, 'packages/ui/src/meta.ts'),
      },
      {
        find: /^@carrot\/ui$/,
        replacement: path.resolve(playgroundDir, 'packages/ui/src/index.ts'),
      },
    ],
  },
  server: {
    host: '127.0.0.1',
    port: 5180,
    strictPort: true,
    fs: { allow: [playgroundDir] },
  },
  preview: {
    host: '127.0.0.1',
    port: 5181,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    // Large generated data changes less often than the UI. Cache it separately.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'settings-catalog', test: /settings-catalog[\\/]generated[\\/]/ }],
        },
      },
    },
  },
});
