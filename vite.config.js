import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const publicAssets = [
  'early.js',
  'js/boot.js',
  'js/nowcast_worker.js',
  'sw.js',
  'xmas.css',
  'manifest.webmanifest',
  'favicon.ico',
  'hurricane.png',
  'icon-192.png',
  'icon-512.png',
  'icon-web.png',
  'portugal-icon.png',
  'terminal.png',
  'us-icon.png',
  'robots.txt',
  'sitemap.xml',
  'facts',
  'fonts',
  'imgs'
];

function copyPublicAssets() {
  return {
    name: 'copy-skylab-public-assets',
    apply: 'build',
    closeBundle() {
      const outDir = resolve(root, 'dist');
      mkdirSync(outDir, { recursive: true });

      for (const asset of publicAssets) {
        const source = resolve(root, asset);
        if (!existsSync(source)) {
          throw new Error(`Required public asset is missing: ${asset}`);
        }
        const target = resolve(outDir, asset);
        mkdirSync(resolve(target, '..'), { recursive: true });
        cpSync(source, target, { recursive: true, force: true });
      }
    }
  };
}

export default defineConfig({
  base: './',
  build: {
    assetsInlineLimit: 0,
    outDir: 'dist',
    emptyOutDir: true
  },
  plugins: [copyPublicAssets()]
});
