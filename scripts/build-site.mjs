import { cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'site');
// Preserve relative links between the independently built demos and documentation.
const files = [
  'index.html', 'navigation/index.html', 'shared-assets',
  'apps/gallery/index.html', 'apps/gallery/resources.html', 'apps/gallery/catalog.html',
  'apps/gallery/compare.html', 'apps/gallery/components', 'apps/gallery/foundations',
  'apps/gallery/templates', 'apps/gallery/assets', 'apps/gallery/dist',
  'apps/gallery/responsive/index.html', 'apps/gallery/responsive/devices.json',
  'apps/gallery/responsive/devices.md', 'apps/gallery/responsive/responsive.js',
  'apps/gallery/responsive/responsive.css',
  'apps/intro/dist', 'apps/web/dist', 'apps/web-static', 'apps/vision-example',
  'packages/brand/assets', 'packages/brand/fonts', 'packages/brand/preview',
  'packages/brand/badge.mjs', 'packages/brand/brand.config.json',
  'packages/brand/fonts.css', 'packages/brand/badge-font.css',
  'packages/tokens/dist/tokens.css', 'packages/ui/src/styles.css',
];

await rm(output, { recursive: true, force: true });
await mkdir(output);
for (const file of files) {
  await cp(path.join(root, file), path.join(output, file), { recursive: true });
}
console.log('Gallery ready in site/');
