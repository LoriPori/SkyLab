/* Skylab · tools/bundle.mjs — builds the minified initial bundle (skylab.min.js / skylab.min.css).
   The 17 deferred startup scripts are concatenated in load order and minified into one file;
   the 6 startup stylesheets are concatenated in cascade order and minified into one file.
   index.html references the two bundles (boot.js, paint.js and early.js stay separate because
   they must run synchronously while the page is still parsing). Run after editing any of those
   source files: npm run bundle (npm run build does it automatically). */
import { readFile, writeFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');

/* Keep in sync with the deferred <script> order in index.html (classic scripts share one global scope). */
export const JS_FILES = [
  'js/core.js',
  'js/crdt.js',
  'js/theme.js',
  'js/i18n.js',
  'js/data.js',
  'js/helpers.js',
  'js/ipma.js',
  'js/landing.js',
  'js/search.js',
  'js/globe.js',
  'js/sky-fx.js',
  'js/interactions.js',
  'js/alerts.js',
  'js/account.js',
  'js/misc.js',
  'js/mobile.js',
  'js/start.js',
];

/* Keep in sync with the <link rel="stylesheet"> order in index.html. All url()s in these files are root-relative
   (fonts/...) or data: URIs, so moving them to the site root keeps them resolving. */
export const CSS_FILES = [
  'styles.css',
  'landing.css',
  'xmas-terminal.css',
  'terminal-deck.css',
  'css/photoday.css',
  'css/footer.css',
];

async function build() {
  const parts = [];
  for (const rel of JS_FILES) {
    const code = await readFile(join(ROOT, rel), 'utf8');
    parts.push(`/* ${rel} */\n${code}`);
  }
  /* ";" between files guards against ASI hazards across file boundaries. */
  const jsSrc = parts.join('\n;\n');
  const js = await transform(jsSrc, { loader: 'js', minify: true, target: 'es2020', legalComments: 'none' });
  await writeFile(join(ROOT, 'skylab.min.js'), js.code);

  const cssParts = [];
  for (const rel of CSS_FILES) cssParts.push(await readFile(join(ROOT, rel), 'utf8'));
  const css = await transform(cssParts.join('\n'), { loader: 'css', minify: true, target: 'es2020', legalComments: 'none' });
  await writeFile(join(ROOT, 'skylab.min.css'), css.code);

  const raw = (await Promise.all([...JS_FILES, ...CSS_FILES].map(async (f) => (await stat(join(ROOT, f))).size))).reduce((a, b) => a + b, 0);
  const out = Buffer.byteLength(js.code) + Buffer.byteLength(css.code);
  const fmt = (n) => (n / 1024).toFixed(1) + ' KB';
  console.log(`[bundle] skylab.min.js ${fmt(Buffer.byteLength(js.code))} + skylab.min.css ${fmt(Buffer.byteLength(css.code))} (from ${fmt(raw)} of source)`);
}

if (process.argv[1] && relative(ROOT, process.argv[1]).replace(/\\/g, '/') === 'tools/bundle.mjs') {
  await build();
}
