// Browser-Tests für den E-Rechnungs-Leser (Playwright, Chromium).
// Start: node --test tools/tests/reader.browser.test.mjs
// Die Seiten laufen unter https://saldwell.test/ mit der CSP aus .htaccess.
// Ohne Playwright werden die Tests übersprungen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);

let chromium = null;
for (const p of ['playwright', '/opt/node-tools/node_modules/playwright']) {
  try { ({ chromium } = require(p)); break; } catch { /* nächster Pfad */ }
}
const skip = chromium ? false : 'Playwright nicht installiert';

const htaccess = fs.readFileSync(path.join(ROOT, '.htaccess'), 'utf8');
const CSP = (htaccess.match(/Content-Security-Policy "([^"]+)"/) || [])[1];
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2',
  '.xml': 'application/xml', '.pdf': 'application/pdf', '.json': 'application/json', '.ico': 'image/x-icon',
};
const BASE = 'https://saldwell.test';
const WIDTHS = [280, 320, 360, 390, 717, 820, 1180, 1280, 1920];
const PAGES = [
  { lang: 'de', url: '/de/e-rechnung-lesen/', ok: /Gültig/ },
  { lang: 'en', url: '/e-invoice-viewer/', ok: /Valid/ },
  { lang: 'tr', url: '/tr/e-fatura-goruntule/', ok: /geçerli/i },
];

async function route(ctx) {
  await ctx.route(`${BASE}/**`, async (r) => {
    let p = decodeURIComponent(new URL(r.request().url()).pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.fulfill({ status: 404, body: 'not found' });
    const ext = path.extname(f);
    const headers = { 'content-type': TYPES[ext] || 'application/octet-stream' };
    if (ext === '.html') headers['content-security-policy'] = CSP;
    return r.fulfill({ status: 200, headers, body: fs.readFileSync(f) });
  });
}

async function open(browser, url, { width = 1280, dark = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true });
  await route(ctx);
  if (dark) await ctx.addInitScript(() => { try { localStorage.setItem('saldwell-theme', 'dark'); } catch { /* egal */ } });
  const page = await ctx.newPage();
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (q) => { if (!q.url().startsWith(BASE)) problems.push(`extern: ${q.url()}`); });
  await page.goto(BASE + url);
  return { ctx, page, problems };
}

