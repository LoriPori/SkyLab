/* Skylab · tools/build-wasm.mjs — builds rust/nowcast + rust/wind and copies the .wasm files into js/
   (and the nowcast engine into cloudflare/ for the server-side storm tracker in the cron worker).
   Usage: npm run build:wasm   (needs: Rust + `rustup target add wasm32-unknown-unknown`)
   The generated *_wasm.wasm files are committed, so a normal `npm run build` / deploy does
   NOT need the Rust toolchain. */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const CRATES = [
  { dir: 'nowcast', lib: 'skylab_nowcast', outs: ['js/nowcast_wasm.wasm', 'cloudflare/nowcast_wasm.wasm'] },
  { dir: 'wind', lib: 'skylab_wind', outs: ['js/wind_wasm.wasm'] },
];

for (const { dir, lib, outs } of CRATES) {
  const crate = join(ROOT, 'rust', dir);
  const built = join(crate, 'target', 'wasm32-unknown-unknown', 'release', `${lib}.wasm`);
  console.log(`[wasm] ${dir}: cargo build --release --target wasm32-unknown-unknown`);
  execFileSync(process.env.CARGO || 'cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown'], {
    cwd: crate,
    stdio: 'inherit',
  });
  const raw = statSync(built).size;
  const gz = gzipSync(readFileSync(built)).length;
  for (const rel of outs) {
    const dest = join(ROOT, rel);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(built, dest);
    console.log(`[wasm] ${rel} · ${(raw / 1024).toFixed(1)} KB raw · ${(gz / 1024).toFixed(1)} KB gzip`);
  }
}
