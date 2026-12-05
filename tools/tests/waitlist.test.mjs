// Playwright-Tests der Wartelisten-Seiten (DE, EN, TR) ohne lokalen Server:
// Dateien kommen per route aus dem Repo, warteliste.php wird nachgebildet, CSP aus .htaccess wird gesetzt.
// Aufruf: node --test tools/tests/waitlist.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BASE = 'https://saldwell.test';
const WIDTHS = [280, 320, 360, 390, 717, 820, 1180, 1280, 1920];
const htaccess = await readFile(path.join(ROOT, '.htaccess'), 'utf8');
const CSP = htaccess.match(/Content-Security-Policy "([^"]+)"/)[1];
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json' };

const PAGES = {
  de: { form: '/de/warteliste/', check: '/de/warteliste/pruefen/', confirmed: '/de/warteliste/bestaetigt/', unsubscribed: '/de/warteliste/abgemeldet/', error: '/de/warteliste/fehler/' },
  en: { form: '/waitlist/', check: '/waitlist/check/', confirmed: '/waitlist/confirmed/', unsubscribed: '/waitlist/unsubscribed/', error: '/waitlist/error/' },
  tr: { form: '/tr/bekleme-listesi/', check: '/tr/bekleme-listesi/kontrol/', confirmed: '/tr/bekleme-listesi/onaylandi/', unsubscribed: '/tr/bekleme-listesi/cikis/', error: '/tr/bekleme-listesi/hata/' },
};

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

/** Kontext mit Datei-Auslieferung und nachgebildetem Backend. api: { count: 'ok' | 'fail', posts: [] } */
async function newContext(opts = {}, api = { count: 'ok', confirmed: 17, posts: [] }) {
  const ctx = await browser.newContext({ deviceScaleFactor: 1, ...opts });
  await ctx.route(`${BASE}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === '/warteliste.php') {
      const action = url.searchParams.get('action');
      if (action === 'count') {
        if (api.count === 'fail') return route.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false,"code":"unavailable"}' });
        const n = api.confirmed;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ confirmed: n, limit: 100, remaining: Math.max(0, 100 - n) }) });
      }
      if (req.method() === 'GET' && (action === 'confirm' || action === 'unsubscribe')) {
        // Knopf-Seite wird vom echten PHP-Code erzeugt
        const html = execFileSync('php', ['-r', `require ${JSON.stringify(ROOT + '/lib/waitlist.php')}; echo wl_action_page($argv[1], $argv[2], $argv[3]);`, action, url.searchParams.get('lang') || 'de', url.searchParams.get('t') || '']);
        return route.fulfill({ status: 200, headers: { 'Content-Type': TYPES['.html'], 'Content-Security-Policy': CSP }, body: html });
      }
      if (req.method() === 'POST') {
        const raw = req.postData() || '';
        const ctype = req.headers()['content-type'] || '';
        const form = new URLSearchParams();
        if (ctype.startsWith('multipart/form-data')) {
          for (const m of raw.matchAll(/name="([^"]+)"\r\n\r\n([\s\S]*?)\r\n--/g)) form.append(m[1], m[2]);
        } else {
          new URLSearchParams(raw).forEach((v, k) => form.append(k, v));
        }
        api.posts.push({ form: Object.fromEntries(form), accept: req.headers()['accept'] || '' });
        const json = (req.headers()['accept'] || '').includes('application/json');
        const lang = form.get('lang') || 'de';
        const code = api.reply || (action === 'resend' ? 'resent' : 'pending');
        const ok = ['pending', 'recent', 'resent'].includes(code);
        if (json) return route.fulfill({ status: ok ? 200 : 422, contentType: 'application/json', body: JSON.stringify({ ok, code }) });
        // Der echte Server antwortet mit 303 (siehe waitlist.test.php). Playwright folgt Weiterleitungen aus route.fulfill
        // nicht über die Route, daher liefern wir hier direkt die Zielseite aus und merken uns das Ziel.
        const act = form.get('action');
        if (act === 'confirm') api.redirect = PAGES[lang].confirmed;
        else if (act === 'unsubscribe') api.redirect = PAGES[lang].unsubscribed;
        else if (action === 'resend') api.redirect = ok ? PAGES[lang].check + (code === 'recent' ? '#schon-gesendet' : '#neuer-link') : `${PAGES[lang].error}#fehler-${code}`;
        else api.redirect = ok ? PAGES[lang].check + (code === 'recent' ? '#schon-gesendet' : '') : `${PAGES[lang].form}#fehler-${code}`;
        const target = path.join(ROOT, api.redirect.split('#')[0], 'index.html');
        return route.fulfill({ status: 200, headers: { 'Content-Type': TYPES['.html'], 'Content-Security-Policy': CSP }, body: await readFile(target) });
      }
      return route.fulfill({ status: 404, body: '' });
    }
    let file = path.join(ROOT, decodeURIComponent(url.pathname));
    if (!file.startsWith(ROOT)) return route.fulfill({ status: 403, body: '' });
    if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!existsSync(file)) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'not found ' + url.pathname });
    const ext = path.extname(file);
    const headers = { 'Content-Type': TYPES[ext] || 'application/octet-stream' };
    if (ext === '.html') headers['Content-Security-Policy'] = CSP;
    return route.fulfill({ status: 200, headers, body: await readFile(file) });
  });
  return ctx;
}

