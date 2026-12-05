// Umzugsseite /app/: Sprache, Links in die Konto-App, Texte. Aufruf: node --test tools/tests/umzug.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { waehleSprache, mitHerkunft, beschreibe, SPRACHEN } from '../../app/js/umzug-logik.js';
import { TEXTE } from '../../app/js/umzug-texte.js';

const root = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');

const FAELLE = [
  [{ host: 'saldwell.de' }, 'de'],
  [{ host: 'www.saldwell.de', browser: 'en-US' }, 'de'],
  [{ host: 'saldwell.com' }, 'en'],
  [{ host: 'saldwell.com', browser: 'de-DE' }, 'en'],
  [{ host: 'saldwell.com', browser: 'tr-TR' }, 'tr'],
  [{ host: 'saldwell.com', browser: 'tr' }, 'tr'],
  [{ host: 'saldwell.com', browser: 'trk' }, 'en'],
  [{ host: 'saldwell.de', browser: 'tr-TR' }, 'tr'],
  [{ host: 'saldwell.com', gemerkt: 'de', browser: 'tr-TR' }, 'de'],
  [{ host: 'saldwell.de', suche: '?lang=en', gemerkt: 'de' }, 'en'],
  [{ host: 'saldwell.com', suche: '?lang=xx' }, 'en'],
  [{ host: 'localhost' }, 'de'],
  [{ host: 'evilsaldwell.com' }, 'de'],
];

test('Sprache: ?lang, gemerkte Sprache, türkischer Browser, Domain', () => {
  for (const [eingabe, soll] of FAELLE) assert.equal(waehleSprache(eingabe), soll, JSON.stringify(eingabe));
});

test('sofort.js: gleiche Sprachregel und Weiterleitung mit ?lang=..&von=altapp', () => {
  const code = read('app/js/sofort.js');
  for (const [e, soll] of FAELLE) {
    let ziel = null;
    const ls = new Map([['rechnungen:v3', JSON.stringify({ settings: {}, invoices: [] })]]);
    if (e.gemerkt) ls.set('saldwell:app-lang', e.gemerkt);
    const html = { lang: '', classList: { add() {} } };
    // sofort.js liest Ort, Browser und Speicher über window (Stand aus rechnungs-generator/umzug)
    const location = { search: e.suche || '', hostname: e.host, replace: (u) => { ziel = u; } };
    const navigator = { language: e.browser || '' };
    const ctx = {
      URL, URLSearchParams, location, navigator,
      document: { documentElement: html, querySelector: () => ({ content: 'https://app.saldwell.com' }) },
      window: { location, navigator, localStorage: { getItem: (k) => (ls.has(k) ? ls.get(k) : null) } },
    };
    vm.runInNewContext(code, ctx);
    assert.equal(html.lang, soll, JSON.stringify(e));
    assert.equal(ziel, `https://app.saldwell.com/konto/registrieren.html?lang=${soll}&von=altapp`);
  }
});

test('mitHerkunft baut Links in die Konto-App', () => {
  assert.equal(mitHerkunft('https://app.saldwell.com/konto/registrieren.html', 'tr', 'umzug'), 'https://app.saldwell.com/konto/registrieren.html?lang=tr&von=umzug');
});

