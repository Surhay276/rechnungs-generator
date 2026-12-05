// Tests für den Ratgeber (DE, EN, TR) und die Rechtsseiten.
// Aufruf aus dem Repo-Stamm:  node --test tools/tests/ratgeber.test.mjs
// Optional Screenshots: SHOTS=/pfad/zum/ordner node --test tools/tests/ratgeber.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ORIGIN = 'https://saldwell.test';
const SHOTS = process.env.SHOTS || '';
const CSP = (readFileSync(join(ROOT, '.htaccess'), 'utf8').match(/Content-Security-Policy "([^"]+)"/) || [])[1];

const PAGES = [
  '/de/ratgeber/', '/de/ratgeber/e-rechnungspflicht/', '/de/ratgeber/xrechnung-zugferd/', '/de/ratgeber/e-rechnung-empfangen/',
  '/de/ratgeber/pflichtangaben-rechnung/', '/de/ratgeber/kleinunternehmer/', '/de/ratgeber/gobd/',
  '/guide/', '/guide/e-invoicing-mandate/', '/guide/xrechnung-vs-zugferd/', '/guide/receiving-e-invoices/',
  '/guide/mandatory-invoice-details/', '/guide/small-business-scheme/', '/guide/gobd/',
  '/tr/rehber/', '/tr/rehber/e-fatura-zorunlulugu/', '/tr/rehber/xrechnung-zugferd-farki/', '/tr/rehber/e-fatura-alma/',
  '/tr/rehber/faturada-zorunlu-bilgiler/', '/tr/rehber/kucuk-isletme/', '/tr/rehber/gobd/',
];
const LEGAL = ['/datenschutz.html', '/impressum.html'];
const WIDTHS = [280, 320, 360, 390, 717, 820, 1180, 1280, 1920];
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json' };

function fileFor(pathname) {
  let p = decodeURIComponent(pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = join(ROOT, p);
  return existsSync(f) && statSync(f).isFile() ? f : null;
}

async function serve(context) {
  await context.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    const f = fileFor(url.pathname);
    if (!f) return route.fulfill({ status: 404, body: 'not found' });
    const type = TYPES[extname(f)] || 'application/octet-stream';
    const headers = { 'content-type': type };
    if (type.startsWith('text/html') && CSP) headers['content-security-policy'] = CSP;
    return route.fulfill({ status: 200, headers, body: readFileSync(f) });
  });
}

test('statische Prüfungen: Titel, Beschreibung, eine h1, JSON-LD, keine Gedankenstriche, interne Links', () => {
  for (const p of [...PAGES, ...LEGAL]) {
    const f = fileFor(p);
    assert.ok(f, `Datei fehlt: ${p}`);
    const html = readFileSync(f, 'utf8');
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${p}: genau eine h1`);
    assert.doesNotMatch(html, /\sstyle=|<style|\son[a-z]+=/i, `${p}: Inline-Style oder Handler`);
    assert.doesNotMatch(html, /[–—]/, `${p}: Gedankenstrich`);
    const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
    for (const [, attrs, body] of scripts) {
      if (/application\/ld\+json/.test(attrs)) JSON.parse(body);
      else assert.equal(body.trim(), '', `${p}: Inline-Skript`);
    }
    if (PAGES.includes(p)) {
      const title = html.match(/<title>([^<]+)<\/title>/)[1];
      const desc = html.match(/<meta name="description" content="([^"]+)"/)[1];
      assert.ok(title.length <= 70, `${p}: Titel zu lang (${title.length})`);
      assert.ok(desc.length >= 70 && desc.length <= 170, `${p}: Beschreibung ${desc.length} Zeichen`);
      assert.match(html, /<link rel="canonical" href="https:\/\/saldwell\.(com|de)\//);
      assert.match(html, /hreflang="x-default"/);
      for (const [, href] of html.matchAll(/href="(\/(?:de\/ratgeber|guide|tr\/rehber)\/[^"#]*)/g)) {
        assert.ok(fileFor(href), `${p}: Link ins Leere ${href}`);
      }
    }
  }
});

test('Nächster Schritt: Empfang führt zum Leser, Pflichtangaben/Formate/Pflicht zur App, App-Links mit ?lang=', () => {
  const NEXT = {
    '/de/ratgeber/e-rechnung-empfangen/': '/de/e-rechnung-lesen/', '/guide/receiving-e-invoices/': '/e-invoice-viewer/', '/tr/rehber/e-fatura-alma/': '/tr/e-fatura-goruntule/',
    '/de/ratgeber/pflichtangaben-rechnung/': 'app', '/guide/mandatory-invoice-details/': 'app', '/tr/rehber/faturada-zorunlu-bilgiler/': 'app',
    '/de/ratgeber/xrechnung-zugferd/': 'app', '/guide/xrechnung-vs-zugferd/': 'app', '/tr/rehber/xrechnung-zugferd-farki/': 'app',
    '/de/ratgeber/e-rechnungspflicht/': 'app', '/guide/e-invoicing-mandate/': 'app', '/tr/rehber/e-fatura-zorunlulugu/': 'app',
  };
  for (const p of PAGES) {
    const html = readFileSync(fileFor(p), 'utf8');
    const lang = html.match(/<html lang="(\w+)"/)[1];
    const m = html.match(/<p class="g-next"><a class="btn btn-primary" href="([^"]+)">/);
    const soll = NEXT[p];
    if (!soll) { assert.equal(m, null, p); continue; }
    assert.ok(m, `${p}: nächster Schritt fehlt`);
    assert.equal(m[1], soll === 'app' ? `https://app.saldwell.com/konto/registrieren.html?lang=${lang}` : soll, p);
    // Abschluss führt mit Sprache in die App
    assert.match(html, new RegExp(`<a class="btn btn-light btn-lg" href="https://app\\.saldwell\\.com/konto/registrieren\\.html\\?lang=${lang}">`), p);
  }
});