function watch(page) {
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' || /Content Security Policy/i.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('response', (r) => { if (r.status() === 404) problems.push('404 ' + r.url()); });
  return problems;
}

async function setTheme(page, theme) {
  await page.evaluate((th) => {
    if (th === 'dark') document.documentElement.setAttribute('data-theme', 'dark'); else document.documentElement.removeAttribute('data-theme');
  }, theme);
}

async function overflowReport(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const out = [];
    if (document.documentElement.scrollWidth > vw) out.push(`scrollWidth ${document.documentElement.scrollWidth} > ${vw}`);
    document.querySelectorAll('main *, header *, footer *').forEach((el) => {
      if (el.closest('.hp, .sr-only, .main-nav, .lang-menu, [hidden]')) return;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (r.right > vw + 0.5 || r.left < -0.5) out.push(`${el.tagName.toLowerCase()}.${el.getAttribute('class')} ${Math.round(r.left)}..${Math.round(r.right)}`);
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'hidden' && el.clientWidth > 0) out.push(`abgeschnitten: ${el.tagName.toLowerCase()}.${el.getAttribute('class')}`);
    });
    return out.slice(0, 8);
  });
}

test('alle Seiten: Breiten, hell/dunkel, keine CSP- oder Konsolenfehler', async () => {
  const ctx = await newContext();
  const page = await ctx.newPage();
  const problems = watch(page);
  for (const lang of Object.keys(PAGES)) {
    for (const [kind, p] of Object.entries(PAGES[lang])) {
      for (const w of WIDTHS) {
        await page.setViewportSize({ width: w, height: 900 });
        await page.goto(BASE + p + (kind === 'confirmed' ? '?p=17' : ''), { waitUntil: 'networkidle' });
        for (const theme of ['light', 'dark']) {
          await setTheme(page, theme);
          const rep = await overflowReport(page);
          assert.deepEqual(rep, [], `${p} ${w}px ${theme}: ${rep.join(', ')}`);
        }
      }
      // Grundstruktur
      const meta = await page.evaluate(() => ({
        h1: document.querySelectorAll('h1').length,
        lang: document.documentElement.lang,
        canonical: document.querySelector('link[rel=canonical]')?.href,
        alts: [...document.querySelectorAll('link[rel=alternate][hreflang]')].map((l) => l.hreflang).sort().join(','),
        robots: document.querySelector('meta[name=robots]')?.content,
        inlineStyle: document.querySelectorAll('[style]').length,
      }));
      assert.equal(meta.h1, 1, `${p}: genau eine h1`);
      assert.equal(meta.lang, lang);
      assert.equal(meta.canonical, p.startsWith('/de/') ? 'https://saldwell.de' + p.slice(3) : 'https://saldwell.com' + p);
      assert.equal(meta.alts, 'de,en,tr,x-default');
      assert.equal(meta.robots, kind === 'form' ? 'index, follow' : 'noindex, follow');
      assert.equal(meta.inlineStyle, 0);
    }
  }
  assert.deepEqual(problems, []);
  await ctx.close();
});

