/* Skylab · tools/build.mjs — copies the flat site into dist/ and minifies JS/CSS in place.
   Scripts are minified individually (never bundled) so the classic-script global scope and
   load order stay intact. Deploy dist/ with Cloudflare Pages (build: npm run build, output: dist). */
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const OUT = join(ROOT, 'dist');
const SKIP = new Set(['.git', '.github', '.workbuddy-ai', '.kilo', 'node_modules', 'dist', 'tools', 'docs', 'features', 'PYTHON', 'cloudflare', 'supabase', 'screenshots', 'rust', 'ml', 'package.json', 'package-lock.json']);
const SKIP_FILES = new Set(['README.md', 'SETUP.md', 'SETUP-EMAIL.md', 'SECURITY.md', 'VERSIONS.md', 'LICENSE', 'force_push.txt']);
const MAX_ASSET_BYTES = 25 * 1024 * 1024; // Cloudflare Pages hard limit per file

async function walk(dir, out = []) {
  for (const name of await readdir(dir)) {
    if (name.startsWith('.')) continue;
    const full = join(dir, name);
    const rel = relative(ROOT, full).replace(/\\/g, '/');
    if (SKIP.has(name) || SKIP_FILES.has(rel)) continue;
    const s = await stat(full);
    if (s.isDirectory()) await walk(full, out);
    else out.push(full);
  }
  return out;
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
const files = await walk(ROOT);
let js = 0, css = 0, other = 0;
for (const src of files) {
  const rel = relative(ROOT, src).replace(/\\/g, '/');
  const dest = join(OUT, rel);
  await mkdir(join(dest, '..'), { recursive: true });
  const ext = extname(src).toLowerCase();
  if (ext === '.js' && !rel.endsWith('.min.js') && !rel.startsWith('js/vendor/')) {
    const code = await readFile(src, 'utf8');
    const res = await transform(code, { loader: 'js', minify: true, target: 'es2020', legalComments: 'none' });
    await writeFile(dest, res.code);
    js++;
  } else if (ext === '.css') {
    const code = await readFile(src, 'utf8');
    const res = await transform(code, { loader: 'css', minify: true, target: 'es2020', legalComments: 'none' });
    await writeFile(dest, res.code);
    css++;
  } else {
    const size = (await stat(src)).size;
    if (size > MAX_ASSET_BYTES) {
      throw new Error(`[build] ${rel} is ${(size / 1048576).toFixed(1)} MiB — Cloudflare Pages only supports files up to 25 MiB. Add its directory to SKIP in tools/build.mjs.`);
    }
    await cp(src, dest);
    other++;
  }
}
console.log(`[build] dist/ ready · ${js} JS + ${css} CSS minified · ${other} files copied`);
