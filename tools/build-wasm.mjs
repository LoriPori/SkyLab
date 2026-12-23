/* Skylab · tools/build-wasm.mjs — builds rust/nowcast + rust/wind and copies the .wasm files into js/.
   Usage: npm run build:wasm   (needs: Rust + `rustup target add wasm32-unknown-unknown`)
   The generated js/*_wasm.wasm are committed, so a normal `npm run build` / deploy does
   NOT need the Rust toolchain. */
import { execFileSync } from 'node:child_process';
import { copyFileSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const CRATES = [
  { dir: 'nowcast', lib: 'skylab_nowcast', out: 'nowcast_wasm.wasm' },
  { dir: 'wind', lib: 'skylab_wind', out: 'wind_wasm.wasm' },
];

for (const { dir, lib, out } of CRATES) {
  const crate = join(ROOT, 'rust', dir);
  const built = join(crate, 'target', 'wasm32-unknown-unknown', 'release', `${lib}.wasm`);
  const dest = join(ROOT, 'js', out);
  console.log(`[wasm] ${dir}: cargo build --release --target wasm32-unknown-unknown`);
  execFileSync(process.env.CARGO || 'cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown'], {
    cwd: crate,
    stdio: 'inherit',
  });
  copyFileSync(built, dest);
  const raw = statSync(dest).size;
  const gz = gzipSync(readFileSync(dest)).length;
  console.log(`[wasm] js/${out} · ${(raw / 1024).toFixed(1)} KB raw · ${(gz / 1024).toFixed(1)} KB gzip`);
}