test('Formular: Zähler, Vorauswahl aus der Adresse, Senden per fetch', async () => {
  const api = { count: 'ok', confirmed: 17, posts: [] };
  const ctx = await newContext({ viewport: { width: 390, height: 900 } }, api);
  const page = await ctx.newPage();
  const problems = watch(page);
  await page.goto(`${BASE}/de/warteliste/?plan=pro&billing=monthly`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('[data-wl-counter]').isVisible(), true);
  assert.equal((await page.locator('[data-wl-count-text]').textContent()).trim(), 'Noch 83 von 100 Gründerplätzen frei');
  assert.equal(await page.locator('input[name=plan][value=pro]').isChecked(), true);
  assert.equal(await page.locator('input[name=billing][value=monthly]').isChecked(), true);

  // Klickziele mindestens 44 px
  for (const box of await page.locator('.wl-opt').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) assert.ok(box >= 44, `Option ${box}px hoch`);

  // ungültige Eingaben werden im Browser abgefangen
  // Leer absenden: jedes Pflichtfeld bekommt seinen eigenen, per aria-describedby verknüpften Fehlertext
  await page.click('button[type=submit]');
  const errOf = (sel) => page.locator(sel).evaluate((el) => {
    const out = document.getElementById(el.getAttribute('aria-describedby'));
    return { invalid: el.getAttribute('aria-invalid'), text: out ? out.textContent : null, visible: out ? out.offsetHeight > 0 : false };
  });
  const nameErr = await errOf('#wl-name');
  assert.equal(nameErr.invalid, 'true'); assert.match(nameErr.text, /Ihren Namen/); assert.ok(nameErr.visible);
  const mailErr = await errOf('#wl-mail');
  assert.equal(mailErr.invalid, 'true'); assert.match(mailErr.text, /gültige E-Mail/); assert.ok(mailErr.visible);
  const consentErr = await errOf('input[name=consent]');
  assert.equal(consentErr.invalid, 'true'); assert.match(consentErr.text, /Einwilligung/); assert.ok(consentErr.visible);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'wl-name', 'Fokus auf dem ersten Fehler');
  await page.fill('#wl-name', 'Anna Beispiel');
  assert.equal((await errOf('#wl-name')).text, '', 'Fehler verschwindet beim Tippen');
  await page.fill('#wl-mail', 'kein-at');
  await page.click('button[type=submit]');
  assert.match((await errOf('#wl-mail')).text, /gültige E-Mail/);
  await page.fill('#wl-mail', 'anna@example.org');
  await page.click('button[type=submit]');
  assert.equal((await errOf('#wl-mail')).text, '');
  assert.match((await errOf('input[name=consent]')).text, /Einwilligung/);
  assert.equal(api.posts.length, 0);

  await page.check('input[name=consent]');
  await page.click('button[type=submit]');
  await page.waitForFunction(() => document.querySelector('[data-status]').classList.contains('ok') && /Fast geschafft/.test(document.querySelector('[data-status]').textContent));
  assert.equal(api.posts.length, 1);
  assert.deepEqual(api.posts[0].form, { lang: 'de', website: '', name: 'Anna Beispiel', email: 'anna@example.org', plan: 'pro', billing: 'monthly', consent: '1' });
  assert.match(api.posts[0].accept, /application\/json/);
  assert.equal(await page.inputValue('#wl-mail'), 'anna@example.org', 'E-Mail bleibt nach dem Senden stehen');

  assert.deepEqual(problems, []);

  // Drosselung vom Server (die 429/422-Antwort meldet Chromium selbst in der Konsole)
  api.reply = 'rate';
  await page.fill('#wl-mail', 'b@example.org');
  await page.check('input[name=consent]');
  await page.click('button[type=submit]');
  await page.waitForFunction(() => document.querySelector('[data-status]').classList.contains('err'));
  assert.match(await page.locator('[data-status]').textContent(), /Zu viele Versuche/);
  await ctx.close();
});

test('Zähler bleibt verborgen, wenn die Abfrage scheitert; voll bei 100', async () => {
  const ctx = await newContext({ viewport: { width: 1280, height: 900 } }, { count: 'fail', posts: [] });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/waitlist/`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('[data-wl-counter]').isVisible(), false);
  await ctx.close();
  const ctx2 = await newContext({ viewport: { width: 1280, height: 900 } }, { count: 'ok', confirmed: 130, posts: [] });
  const page2 = await ctx2.newPage();
  await page2.goto(`${BASE}/tr/bekleme-listesi/`, { waitUntil: 'networkidle' });
  assert.match(await page2.locator('[data-wl-count-text]').textContent(), /hepsi doldu/);
  await ctx2.close();
});

test('Ohne JavaScript: Weiterleitung auf "Mail prüfen" und Fehleranker', async () => {
  const api = { count: 'ok', confirmed: 3, posts: [] };
  const ctx = await newContext({ javaScriptEnabled: false, viewport: { width: 360, height: 900 } }, api);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/waitlist/`);
  assert.equal(await page.locator('[data-wl-counter]').isVisible(), false);
  await page.fill('#wl-name', 'X');
  await page.fill('#wl-mail', 'x@example.org');
  await page.check('input[name=consent]');
  await Promise.all([page.waitForNavigation(), page.click('button[type=submit]')]);
  assert.equal(api.redirect, '/waitlist/check/');
  assert.equal(await page.locator('h1').textContent(), 'Almost done.');
  assert.equal(api.posts[0].form.lang, 'en');
  await page.goto(`${BASE}/de/warteliste/#fehler-consent`);
  assert.equal(await page.locator('#fehler-consent').isVisible(), true);
  assert.equal(await page.locator('#fehler-email').isVisible(), false);
  await ctx.close();
});

