// Tests für die Preisseite (DE, EN, TR). Aufruf: node --test tools/tests/pricing.test.mjs
// Prüft statisch (CSP-Regeln, Preise, Links, JSON-LD) und mit Playwright (Umschalter, Breiten, ohne JS).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PAGES = {
  de: { path: '/de/preise/', waitlist: '/de/warteliste/', plus: ['5,99 €', '8,99 €'], pro: ['11,99 €', '17,99 €'], save: 'bis zu 4 Monate gratis', vat: '/ Monat inkl. USt.', b2b: 'nur für Unternehmen', founder: 'Die ersten 100 bestätigten Anmeldungen auf der Warteliste', live: /Monatliche Zahlung/, one: 'Noch 99 von 100 Gründerplätzen frei.', seats: 'Noch 88 von 100 Gründerplätzen frei.' },
  en: { path: '/pricing/', waitlist: '/waitlist/', plus: ['€5.99', '€8.99'], pro: ['€11.99', '€17.99'], save: 'up to 4 months free', vat: '/ month incl. VAT', b2b: 'businesses only', founder: 'The first 100 confirmed sign-ups on the waitlist', live: /Billed monthly/, one: '99 of 100 founder spots left.', seats: '88 of 100 founder spots left.' },
  tr: { path: '/tr/fiyatlar/', waitlist: '/tr/bekleme-listesi/', plus: ['5,99 €', '8,99 €'], pro: ['11,99 €', '17,99 €'], save: '4 aya kadar bedava', vat: '/ ay, KDV dahil', b2b: 'yalnızca işletmeler için', founder: 'Bekleme listesindeki ilk 100 onaylı kayıt', live: /Aylık ödeme/, one: '100 kurucu yerinden 99 tanesi boş.', seats: '100 kurucu yerinden 88 tanesi boş.' },
};
const read = (p) => readFileSync(join(ROOT, p, 'index.html'), 'utf8');