test('Übersetzungen: jeder Artikel hat DE, EN und TR, hreflang und Sprachumschalter gegenseitig', () => {
  const articles = PAGES.filter((p) => !/^\/(?:de\/ratgeber|guide|tr\/rehber)\/$/.test(p));
  const abs = (p) => (p.startsWith('/de/') ? 'https://saldwell.de' + p.slice(3) : 'https://saldwell.com' + p);
  for (const p of articles) {
    const html = readFileSync(fileFor(p), 'utf8');
    const alts = Object.fromEntries([...html.matchAll(/<link rel="alternate" hreflang="(de|en|tr)" href="([^"]+)">/g)].map((m) => [m[1], m[2]]));
    assert.deepEqual(Object.keys(alts).sort(), ['de', 'en', 'tr'], `${p}: hreflang unvollständig`);
    assert.ok(Object.values(alts).includes(abs(p)), `${p}: verweist nicht auf sich selbst`);
    for (const [code, href] of Object.entries(alts)) {
      const menu = html.match(new RegExp(`<a href="([^"]+)" hreflang="${code}" lang="${code}"`))[1];
      assert.equal(menu, href, `${p}: Sprachumschalter ${code}`);
      const other = readFileSync(fileFor(new URL(href).pathname.replace(/^(?!\/(?:guide|tr)\/)/, '/de')), 'utf8');
      assert.match(other, new RegExp(`hreflang="${p.startsWith('/de/') ? 'de' : p.startsWith('/tr/') ? 'tr' : 'en'}" href="${abs(p)}"`), `${href}: kein Rückverweis auf ${p}`);
    }
  }
});

test('Browser: alle Breiten, hell und dunkel, ohne Fehler, CSP-Verletzung oder Querscrollen', { timeout: 600000 }, async () => {
  const browser = await chromium.launch();
  const problems = [];
  try {
    for (const theme of ['light', 'dark']) {
      for (const width of WIDTHS) {
        const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
        await serve(context);
        if (theme === 'dark') await context.addInitScript(() => { try { localStorage.setItem('saldwell-theme', 'dark'); } catch (e) { /* egal */ } });
        const page = await context.newPage();
        const errs = [];
        page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
        page.on('pageerror', (e) => errs.push(String(e)));
        for (const p of [...PAGES, ...LEGAL]) {
          errs.length = 0;
          await page.goto(ORIGIN + p, { waitUntil: 'load' });
          const r = await page.evaluate(() => {
            const de = document.documentElement;
            const wide = [...document.querySelectorAll('main *')].filter((el) => {
              const b = el.getBoundingClientRect();
              return b.width > 0 && (b.right > innerWidth + 1 || b.left < -1) && getComputedStyle(el).position !== 'absolute';
            }).slice(0, 3).map((el) => el.tagName + '.' + el.className);
            return { sw: de.scrollWidth, iw: innerWidth, dark: de.getAttribute('data-theme') === 'dark', wide };
          });
          if (r.sw > r.iw) problems.push(`${theme} ${width}px ${p}: scrollWidth ${r.sw} > ${r.iw} ${r.wide.join(' ')}`);
          if (r.dark !== (theme === 'dark')) problems.push(`${theme} ${width}px ${p}: Theme falsch`);
          if (errs.length) problems.push(`${theme} ${width}px ${p}: ${errs.join(' | ')}`);
          if (SHOTS && [280, 390, 1280].includes(width)) {
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({ path: join(SHOTS, `${p.replace(/\W+/g, '_')}-${width}-${theme}.png`), fullPage: true });
          }
        }
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  assert.deepEqual(problems, []);
});

test('Browser: Theme-Umschalter, Sprachumschalter und Inhaltsverzeichnis funktionieren', async () => {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
    await serve(context);
    const page = await context.newPage();
    await page.goto(ORIGIN + '/de/ratgeber/e-rechnungspflicht/');
    await page.click('[data-theme-toggle]');
    assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
    await page.click('[data-theme-toggle]');
    assert.equal(await page.getAttribute('html', 'data-theme'), null);
    await page.click('details.lang summary');
    const en = await page.getAttribute('.lang-menu a[hreflang="en"]', 'href');
    assert.equal(en, 'https://saldwell.com/guide/e-invoicing-mandate/');
    const tr = await page.getAttribute('.lang-menu a[hreflang="tr"]', 'href');
    assert.equal(tr, 'https://saldwell.com/tr/rehber/e-fatura-zorunlulugu/');
    const tocLinks = await page.$$eval('.toc a', (as) => as.map((a) => a.getAttribute('href')));
    for (const h of tocLinks) assert.ok(await page.$(h), `Anker fehlt: ${h}`);
    // Tabelle (falls vorhanden) bei 280 px gestapelt und lesbar
    await page.setViewportSize({ width: 280, height: 800 });
    if (await page.$('.data tbody tr')) {
    const display = await page.$eval('.data tbody tr', (tr) => getComputedStyle(tr).display);
    assert.equal(display, 'block');
    const label = await page.$eval('.data td', (td) => getComputedStyle(td, '::before').content);
    assert.notEqual(label, 'none');
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 280), 'kein seitliches Scrollen bei 280 px');
  } finally {
    await browser.close();
  }
});
