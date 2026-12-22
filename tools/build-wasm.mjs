/* Skylab · tools/build-wasm.mjs — builds rust/nowcast and copies the .wasm into js/.
   Usage: npm run build:wasm   (needs: Rust + `rustup target add wasm32-unknown-unknown`)
   The generated js/nowcast_wasm.wasm is committed, so a normal `npm run build` / deploy does
   NOT need the Rust toolchain. */
import { execFileSync } from 'node:child_process';
import { copyFileSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const CRATE = join(ROOT, 'rust', 'nowcast');
const BUILT = join(CRATE, 'target', 'wasm32-unknown-unknown', 'release', 'skylab_nowcast.wasm');
const OUT = join(ROOT, 'js', 'nowcast_wasm.wasm');

console.log('[wasm] cargo build --release --target wasm32-unknown-unknown');
execFileSync(process.env.CARGO || 'cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown'], {
  cwd: CRATE,
  stdio: 'inherit',
});
copyFileSync(BUILT, OUT);
const raw = statSync(OUT).size;
const gz = gzipSync(readFileSync(OUT)).length;
console.log(`[wasm] js/nowcast_wasm.wasm · ${(raw / 1024).toFixed(1)} KB raw · ${(gz / 1024).toFixed(1)} KB gzip`);