/** Kleines PDF ohne eingebettete Dateien. */
function plainPdf() {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>'];
  let out = '%PDF-1.7\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

test('Leser im Browser', { skip, timeout: 240000 }, async (t) => {
  assert.ok(CSP, 'CSP in .htaccess gefunden');
  const browser = await chromium.launch();
  t.after(() => browser.close());

  for (const pg of PAGES) {
    await t.test(`${pg.lang}: Beispieldateien, Upload, Fehler, Bericht`, async () => {
      const { ctx, page, problems } = await open(browser, pg.url);
      assert.equal(await page.locator('h1').count(), 1);
      assert.equal(await page.getAttribute('html', 'lang'), pg.lang);

      // Beispieldateien nacheinander öffnen (statt drei Beispiel-Knöpfen gibt es seit 05.12.2026 nur einen dezenten Link, siehe unten)
      const SAMPLE = { ubl: 'muster-xrechnung-ubl.xml', cii: 'muster-xrechnung-cii.xml', pdf: 'muster-zugferd.pdf' };
      for (const s of ['ubl', 'cii', 'pdf']) {
        await page.setInputFiles('[data-file]', path.join(ROOT, 'assets/samples', SAMPLE[s]));
        await page.waitForSelector('.rd-status', { timeout: 15000 });
        // Der Verlauf erscheint ab zwei Dateien
        const n = ['ubl', 'cii', 'pdf'].indexOf(s) + 1;
        if (n > 1) await page.waitForFunction((k) => document.querySelectorAll('.rd-hist-btn').length >= k, n);
        assert.match(await page.textContent('.rd-status-title'), pg.ok, `Beispiel ${s}`);
        assert.ok(await page.locator('.rd-doc table').count() > 0, 'Positionen sichtbar');
      }

      // Upload mehrerer Dateien über das Dateifeld
      await page.setInputFiles('[data-file]', [
        { name: 'muster-zugferd.pdf', mimeType: 'application/pdf', buffer: fs.readFileSync(path.join(ROOT, 'assets/samples/muster-zugferd.pdf')) },
        { name: 'leer.pdf', mimeType: 'application/pdf', buffer: plainPdf() },
        { name: 'kaputt.xml', mimeType: 'application/xml', buffer: Buffer.from('<Invoice><a></Invoice>') },
      ]);
      await page.waitForFunction(() => document.querySelectorAll('.rd-hist-btn').length >= 6);
      await page.waitForSelector('.rd-fail');
      assert.ok((await page.textContent('.rd-fail')).length > 10, 'Fehlermeldung sichtbar');

      // Verlauf: leeres PDF öffnen
      await page.locator('.rd-hist-btn', { hasText: 'leer.pdf' }).click();
      await page.waitForFunction(() => document.querySelector('.rd-fail')?.textContent.length > 0);
      // Verlauf: ZUGFeRD wieder öffnen und Bericht laden
      await page.locator('.rd-hist-btn', { hasText: 'muster-zugferd.pdf' }).first().click();
      await page.waitForSelector('[data-action="report-txt"]');
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action="report-txt"]')]);
      const txt = fs.readFileSync(await dl.path(), 'utf8');
      assert.match(txt, /RE-2026-0043/);
      assert.match(txt, /KoSIT/);
      // Einfache Übersicht: das Wichtigste sichtbar, Details eingeklappt
      assert.match(await page.textContent('.rd-summary'), /RE-2026-0043/);
      assert.equal(await page.locator('.rd-more').getAttribute('open'), null);
      assert.equal(await page.locator('.rd-doc').isVisible(), false);
      await page.click('.rd-more > summary');
      assert.equal(await page.locator('.rd-doc').isVisible(), true);

      assert.deepEqual(problems, []);
      await ctx.close();
    });
  }

  for (const pg of PAGES) {
    await t.test(`${pg.lang}: Beispiel-Link, Weg weiter nach Ergebnis und Fehler, Verlauf übersteht Neuladen`, async () => {
      const { ctx, page, problems } = await open(browser, pg.url);
      // Dezenter Beispiel-Link lädt die ZUGFeRD-Musterdatei
      await page.click('[data-sample="pdf"]');
      await page.waitForSelector('.rd-status');
      assert.match(await page.textContent('.rd-status-title'), pg.ok);
      // Nach dem Ergebnis: eigene E-Rechnung schreiben, Registrierung mit Sprache
      assert.equal(await page.getAttribute('.rd-write', 'href'), `https://app.saldwell.com/konto/registrieren.html?lang=${pg.lang}`);
      // Fehlerkarte mit Ratgeber und Kontakt
      await page.setInputFiles('[data-file]', { name: 'kaputt.xml', mimeType: 'application/xml', buffer: Buffer.from('<Invoice><a></Invoice>') });
      await page.waitForSelector('.rd-fail .rd-error-help');
      const hrefs = await page.$$eval('.rd-error-help a', (as) => as.map((a) => a.getAttribute('href')));
      assert.equal(hrefs.length, 2);
      assert.match(hrefs[0], /xrechnung/);
      assert.match(hrefs[1], /kontakt|contact|iletisim/);
      // Verlauf im sessionStorage: nur Name, Art, Ergebnis
      const roh = JSON.parse(await page.evaluate(() => sessionStorage.getItem('saldwell-reader-verlauf')));
      assert.deepEqual(roh, [{ name: 'kaputt.xml', kind: 'xml', status: 'error' }, { name: 'muster-zugferd.pdf', kind: 'pdf', status: 'ok' }]);
      await page.reload();
      await page.waitForSelector('.rd-hist-past');
      assert.equal(await page.locator('.rd-hist-past').count(), 2);
      assert.ok(await page.locator('.rd-hist-note').isVisible());
      assert.equal(await page.locator('[data-output]').isHidden(), true);
      // Liste leeren löscht auch den Speicher
      await page.click('[data-clear]');
      assert.equal(await page.evaluate(() => sessionStorage.getItem('saldwell-reader-verlauf')), null);
      assert.equal(await page.locator('[data-history]').isHidden(), true);
      assert.deepEqual(problems, []);
      await ctx.close();
    });
  }

  await t.test('Tastatur: Dateiauswahl über Fokus und Enter erreichbar', async () => {
    const { ctx, page, problems } = await open(browser, '/de/e-rechnung-lesen/');
    await page.bringToFront();
    await page.focus('[data-pick]');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Enter')]);
    await chooser.setFiles(path.join(ROOT, 'assets/samples/muster-xrechnung-cii.xml'));
    await page.waitForSelector('.rd-status');
    assert.match(await page.textContent('.rd-status-title'), /Gültig/);
    assert.deepEqual(problems, []);
    await ctx.close();
  });

  for (const dark of [false, true]) {
    await t.test(`Breiten ohne waagerechtes Scrollen (${dark ? 'dunkel' : 'hell'})`, async () => {
      for (const pg of PAGES) {
        for (const width of WIDTHS) {
          const { ctx, page, problems } = await open(browser, pg.url, { width, dark });
          if (dark) assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
          await page.setInputFiles('[data-file]', path.join(ROOT, 'assets/samples/muster-xrechnung-ubl.xml'));
          await page.waitForSelector('.rd-status');
          const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
          assert.ok(sw <= iw, `${pg.url} ${width}px: scrollWidth ${sw} > ${iw}`);
          assert.deepEqual(problems, [], `${pg.url} ${width}px`);
          await ctx.close();
        }
      }
    });
  }
});