for (const [lang, cfg] of Object.entries(PAGES)) {
  test(`${lang}: CSP-tauglich, keine Gedankenstriche, Grundangaben`, () => {
    const html = read(cfg.path);
    assert.doesNotMatch(html, /\sstyle=|<style|\son[a-z]+=/i, 'keine Inline-Styles oder Event-Handler');
    const scripts = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1]);
    for (const attrs of scripts) assert.match(attrs, /src="\/js\/|type="application\/ld\+json"/, 'nur eigene Skripte oder JSON-LD');
    assert.doesNotMatch(html, /https?:\/\/(?!saldwell\.com|saldwell\.de|app\.saldwell\.com|schema\.org|lexware\.de|sevdesk\.de|www\.sumup\.com|www\.fastbill\.com|www\.billomat\.com)[^"\s]*"/, 'keine fremden Ressourcen');
    assert.doesNotMatch(html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, ''), /[–—]/, 'keine Gedankenstriche');
    assert.match(html, new RegExp(`<html lang="${lang}">`));
    assert.equal((html.match(/<h1\b/g) || []).length, 1, 'genau eine h1');
    for (const hl of ['de', 'en', 'tr', 'x-default']) assert.match(html, new RegExp(`hreflang="${hl}"`));
    assert.match(html, /<link rel="stylesheet" href="\/css\/pages\/preise\.css\?v=\d+">/);
    assert.match(html, /<script src="\/js\/pricing\.js\?v=\d+" defer><\/script>/);
  });

  test(`${lang}: Gründerpreis-Bedingung, B2B-Hinweis, Ersparnis, Landmarken`, () => {
    const html = read(cfg.path);
    assert.ok(html.includes(`<span class="save">${cfg.save}</span>`), 'Umschalter nennt bis zu 4 Monate gratis');
    assert.ok(html.includes(`<span class="per">${cfg.vat}</span>`), 'Preise als inkl. USt. gekennzeichnet');
    assert.ok(html.indexOf('name="period" value="yearly"') < html.indexOf('name="period" value="monthly"'), 'jährlich steht vor monatlich');
    assert.ok(!html.includes('name="period-cmp"'), 'nur ein Abrechnungs-Umschalter (oben)');
    // Plan-Umschalter für schmale Bildschirme: Free, Plus, Pro, Plus vorgewählt
    assert.deepEqual([...html.matchAll(/name="cmp-plan" value="(\w+)"/g)].map((m) => m[1]), ['free', 'plus', 'pro']);
    assert.match(html, /name="cmp-plan" value="plus" checked/);
    assert.doesNotMatch(html, /class="(?:amount|cur|anchor) mono"/, 'Preise ohne mono wie auf der Startseite');
    assert.ok(!html.includes(cfg.b2b), 'kein Hinweis "nur für Unternehmen" mehr');
    assert.ok(!html.includes('pr-save-hint'), 'Spar-Satz über den Karten entfernt');
    assert.ok(!html.includes('pr-opt-label'), 'kein Zahlweise-Titel über dem Preis (nur einmal monatlich)');
    assert.ok(!html.includes('"valueAddedTaxIncluded": false'), 'JSON-LD: Preise inkl. USt.');
    assert.ok(html.includes(cfg.founder), 'Gründerpreis-Bedingung wie auf der Warteliste');
    assert.doesNotMatch(html, /ersten 100 Kunden|first 100 customers|İlk 100 müşteri/i);
    const main = html.match(/<main[\s\S]*?<\/main>/)[0];
    assert.doesNotMatch(main, /<aside\b/, 'kein aside in main');
    assert.match(html, /aria-live="polite" data-period-live/);
  });

  test(`${lang}: Preise, Wartelisten-Links und JSON-LD`, () => {
    const html = read(cfg.path);
    for (const p of [...cfg.plus, ...cfg.pro]) assert.ok(html.includes(p), `Preis ${p} vorhanden`);
    assert.ok(html.includes(`href="${cfg.waitlist}?plan=plus&amp;billing=yearly" data-waitlist data-base="${cfg.waitlist}?plan=plus"`));
    assert.ok(html.includes(`href="${cfg.waitlist}?plan=pro&amp;billing=yearly" data-waitlist data-base="${cfg.waitlist}?plan=pro"`));
    assert.ok(html.includes(`<a class="btn btn-ghost" href="https://app.saldwell.com/konto/registrieren.html?lang=${lang}&amp;plan=free">`), 'Free führt zur Registrierung mit Sprache und Plan');
    assert.doesNotMatch(html, /href="https:\/\/app\.saldwell\.com\/konto\/[^"?]*"/, 'jeder Link in die Konto-App trägt ?lang=');
    // Gründer-Box und Abschluss-Knopf folgen dem Umschalter wie die Plan-Karten
    assert.ok(html.includes(`<a class="btn btn-ghost" href="${cfg.waitlist}?plan=plus&amp;billing=yearly" data-waitlist data-base="${cfg.waitlist}?plan=plus">`), 'Gründer-Box');
    assert.ok(html.includes(`<a class="btn btn-ghost-light btn-lg" href="${cfg.waitlist}?plan=plus&amp;billing=yearly" data-waitlist data-base="${cfg.waitlist}?plan=plus">`), 'Abschluss-Knopf');
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    const product = ld.find((x) => x['@type'] === 'Product');
    const faq = ld.find((x) => x['@type'] === 'FAQPage');
    assert.deepEqual(product.offers.map((o) => o.price), ['0', '8.99', '71.99', '17.99', '143.99']);
    const shown = [...html.matchAll(/<summary>(.*?)<\/summary>/g)].map((m) => m[1]);
    assert.deepEqual(faq.mainEntity.map((q) => q.name), shown, 'FAQ-JSON-LD passt zum sichtbaren FAQ');
    for (const a of html.matchAll(/<a href="https:\/\/(?!(app\.)?saldwell)[^"]*"([^>]*)>/g)) assert.match(a[2], /rel="nofollow noopener"/);
  });
}

test('Ersparnis stimmt (rund 33 %, 35 € und 71 €)', () => {
  const save = (m, y) => ({ eur: Math.floor(m * 12 - y), pct: Math.round((1 - y / (m * 12)) * 100) });
  assert.deepEqual(save(8.99, 71.99), { eur: 35, pct: 33 });
  assert.deepEqual(save(17.99, 143.99), { eur: 71, pct: 33 });
});

// Browser-Tests nur, wenn Playwright vorhanden ist
let chromium = null;
try { chromium = createRequire(import.meta.url)('playwright').chromium; } catch { /* ohne Playwright übersprungen */ }
const csp = readFileSync(join(ROOT, '.htaccess'), 'utf8').match(/Content-Security-Policy "([^"]+)"/)[1];
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp' };