test('Rückmeldungen gleich mit und ohne JavaScript: Mail prüfen, schon gesendet, neuer Link', async () => {
  const api = { count: 'ok', confirmed: 3, posts: [] };
  const ctx = await newContext({ viewport: { width: 390, height: 900 } }, api);
  const page = await ctx.newPage();
  const problems = watch(page);
  // Statuszeile nach dem Senden sagt dasselbe wie die Seite "Mail prüfen"
  await page.goto(`${BASE}/de/warteliste/pruefen/`, { waitUntil: 'networkidle' });
  const checkText = await page.evaluate(() => [document.querySelector('h1'), ...document.querySelectorAll('.wl-done-inner > p.lead:not(.wl-note)')].map((e) => e.textContent.trim()).join(' '));
  assert.equal(await page.locator('#schon-gesendet').isVisible(), false);
  assert.equal(await page.locator('#neuer-link').isVisible(), false);
  await page.goto(`${BASE}/de/warteliste/`, { waitUntil: 'networkidle' });
  await page.fill('#wl-name', 'Anna');
  await page.fill('#wl-mail', 'anna@example.org');
  await page.check('input[name=consent]');
  await page.click('button[type=submit]');
  await page.waitForFunction(() => document.querySelector('[data-status]').classList.contains('ok') && !/…/.test(document.querySelector('[data-status]').textContent));
  assert.equal(await page.locator('[data-status]').textContent(), checkText);
  assert.match(checkText, /Spam-Ordner/);
  // Adresse hat heute schon genug Mails: ehrlicher Hinweis statt stillem Erfolg
  api.reply = 'recent';
  await page.click('button[type=submit]');
  await page.waitForFunction(() => /gerade schon eine Mail/.test(document.querySelector('[data-status]').textContent));
  const recentJs = await page.locator('[data-status]').textContent();
  await page.goto(`${BASE}/de/warteliste/pruefen/#schon-gesendet`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('#schon-gesendet').isVisible(), true);
  assert.equal(await page.locator('#schon-gesendet').textContent(), recentJs);
  // Fehlerseite: neuen Link nur mit E-Mail anfordern
  api.reply = undefined;
  api.posts.length = 0;
  await page.goto(`${BASE}/waitlist/error/?r=expired`, { waitUntil: 'networkidle' });
  await page.click('[data-wl-resend] button[type=submit]');
  assert.equal(await page.locator('#wl-mail').getAttribute('aria-invalid'), 'true');
  assert.equal(api.posts.length, 0);
  await page.fill('#wl-mail', 'anna@example.org');
  await page.click('[data-wl-resend] button[type=submit]');
  await page.waitForFunction(() => /new email is on its way/.test(document.querySelector('[data-wl-resend] [data-status]').textContent));
  assert.deepEqual(api.posts[0].form, { lang: 'en', website: '', email: 'anna@example.org' });
  assert.match(api.posts[0].accept, /application\/json/);
  const resentJs = await page.locator('[data-wl-resend] [data-status]').textContent();
  await page.goto(`${BASE}/waitlist/check/#neuer-link`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('#neuer-link').textContent(), resentJs);
  await page.goto(`${BASE}/tr/bekleme-listesi/hata/#fehler-email`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('#fehler-email').isVisible(), false);
  assert.match(await page.locator('[data-wl-resend] [data-status]').textContent(), /geçerli bir e-posta/);
  assert.deepEqual(problems, []);
  await ctx.close();
  // Ohne JavaScript: Weiterleitung auf "Mail prüfen" mit Anker, Fehler per Anker auf der Fehlerseite
  const api2 = { count: 'ok', confirmed: 3, posts: [] };
  const ctx2 = await newContext({ javaScriptEnabled: false, viewport: { width: 360, height: 900 } }, api2);
  const p2 = await ctx2.newPage();
  await p2.goto(`${BASE}/tr/bekleme-listesi/hata/`);
  await p2.fill('#wl-mail', 'x@example.org');
  await Promise.all([p2.waitForNavigation(), p2.click('[data-wl-resend] button[type=submit]')]);
  assert.equal(api2.redirect, '/tr/bekleme-listesi/kontrol/#neuer-link');
  assert.equal(api2.posts[0].form.lang, 'tr');
  await p2.goto(`${BASE}/de/warteliste/fehler/#fehler-rate`);
  assert.equal(await p2.locator('#fehler-rate').isVisible(), true);
  assert.equal(await p2.locator('#fehler-email').isVisible(), false);
  await p2.goto(`${BASE}/waitlist/check/#schon-gesendet`);
  assert.equal(await p2.locator('#schon-gesendet').isVisible(), true);
  assert.equal(await p2.locator('#neuer-link').isVisible(), false);
  await ctx2.close();
});