test('Texte: alle Sprachen haben dieselben Schlüssel, jedes data-t im HTML hat einen Text, Sie-Form', () => {
  const html = read('app/index.html');
  const keys = Object.keys(TEXTE.de).sort();
  for (const l of SPRACHEN) assert.deepEqual(Object.keys(TEXTE[l]).sort(), keys, l);
  for (const [, k] of html.matchAll(/data-(?:t|href)="([^"]+)"/g)) assert.ok(TEXTE.de[k], k);
  const alles = `${html}\n${JSON.stringify(TEXTE)}`;
  assert.doesNotMatch(alles, /\b(du|dein|deine|deinen|deiner|dir|dich)\b/i, 'Website siezt');
  assert.doesNotMatch(alles, /[–—]/, 'keine Gedankenstriche');
  assert.match(html, /registrieren\.html\?lang=de&amp;von=umzug/);
  assert.match(html, /<dialog id="ohne-sicherung"/);
  assert.doesNotMatch(read('app/js/umzug.js'), /confirm\(|innerHTML/);
});

test('beschreibe: drei Sprachen', () => {
  const z = { rechnungen: 3, erstellt: 2, entwuerfe: 1, kunden: 1, firma: true };
  assert.equal(beschreibe(z), '3 Rechnungen (2 abgeschlossen, 1 Entwurf) und 1 Kunde sowie Ihre Firmendaten');
  assert.equal(beschreibe(z, 'en'), '3 invoices (2 finalised, 1 draft) and 1 customer as well as your business details');
  assert.equal(beschreibe(z, 'tr'), '3 fatura (2 tamamlanmış, 1 taslak) ve 1 müşteri ile firma bilgileriniz');
  assert.equal(beschreibe({ rechnungen: 0, kunden: 0, firma: true }, 'en'), 'your business details');
});

// ---------- Browser (Playwright): Sprache, Weiterleitung, Rückfrage ----------
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
let chromium = null;
for (const p of ['playwright', '/opt/node-tools/node_modules/playwright']) {
  try { ({ chromium } = require(p)); break; } catch { /* nächster Pfad */ }
}
const APP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../app');
const TYP = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const STAND = JSON.stringify({ settings: { company: { name: 'Muster GmbH' } }, customers: [{ name: 'Kunde A' }], invoices: [{ status: 'erstellt', number: 'RE-1', items: [] }] });

async function oeffne(browser, host, { daten = false, locale = 'de-DE', width = 1280 } = {}) {
  const ctx = await browser.newContext({ locale, viewport: { width, height: 900 }, acceptDownloads: true });
  await ctx.route('https://app.saldwell.com/**', (r) => r.fulfill({ status: 200, headers: { 'content-type': 'text/html' }, body: '<!doctype html><title>Konto</title>' }));
  await ctx.route(`https://${host}/app/**`, (r) => {
    let p = new URL(r.request().url()).pathname.replace(/^\/app\//, '');
    if (!p) p = 'index.html';
    const f = path.join(APP_DIR, p);
    try { return r.fulfill({ status: 200, headers: { 'content-type': TYP[path.extname(f)] || 'application/octet-stream' }, body: readFileSync(f) }); } catch { return r.fulfill({ status: 404, body: '' }); }
  });
  if (daten) await ctx.addInitScript((s) => { if (location.hostname !== 'app.saldwell.com') localStorage.setItem('rechnungen:v3', s); }, STAND);
  const page = await ctx.newPage();
  const fehler = [];
  page.on('pageerror', (e) => fehler.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') fehler.push(m.text()); });
  await page.goto(`https://${host}/app/`);
  return { ctx, page, fehler };
}

test('Browser: Umzugsseite', { skip: chromium ? false : 'Playwright nicht installiert', timeout: 120000 }, async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());

  await t.test('ohne Daten: sofort weiter mit Sprache und von=altapp', async () => {
    const { ctx, page } = await oeffne(browser, 'saldwell.com', { locale: 'tr-TR' });
    await page.waitForURL(/app\.saldwell\.com/);
    assert.equal(page.url(), 'https://app.saldwell.com/konto/registrieren.html?lang=tr&von=altapp');
    await ctx.close();
  });

  await t.test('mit Daten auf saldwell.com: Englisch, Links mit von=umzug', async () => {
    const { ctx, page, fehler } = await oeffne(browser, 'saldwell.com', { daten: true });
    await page.waitForSelector('#mit-daten:not([hidden])');
    assert.equal(await page.getAttribute('html', 'lang'), 'en');
    assert.equal(await page.textContent('#titel-mit'), 'Back up your invoices');
    assert.match(await page.textContent('#gefunden'), /1 invoice/);
    assert.equal(await page.getAttribute('#schritt-konto [data-ziel="registrieren"]', 'href'), 'https://app.saldwell.com/konto/registrieren.html?lang=en&von=umzug');
    assert.equal(await page.getAttribute('.u-fuss a[data-href="datenschutzUrl"]', 'href'), 'https://saldwell.com/privacy/');
    assert.deepEqual(fehler, []);
    await ctx.close();
  });

  for (const width of [390, 1280]) {
    await t.test(`mit Daten auf saldwell.de (${width}px): Rückfrage vor „weiter“ ohne Sicherung`, async () => {
      const { ctx, page, fehler } = await oeffne(browser, 'saldwell.de', { daten: true, width });
      await page.waitForSelector('#mit-daten:not([hidden])');
      assert.equal(await page.getAttribute('html', 'lang'), 'de');
      assert.equal(await page.textContent('#titel-mit'), 'Ihre Rechnungen sichern');
      // Weiter ohne Sicherung: Dialog statt Navigation
      await page.click('#schritt-konto [data-ziel="registrieren"]');
      assert.ok(await page.locator('#ohne-sicherung').isVisible());
      assert.equal(page.url(), 'https://saldwell.de/app/');
      const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
      assert.ok(sw <= iw, `scrollWidth ${sw} > ${iw}`);
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `umzug-dialog-${width}.png`) });
      // „Jetzt sichern“ lädt die Sicherung und schließt den Dialog
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#dialog-sichern')]);
      assert.match(dl.suggestedFilename(), /\.json$/);
      assert.equal(await page.locator('#ohne-sicherung').isVisible(), false);
      // Danach ohne Rückfrage weiter
      await Promise.all([page.waitForURL(/app\.saldwell\.com/), page.click('#schritt-konto [data-ziel="registrieren"]')]);
      assert.equal(page.url(), 'https://app.saldwell.com/konto/registrieren.html?lang=de&von=umzug');
      assert.deepEqual(fehler, []);
      await ctx.close();
    });
  }
});
