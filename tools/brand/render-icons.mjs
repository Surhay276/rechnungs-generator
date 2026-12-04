// Rendert die App-Icons aus den SVG-Vorlagen in assets/brand/ zu PNG.
// Aufruf aus dem Repo-Wurzelordner: node tools/brand/render-icons.mjs
// Braucht Playwright (Chromium). Vorher tools/brand/build-logo.py ausführen.
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const brand = (f) => resolve(root, 'assets/brand', f);

// [Quelle, Ziel, Kantenlänge]
const jobs = [
  ['icon-512.svg', 'icon-192.png', 192],
  ['icon-512.svg', 'icon-512.png', 512],
  ['icon-maskable-512.svg', 'icon-maskable-192.png', 192],
  ['icon-maskable-512.svg', 'icon-maskable-512.png', 512],
  // Apple setzt selbst runde Ecken, daher die randlose Variante
  ['icon-maskable-512.svg', 'apple-touch-icon-180.png', 180],
  ['saldwell-mark-light.svg', 'favicon-32.png', 32],
  ['saldwell-mark-light.svg', 'favicon-48.png', 48],
];

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [src, out, size] of jobs) {
  const svg = readFileSync(brand(src), 'utf8').replace(/width="[^"]+" height="[^"]+"/, `width="${size}" height="${size}"`);
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${svg}</body></html>`);
  await page.locator('svg').screenshot({ path: brand(out), omitBackground: true });
  console.log(`${out} (${size} px)`);
}
await browser.close();