async function open(browser, path, { width = 390, js = true, count = '{"confirmed":12,"limit":100,"remaining":88}' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, javaScriptEnabled: js });
  await ctx.route('https://saldwell.test/**', (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/warteliste.php') return route.fulfill({ status: count ? 200 : 500, contentType: 'application/json', body: count || '' });
    let p = decodeURIComponent(u.pathname); if (p.endsWith('/')) p += 'index.html';
    const f = join(ROOT, p);
    if (!existsSync(f)) return route.fulfill({ status: 404, body: '' });
    const headers = { 'content-type': TYPES[extname(f)] || 'application/octet-stream' };
    if (extname(f) === '.html') headers['content-security-policy'] = csp;
    return route.fulfill({ status: 200, headers, body: readFileSync(f) });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 500/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('https://saldwell.test' + path, { waitUntil: 'networkidle' });
  return { ctx, page, errors };
}

test('Browser: Umschalter, Links, Zähler, kein Querscrollen', { skip: !chromium && 'Playwright fehlt' }, async () => {
  const browser = await chromium.launch();
  try {
    for (const [lang, cfg] of Object.entries(PAGES)) {
      const { ctx, page, errors } = await open(browser, cfg.path);
      const plus = page.locator('#plan-plus-h').locator('..');
      assert.equal(await page.getAttribute('[data-pricing]', 'data-period'), 'yearly', `${lang}: Standard jährlich`);
      assert.ok(await plus.getByText(cfg.plus[0], { exact: true }).isVisible());
      assert.ok(!(await plus.getByText(cfg.plus[1], { exact: true }).isVisible()));
      await page.locator('input[name="period"][value="monthly"]').check();
      assert.equal(await page.getAttribute('[data-pricing]', 'data-period'), 'monthly');
      assert.ok(await plus.getByText(cfg.plus[1], { exact: true }).isVisible());
      assert.match(await page.locator('.pr-hero [data-period-live]').textContent(), cfg.live, `${lang}: Preiswechsel wird angesagt`);
      assert.equal(await page.getAttribute('#plan-pro-h ~ a[data-waitlist]', 'href'), `${cfg.waitlist}?plan=pro&billing=monthly`);
      // Tastatur: Pfeiltaste wechselt zurück auf jährlich (jährlich steht zuerst)
      await page.locator('input[name="period"][value="monthly"]').focus();
      await page.keyboard.press('ArrowLeft');
      assert.equal(await page.getAttribute('[data-pricing]', 'data-period'), 'yearly');
      assert.equal(await page.getAttribute('#plan-plus-h ~ a[data-waitlist]', 'href'), `${cfg.waitlist}?plan=plus&billing=yearly`);
      assert.ok(await page.locator('[data-founder-count]').isVisible(), `${lang}: Zähler sichtbar`);
      assert.equal((await page.locator('[data-founder-count]').textContent()).trim(), cfg.seats, `${lang}: freie Plätze wie auf der Startseite`);
      assert.equal(await page.getAttribute('.pr-founder a[data-waitlist]', 'href'), `${cfg.waitlist}?plan=plus&billing=yearly`);
      // Vergleich folgt dem oberen Umschalter
      await page.locator('input[name="period"][value="monthly"]').check();
      assert.equal(await page.getAttribute('#vergleich', 'data-period'), 'monthly', `${lang}: Vergleich folgt dem Umschalter`);
      assert.equal(await page.locator('#vergleich .cmp-table a[data-waitlist]').first().getAttribute('href'), `${cfg.waitlist}?plan=plus&billing=monthly`);
      assert.equal(await page.getAttribute('.pr-founder a[data-waitlist]', 'href'), `${cfg.waitlist}?plan=plus&billing=monthly`, `${lang}: Gründer-Box folgt`);
      assert.equal(await page.getAttribute('.closing a[data-waitlist]', 'href'), `${cfg.waitlist}?plan=plus&billing=monthly`, `${lang}: Abschluss-Knopf folgt`);
      // Gewählte Zahlweise bleibt beim nächsten Aufruf erhalten
      await page.reload({ waitUntil: 'networkidle' });
      assert.equal(await page.getAttribute('[data-pricing]', 'data-period'), 'monthly', `${lang}: Zahlweise gemerkt`);
      assert.ok(await page.locator('.pr-hero input[name="period"][value="monthly"]').isChecked());
      // Handy: Plan-Umschalter zeigt genau einen Plan, Standard Plus
      assert.ok(await page.locator('[data-plan-switch]').isVisible(), `${lang}: Plan-Umschalter sichtbar`);
      const shown = () => page.locator('#vergleich .cmp-card:visible').evaluateAll((els) => els.map((el) => el.dataset.plan));
      assert.deepEqual(await shown(), ['plus']);
      await page.locator('input[name="cmp-plan"][value="pro"]').check();
      assert.deepEqual(await shown(), ['pro']);
      // Wechsel mitten im Vergleich: dieselbe Zeile bleibt an derselben Stelle
      const row = (plan) => page.locator(`.cmp-card[data-plan="${plan}"] .cmp-item`).nth(12);
      await row('pro').evaluate((el) => window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 300, behavior: 'instant' }));
      const y0 = await row('pro').evaluate((el) => el.getBoundingClientRect().top);
      for (const plan of ['free', 'plus']) {
        // Klick wie mit dem Finger, ohne dass Playwright vorher scrollt
        await page.locator(`input[name="cmp-plan"][value="${plan}"]`).evaluate((el) => el.click());
        const y1 = await row(plan).evaluate((el) => el.getBoundingClientRect().top);
        assert.ok(Math.abs(y1 - y0) <= 1, `${lang}: Zeile springt nicht (${y0} -> ${y1})`);
      }
      assert.equal(await page.locator('#vergleich .cmp-table tbody tr.cmp-row').count(), 20, `${lang}: 20 Funktionszeilen`);
      // "i": Antippen öffnet die Erklärung, Esc schließt sie
      const info = page.locator('#vergleich [data-info]:visible').first();
      await info.click();
      assert.equal(await info.getAttribute('aria-expanded'), 'true');
      assert.ok(await page.locator('#' + await info.getAttribute('aria-describedby')).isVisible(), `${lang}: Erklärung sichtbar`);
      await page.keyboard.press('Escape');
      assert.equal(await info.getAttribute('aria-expanded'), 'false');
      assert.deepEqual(errors, []);
      await ctx.close();
    }
    // Ohne JS: beide Preise sichtbar, Umschalter versteckt
    const nojs = await open(browser, '/de/preise/', { js: false });
    assert.ok(await nojs.page.getByText('8,99 €', { exact: true }).first().isVisible());
    assert.ok(await nojs.page.getByText('5,99 €', { exact: true }).first().isVisible());
    assert.ok(!(await nojs.page.locator('[data-period-switch]').first().isVisible()));
    assert.ok(!(await nojs.page.locator('[data-plan-switch]').isVisible()));
    assert.equal(await nojs.page.locator('#vergleich .cmp-card:visible').count(), 3, 'ohne JS alle Pläne untereinander');
    await nojs.ctx.close();
    // Zähler bei genau einer Anmeldung: Einzahl
    for (const [lang, cfg] of Object.entries(PAGES)) {
      const one = await open(browser, cfg.path, { count: '{"confirmed":1,"limit":100,"remaining":99}' });
      assert.equal((await one.page.locator('[data-founder-count]').textContent()).trim(), cfg.one, `${lang}: eine Anmeldung`);
      await one.ctx.close();
    }
    // Zähler-Fehler: nichts anzeigen
    const fail = await open(browser, '/de/preise/', { count: '' });
    assert.ok(!(await fail.page.locator('[data-founder-count]').isVisible()));
    // Keine freien Plätze mehr: nichts Falsches zeigen
    const full = await open(browser, '/de/preise/', { count: '{"confirmed":100,"limit":100,"remaining":0}' });
    assert.ok(!(await full.page.locator('[data-founder-count]').isVisible()));
    await full.ctx.close();
    assert.deepEqual(fail.errors, []);
    await fail.ctx.close();
    // Breiten
    for (const cfg of Object.values(PAGES)) for (const width of [280, 320, 360, 390, 717, 820, 1180, 1280, 1920]) {
      const { ctx, page } = await open(browser, cfg.path, { width });
      const sw = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(sw <= width, `${cfg.path} @${width}: scrollWidth ${sw}`);
      await ctx.close();
    }
  } finally { await browser.close(); }
});