test('Unterseiten: Platz, Fehlerart', async () => {
  const ctx = await newContext({ viewport: { width: 390, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/de/warteliste/bestaetigt/?p=17`, { waitUntil: 'networkidle' });
  assert.match(await page.locator('[data-wl-rank]').textContent(), /Nummer 17 von 100/);
  await page.goto(`${BASE}/waitlist/confirmed/?p=150`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('[data-wl-rank]').isVisible(), false);
  await page.goto(`${BASE}/tr/bekleme-listesi/onaylandi/?p=abc`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('[data-wl-rank]').isVisible(), false);
  await page.goto(`${BASE}/de/warteliste/fehler/?r=server`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('[data-wl-server]').isVisible(), true);
  await page.goto(`${BASE}/de/warteliste/fehler/?r=expired`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('[data-wl-server]').isVisible(), false);
  // Sprachumschalter zeigt auf die passende Unterseite
  const hrefs = await page.locator('.lang-menu a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  assert.deepEqual(hrefs, ['https://saldwell.de/warteliste/fehler/', 'https://saldwell.com/waitlist/error/', 'https://saldwell.com/tr/bekleme-listesi/hata/']);
  await ctx.close();
});

test('Knopf-Seiten aus PHP (Bestätigen, Abmelden): Breiten, hell/dunkel, CSP, POST beim Klick', async () => {
  const api = { count: 'ok', confirmed: 1, posts: [] };
  const ctx = await newContext({}, api);
  const page = await ctx.newPage();
  const problems = watch(page);
  const token = 'A'.repeat(20) + '_-' + 'b'.repeat(21);
  for (const lang of ['de', 'en', 'tr']) {
    for (const action of ['confirm', 'unsubscribe']) {
      const url = `${BASE}/warteliste.php?action=${action}&t=${token}&lang=${lang}`;
      for (const w of WIDTHS) {
        await page.setViewportSize({ width: w, height: 800 });
        await page.goto(url, { waitUntil: 'networkidle' });
        for (const theme of ['light', 'dark']) {
          await setTheme(page, theme);
          const rep = await overflowReport(page);
          assert.deepEqual(rep, [], `${action} ${lang} ${w}px ${theme}: ${rep.join(', ')}`);
        }
      }
      const info = await page.evaluate(() => ({
        lang: document.documentElement.lang, h1: document.querySelectorAll('h1').length,
        robots: document.querySelector('meta[name=robots]')?.content, inline: document.querySelectorAll('[style]').length,
        btn: document.querySelector('form button[type=submit]').getBoundingClientRect().height,
      }));
      assert.equal(info.lang, lang);
      assert.equal(info.h1, 1);
      assert.equal(info.robots, 'noindex, nofollow');
      assert.equal(info.inline, 0);
      assert.ok(info.btn >= 44);
      api.posts.length = 0;
      await Promise.all([page.waitForNavigation(), page.click('form button[type=submit]')]);
      assert.deepEqual(api.posts[0].form, { action, t: token, lang });
      assert.equal(api.redirect, action === 'confirm' ? PAGES[lang].confirmed : PAGES[lang].unsubscribed);
    }
  }
  assert.deepEqual(problems, []);
  await ctx.close();
});
