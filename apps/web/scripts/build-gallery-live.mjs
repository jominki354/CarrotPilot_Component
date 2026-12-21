// The mirror shares Web's installed Solid toolchain. Resolve through package exports,
// including the browser condition for Solid, without importing Web's application.
import { fileURLToPath } from 'node:url';
import { build, runnerImport } from 'vite';
import solid from '@solidjs/vite-plugin';

const web = fileURLToPath(new URL('../', import.meta.url));
const gallery = (name) => fileURLToPath(new URL('../../gallery/' + name, import.meta.url));
const resolve = {
  alias: ['@carrot/ui', '@carrot/ui/meta', '@carrot/ui/styles.css'].map((id) => ({
    find: new RegExp('^' + id.replaceAll('.', '\\.') + '$'),
    replacement: fileURLToPath(import.meta.resolve(id)),
  })),
  dedupe: ['solid-js', '@solidjs/web'],
};
const config = () => ({ root: web, configFile: false, resolve, plugins: [solid()], logLevel: 'warn' });

export async function buildGalleryLive() {
  const { module: { examples, UI_COMPONENT_META, ui } } =
    await runnerImport(gallery('examples.tsx'), config());
  // TabPanel(s) are parts of Tabs and share its metadata.
  const publicNames = Object.entries(ui).filter(([key]) => key.endsWith('Meta')).map(([, meta]) => meta.name);
  const bySlug = new Map();
  const names = new Set();
  for (const entry of UI_COMPONENT_META) {
    const { slug, name, status, summary, tokens } = entry;
    if (!/^[a-z][a-z0-9-]*$/.test(slug) || bySlug.has(slug) || names.has(name) ||
        typeof ui[name] !== 'function' || !publicNames.includes(name) || !['alpha', 'ready', 'deprecated'].includes(status) ||
        !summary.trim() || !tokens.length || typeof examples[name]?.render !== 'function' || !examples[name].api) {
      throw new Error('Invalid or duplicate @carrot/ui metadata or missing live example: ' + name);
    }
    names.add(name);
    bySlug.set(slug, { ...entry, api: examples[name].api });
  }
  for (const key of [...Object.keys(examples), ...publicNames]) {
    if (!names.has(key)) throw new Error('Missing @carrot/ui metadata for ' + key);
  }

  await build({
    ...config(), publicDir: false, base: './',
    build: {
      target: 'es2022', outDir: gallery('dist'), emptyOutDir: false,
      lib: { entry: gallery('mount.tsx'), formats: ['es'], fileName: () => 'examples.js', cssFileName: 'examples' },
    },
  });
  return bySlug;
}
