#!/usr/bin/env node
// UI/UX-Rundgang über das ganze Produkt (Gratis-App und Konto) mit Playwright.
//
//   node scripts/pruefung/rundgang.mjs --basis http://127.0.0.1:3199 --aus <ordner>
//
// Optionen: --parallel 6  --breiten 280,360,390,717,1024,1280  --modi hell,dunkel  --seiten app,anmelden,...
//           --log <server-log> (für Testdaten)  --zustand <datei>  --ohne-bilder  --beispiele 15
// Ausgabe in <ordner>: befund.json, befund.md, bilder/<seite>/<breite>-<modus>.png, beispiele/*.png (2x)
// Details: scripts/pruefung/README.md
import { createRequire } from 'node:module';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { legeTestdatenAn, anmelden, STANDARD_ZUSTAND } from './testdaten.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const HIER = dirname(fileURLToPath(import.meta.url));

// ---------- Argumente ----------
const arg = {};
{
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith('--')) continue;
    const k = a[i].slice(2);
    arg[k] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
  }
}
const BASIS = String(arg.basis || 'http://127.0.0.1:3199').replace(/\/$/, '');
const stempel = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const AUS = String(arg.aus || `/mnt/project-files/saldwell/design-recht/pruefung/${stempel}/`).replace(/\/?$/, '/');
const PARALLEL = Number(arg.parallel || 6);
const BREITEN = String(arg.breiten || '280,360,390,717,1024,1280').split(',').map(Number);
const MODI = String(arg.modi || 'hell,dunkel').split(',');
const OHNE_BILDER = !!arg['ohne-bilder'];
const BEISPIELE = Number(arg.beispiele ?? 15);
const HOEHE = (b) => (b <= 400 ? 780 : b <= 800 ? 1000 : 860);
const ANALYSE = await readFile(join(HIER, 'analyse.js'), 'utf8');

// ---------- Seiten ----------
const klick = (sel) => async (p) => { await p.locator(sel).first().click({ timeout: 4000 }); };
// Gratis-App startet mit der Willkommensseite (#willkommen): ohne Datenschutz-Zustimmung immer, am Server mit
// Zustimmung einmal pro Sitzung (willkommenZeigen in web/js/onboarding.js). Zustimmung per Klick setzen.
const zustimmen = async (p) => {
  const haken = p.locator('#wk-datenschutz');
  if (!(await haken.isVisible().catch(() => false)) || await haken.isChecked()) return;
  await haken.check({ timeout: 2000 }).catch(() => p.locator('label.wk-haekchen').click({ position: { x: 8, y: 8 }, timeout: 2000 }));
};
// Willkommensseite wegklicken, falls sie erscheint: Zustimmung, „Ohne Konto weiter“ (bzw. „Los geht’s“),
// danach den Firmendaten-Schritt mit „Später“. Sie öffnet sich erst nach dem Laden.
const dialogZu = async (p) => {
  const los = p.locator('#wk-los');
  try { await los.waitFor({ state: 'visible', timeout: 2500 }); } catch { return; }
  await zustimmen(p);
  // Angemeldet lädt die Cloud-Brücke die Seite einmal neu: dann ist die Seite schon wieder weg
  await los.click({ timeout: 2000 }).catch(() => {});
  const spaeter = p.locator('#wk-spaeter');
  if (await spaeter.waitFor({ state: 'visible', timeout: 1500 }).then(() => true, () => false)) await spaeter.click({ timeout: 2000 }).catch(() => {});
  await p.waitForLoadState('load').catch(() => {});
  await p.locator('#willkommen').waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});
};
// Von der Startseite in den Editor („Neue Rechnung“)
const zumEditor = async (p) => {
  await dialogZu(p);
  const neu = p.locator('#start-neu');
  if (await neu.isVisible()) await neu.click({ timeout: 4000 });
  await p.locator('#inhalt .step-panel').first().waitFor({ state: 'visible', timeout: 4000 });
};
const schritt = (n) => async (p) => {
  await zumEditor(p);
  if (n === 1) return;
  await p.locator(`.stepper .step[data-step="${n}"]`).click({ timeout: 4000 });
};
const vorschau = async (p) => {
  await zumEditor(p);
  const tab = p.locator('.view-switch [data-view="preview"]');
  if (await tab.isVisible()) await tab.click({ timeout: 4000 });
};
const imEditorKlick = (sel) => async (p) => { await zumEditor(p); await klick(sel)(p); };
const onboardingFirma = async (p) => {
  await p.locator('#wk-los').waitFor({ state: 'visible', timeout: 4000 });
  await zustimmen(p);
  await p.locator('#wk-los').click({ timeout: 4000 });
  await p.locator('#wk-form').waitFor({ state: 'visible', timeout: 3000 });
};
// Willkommensseite ohne Haken: „Ohne Konto weiter“ zeigt die Fehlermeldung zur Zustimmung
const onboardingOhneZustimmung = async (p) => {
  await p.locator('#wk-los').waitFor({ state: 'visible', timeout: 4000 });
  await p.locator('#wk-los').click({ timeout: 4000 });
  await p.locator('#wk-datenschutz-fehler').waitFor({ state: 'visible', timeout: 3000 });
};
/** id, Pfad, Art (app|konto), Anmeldung nötig, Vorbereitung, erwartete Fehler (Regex über URL/Text) */
const SEITEN = [
  { id: 'app-gast-onboarding', pfad: '/', art: 'app', vor: async (p) => { await p.locator('#wk-los').waitFor({ state: 'visible', timeout: 4000 }); } },
  { id: 'app-gast-zustimmung', pfad: '/', art: 'app', vor: onboardingOhneZustimmung },
  { id: 'app-gast-firma', pfad: '/', art: 'app', vor: onboardingFirma },
  { id: 'app-start', pfad: '/', art: 'app', vor: dialogZu },
  { id: 'app-schritt1', pfad: '/', art: 'app', vor: schritt(1) },
  { id: 'app-schritt2', pfad: '/', art: 'app', vor: schritt(2) },
  { id: 'app-schritt3', pfad: '/', art: 'app', vor: schritt(3) },
  { id: 'app-vorschau', pfad: '/', art: 'app', vor: vorschau },
  { id: 'app-einstellungen', pfad: '/', art: 'app', vor: imEditorKlick('#open-settings') },
  { id: 'app-archiv', pfad: '/', art: 'app', vor: imEditorKlick('#open-archive') },
  { id: 'app-angemeldet', pfad: '/', art: 'app', auth: true, vor: dialogZu },
  { id: 'anmelden', pfad: '/konto/anmelden.html', art: 'konto' },
  { id: 'registrieren', pfad: '/konto/registrieren.html', art: 'konto' },
  { id: 'passwort-vergessen', pfad: '/konto/passwort-vergessen.html', art: 'konto' },
  { id: 'passwort-neu', pfad: '/konto/passwort-neu.html#token=pruefung-ungueltig', art: 'konto', erwartet: /\/api\/konto\/passwort-neu/ },
  { id: 'bestaetigen', pfad: '/konto/bestaetigen.html#token=pruefung-ungueltig', art: 'konto', erwartet: /\/api\/konto\/bestaetigen/ },
  { id: 'einladung', pfad: (z) => `/konto/einladung.html#token=${z.einladungsToken ?? 'pruefung-ungueltig'}`, art: 'konto' },
  { id: 'konto-uebersicht', pfad: '/konto/', art: 'konto', auth: true },
  { id: 'konto-willkommen', pfad: '/konto/willkommen.html', art: 'konto', auth: true },
  { id: 'konto-rechnungen', pfad: '/konto/rechnungen.html', art: 'konto', auth: true },
  { id: 'konto-angebote', pfad: '/konto/angebote.html', art: 'konto', auth: true },
  { id: 'konto-kunden', pfad: '/konto/kunden.html', art: 'konto', auth: true },
  { id: 'konto-serien', pfad: '/konto/serien.html', art: 'konto', auth: true },
  { id: 'konto-archiv', pfad: '/konto/archiv.html', art: 'konto', auth: true },
  { id: 'konto-team', pfad: '/konto/team.html', art: 'konto', auth: true },
  { id: 'konto-export', pfad: '/konto/export.html', art: 'konto', auth: true },
  { id: 'konto-einstellungen', pfad: '/konto/einstellungen.html', art: 'konto', auth: true },
];
const seitenFilter = arg.seiten ? String(arg.seiten).split(',') : null;
const seiten = SEITEN.filter((s) => !seitenFilter || seitenFilter.some((f) => s.id.includes(f)));
// Ohne Anmeldung erwartbare Antworten (Cloud-Brücke fragt den Anmeldestatus ab)
const IMMER_ERWARTET = /\/api\/konto\/ich$/;

// ---------- Testkonto ----------
const zustandPfad = String(arg.zustand || STANDARD_ZUSTAND);
let zustand = null;
let sitzungsCookies = [];
if (seiten.some((s) => s.auth)) {
  zustand = await legeTestdatenAn({ basis: BASIS, log: String(arg.log || '/tmp/ag-pruefung-server.log'), zustandPfad });
  const c = await anmelden(BASIS, zustand); // nutzt die gemerkte Sitzung, keine neue Anmeldung
  if (!c) throw new Error('Anmeldung des Testkontos fehlgeschlagen');
  const u = new URL(BASIS);
  sitzungsCookies = [...c.cookies].map(([name, value]) => ({ name, value, domain: u.hostname, path: '/', httpOnly: true, sameSite: 'Lax' }));
}

// ---------- Init-Skripte ----------
const initSkript = ({ art, modus }) => {
  window.__cls = 0; window.__clsQuellen = []; window.__csp = [];
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) {
        if (e.hadRecentInput) continue;
        window.__cls += e.value;
        for (const s of e.sources ?? []) {
          const n = s.node;
          if (n && n.nodeType === 1) window.__clsQuellen.push({ wert: e.value, el: `${n.localName}${n.id ? '#' + n.id : ''}${n.className && typeof n.className === 'string' ? '.' + n.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}` });
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch { /* egal */ }
  document.addEventListener('securitypolicyviolation', (e) => {
    window.__csp.push(`${e.violatedDirective}: ${e.blockedURI || 'inline'} (${e.sourceFile || ''}:${e.lineNumber || ''})`);
  });
  if (art === 'app') {
    try {
      if (modus === 'dunkel') localStorage.setItem('rechnungen:theme', 'dark');
      else localStorage.removeItem('rechnungen:theme');
    } catch { /* egal */ }
  } else if (modus === 'dunkel') {
    // Konto folgt seit thema.js dem Schlüssel der App ('rechnungen:theme'), nicht mehr dem System
    try { localStorage.setItem('rechnungen:theme', 'dark'); } catch { /* egal */ }
    // documentElement gibt es beim Init-Skript evtl. noch nicht: dann warten
    const setze = () => { if (!document.documentElement) return false; document.documentElement.dataset.theme = 'dark'; return true; };
    if (!setze()) new MutationObserver((_, o) => { if (setze()) o.disconnect(); }).observe(document, { childList: true, subtree: true });
  }
};

// ---------- Ein Durchlauf ----------
async function pruefe(browser, seite, breite, modus, { dpr = 1, markiere = null, bildPfad = null } = {}) {
  const context = await browser.newContext({
    viewport: { width: breite, height: HOEHE(breite) },
    deviceScaleFactor: dpr,
    colorScheme: modus === 'dunkel' ? 'dark' : 'light',
    locale: 'de-DE',
    hasTouch: breite < 1024, // 717 ist das Fold 3 (Touch), erst ab 1024 Maus
    isMobile: false,
  });
  if (seite.auth) await context.addCookies(sitzungsCookies);
  await context.addInitScript(initSkript, { art: seite.art, modus });
  const page = await context.newPage();
  const konsole = []; const csp = []; const requests = []; const erwartet = [];
  page.on('console', (m) => {
    const t = m.text();
    if (/Content Security Policy|Refused to/i.test(t)) csp.push(t.slice(0, 300));
    else if (m.type() === 'error') {
      if (/Failed to load resource/.test(t)) return; // kommt über 'response' genauer
      konsole.push(t.slice(0, 300));
    }
  });
  page.on('pageerror', (e) => konsole.push(`Uncaught: ${String(e.message).slice(0, 300)}`));
  page.on('requestfailed', (r) => {
    const f = r.failure()?.errorText ?? '';
    if (/ERR_ABORTED/.test(f) && /\.(woff2?|png|jpg)$/.test(r.url())) return;
    requests.push(`${r.method()} ${r.url().replace(BASIS, '')} fehlgeschlagen: ${f}`);
  });
  page.on('response', (r) => {
    if (r.status() < 400) return;
    const pfad = r.url().replace(BASIS, '');
    const eintrag = `${r.request().method()} ${pfad} → ${r.status()}`;
    // 429: Drosselung des Servers durch wiederholte Testläufe (z. B. Einladungs-Token), kein UI-Fehler
    if (r.status() === 429 || (!seite.auth && IMMER_ERWARTET.test(pfad.split('?')[0])) || (seite.erwartet && seite.erwartet.test(pfad))) erwartet.push(eintrag);
    else requests.push(eintrag);
  });
  const pfad = typeof seite.pfad === 'function' ? seite.pfad(zustand ?? {}) : seite.pfad;
  const ergebnis = { seite: seite.id, pfad, breite, modus, funde: [], fehler: null, kennzahlen: null, bild: null };
  try {
    await page.goto(BASIS + pfad, { waitUntil: 'load', timeout: 20000 });
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    if (seite.art === 'konto') await page.waitForFunction(() => document.querySelector('main')?.getAttribute('aria-busy') !== 'true', null, { timeout: 6000 }).catch(() => {});
    if (seite.vor) {
      try { await seite.vor(page); } catch (e) { ergebnis.funde.push({ regel: 'bedienung', prio: 'P1', selektor: null, text: '', detail: `Vorbereitung für ${seite.id} nicht möglich: ${String(e.message).split('\n')[0]}` }); }
      await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
    }
    await page.waitForTimeout(900); // Micro-Animationen auslaufen lassen
    // Kurze Meldungen (Toast, z. B. „RE-… angelegt“ nach „Neue Rechnung“) verschwinden von selbst: abwarten
    await page.waitForFunction(() => { const t = document.getElementById('toast'); return !t || !t.classList.contains('show') && getComputedStyle(t).opacity === '0' || t.hidden; }, null, { timeout: 6000 }).catch(() => {});
    ergebnis.url = page.url().replace(BASIS, '');
    if (seite.auth && /anmelden/.test(ergebnis.url) && !/anmelden/.test(pfad)) {
      ergebnis.funde.push({ regel: 'bedienung', prio: 'P1', selektor: null, text: '', detail: 'Angemeldete Seite leitet zur Anmeldung um (Sitzung nicht erkannt).' });
    }
    if (markiere) {
      await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        if (!el) return;
        el.scrollIntoView({ block: 'center', behavior: 'instant' });
        el.style.outline = '3px solid #FF00AA'; el.style.outlineOffset = '2px';
      }, markiere).catch(() => {});
      await page.waitForTimeout(250);
    }
    if (bildPfad) {
      await mkdir(dirname(bildPfad), { recursive: true });
      await page.screenshot({ path: bildPfad, fullPage: false, animations: 'disabled' });
      ergebnis.bild = bildPfad;
    }
    if (markiere) return ergebnis;
    // per evaluate (nicht addScriptTag): die strenge CSP der Seite bleibt unberührt und meldet nichts
    await page.evaluate(ANALYSE);
    const r = await page.evaluate((o) => window.__pruefung(o), { modus, maxJeRegel: 25 });
    ergebnis.funde.push(...r.funde);
    ergebnis.zaehler = r.zaehler;
    ergebnis.kennzahlen = r.kennzahlen;
    const cls = await page.evaluate(() => ({ wert: window.__cls, quellen: window.__clsQuellen, csp: window.__csp }));
    ergebnis.cls = +cls.wert.toFixed(4);
    if (cls.wert > 0.1) {
      const q = [...new Set(cls.quellen.sort((a, b) => b.wert - a.wert).map((x) => x.el))].slice(0, 4).join(', ');
      ergebnis.funde.push({ regel: 'layout-sprung', prio: cls.wert > 0.25 ? 'P1' : 'P2', selektor: null, text: '', detail: `CLS ${cls.wert.toFixed(3)} beim Laden${q ? `, Quellen: ${q}` : ''}.` });
    }
    for (const t of [...new Set([...csp, ...cls.csp])]) ergebnis.funde.push({ regel: 'csp', prio: 'P1', selektor: null, text: '', detail: t });
    for (const t of [...new Set(konsole)]) ergebnis.funde.push({ regel: 'konsole', prio: 'P1', selektor: null, text: '', detail: t });
    for (const t of [...new Set(requests)]) ergebnis.funde.push({ regel: 'request', prio: 'P1', selektor: null, text: '', detail: t });
    ergebnis.erwartet = erwartet;
  } catch (e) {
    ergebnis.fehler = String(e.message).split('\n')[0];
    ergebnis.funde.push({ regel: 'seite-laedt-nicht', prio: 'P1', selektor: null, text: '', detail: ergebnis.fehler });
  } finally {
    await context.close();
  }
  return ergebnis;
}

/** Modus-Abgleich: gleiche Einstellung, sehen App und Konto gleich aus (hell/dunkel)? */
async function modusAbgleich(browser) {
  const faelle = [
    { name: 'System dunkel, in der App nichts gewählt', system: 'dark', app: null },
    { name: 'System hell, in der App „dunkel“ gewählt', system: 'light', app: 'dark' },
    { name: 'System dunkel, in der App „hell“ gewählt', system: 'dark', app: 'light' },
  ];
  const aus = [];
  for (const f of faelle) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: f.system, locale: 'de-DE' });
    const page = await context.newPage();
    await page.goto(BASIS + '/', { waitUntil: 'load' });
    if (f.app) {
      await page.evaluate((v) => localStorage.setItem('rechnungen:theme', v), f.app);
      await page.reload({ waitUntil: 'load' });
    }
    const hell = async () => page.evaluate(() => {
      const c = document.createElement('canvas').getContext('2d');
      const f = (s) => { c.clearRect(0, 0, 1, 1); c.fillStyle = s; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data]; };
      const b = f(getComputedStyle(document.body).backgroundColor);
      const h = f(getComputedStyle(document.documentElement).backgroundColor);
      const x = b[3] ? b : h[3] ? h : f('Canvas');
      return (0.2126 * x[0] + 0.7152 * x[1] + 0.0722 * x[2]) / 255;
    });
    const app = await hell();
    const ergebnisse = { fall: f.name, app: app < 0.4 ? 'dunkel' : 'hell', konto: {} };
    for (const p of ['/konto/anmelden.html', '/konto/registrieren.html']) {
      await page.goto(BASIS + p, { waitUntil: 'load' });
      ergebnisse.konto[p] = (await hell()) < 0.4 ? 'dunkel' : 'hell';
    }
    ergebnisse.bruch = Object.values(ergebnisse.konto).some((k) => k !== ergebnisse.app);
    aus.push(ergebnisse);
    await context.close();
  }
  return aus;
}

/** Sprachen: Browser auf EN/TR, bleibt die Oberfläche deutsch? */
async function sprachen(browser) {
  const aus = [];
  for (const locale of ['de-DE', 'en-US', 'tr-TR']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 780 }, locale });
    const page = await context.newPage();
    const zeile = { locale };
    for (const [n, p] of [['app', '/'], ['anmelden', '/konto/anmelden.html']]) {
      await page.goto(BASIS + p, { waitUntil: 'load' });
      zeile[n] = await page.evaluate(() => ({
        lang: document.documentElement.lang,
        h1: document.querySelector('h1')?.innerText.trim(),
        sprachwahl: !!document.querySelector('select[name*=lang i], select[id*=lang i], select[id*=sprache i], [data-lang], [hreflang]'),
      }));
    }
    aus.push(zeile);
    await context.close();
  }
  return aus;
}

// ---------- Ablauf ----------
const start = Date.now();
await mkdir(AUS, { recursive: true });
const browser = await chromium.launch();
const jobs = [];
for (const s of seiten) for (const b of BREITEN) for (const m of MODI) jobs.push({ s, b, m });
const ergebnisse = [];
let naechster = 0;
let fertig = 0;
async function arbeiter() {
  while (naechster < jobs.length) {
    const { s, b, m } = jobs[naechster++];
    const bildPfad = OHNE_BILDER ? null : join(AUS, 'bilder', s.id, `${b}-${m}.png`);
    const e = await pruefe(browser, s, b, m, { bildPfad });
    ergebnisse.push(e);
    fertig++;
    if (fertig % 20 === 0 || fertig === jobs.length) process.stdout.write(`  ${fertig}/${jobs.length} Ansichten geprüft (${Math.round((Date.now() - start) / 1000)} s)\n`);
  }
}
console.log(`Rundgang gegen ${BASIS}: ${seiten.length} Seiten x ${BREITEN.length} Breiten x ${MODI.length} Modi = ${jobs.length} Ansichten, ${PARALLEL} parallel`);
await Promise.all(Array.from({ length: PARALLEL }, arbeiter));
const abgleich = await modusAbgleich(browser);
const sprachTabelle = await sprachen(browser);

// ---------- Zusammenfassen ----------
const PRIO = { P1: 1, P2: 2, P3: 3 };
const gruppen = new Map();
for (const e of ergebnisse) {
  for (const f of e.funde) {
    // gleiche Regel, Seite und Element über Breiten/Modi zusammenfassen; Texte ohne Zahlen vergleichen
    const kern = f.regel === 'layout-sprung' ? '' : (f.selektor ?? f.detail.replace(/\d+(\.\d+)?/g, '#'));
    const key = `${f.regel}|${f.prio}|${e.seite}|${kern}`;
    let g = gruppen.get(key);
    if (!g) {
      g = { regel: f.regel, prio: f.prio, seite: e.seite, pfad: e.pfad, selektor: f.selektor, text: f.text, detail: f.detail, vorkommen: [] };
      gruppen.set(key, g);
    }
    if (PRIO[f.prio] < PRIO[g.prio]) { g.prio = f.prio; g.detail = f.detail; }
    g.vorkommen.push({ breite: e.breite, modus: e.modus, bild: e.bild ? e.bild.replace(AUS, '') : null, detail: f.detail, rect: f.rect ?? null });
  }
}
for (const a of abgleich.filter((x) => x.bruch)) {
  gruppen.set(`modus-abgleich|${a.fall}`, {
    regel: 'modus-bruch', prio: 'P1', seite: 'app ↔ konto', pfad: '/ und /konto/', selektor: null, text: '',
    detail: `${a.fall}: App ${a.app}, Konto ${Object.entries(a.konto).map(([k, v]) => `${k.replace('/konto/', '')} ${v}`).join(', ')}.`, vorkommen: [{ breite: 1280, modus: a.fall, bild: null }],
  });
}
if (sprachTabelle.every((z) => z.app.lang === 'de' && z.anmelden.lang === 'de') && !sprachTabelle.some((z) => z.app.sprachwahl || z.anmelden.sprachwahl)) {
  gruppen.set('sprache', {
    regel: 'sprache', prio: 'P3', seite: 'app, anmelden', pfad: '/', selektor: null, text: '',
    detail: 'Oberfläche bleibt bei Browser-Sprache EN und TR deutsch, keine Sprachwahl (E-Mails und Rechnungen gibt es in DE/EN/TR).', vorkommen: [{ breite: 390, modus: 'hell', bild: null }],
  });
}
// Marke: Beleg-Icon im Kopf statt Saldwell-Marke (Website: assets/brand/saldwell-mark-*.svg)
{
  const mitBeleg = new Map();
  for (const e of ergebnisse) if (e.kennzahlen?.marke?.belegIcon) { if (!mitBeleg.has(e.seite)) mitBeleg.set(e.seite, []); mitBeleg.get(e.seite).push(e); }
  for (const [seite, es] of mitBeleg) {
    gruppen.set(`marke|${seite}`, {
      regel: 'marke', prio: 'P2', seite, pfad: es[0].pfad, selektor: es[0].kennzahlen.marke.selektor, text: es[0].kennzahlen.marke.text,
      detail: `Kopf-Logo ist das Beleg-Icon (${es[0].kennzahlen.marke.art}), nicht die Saldwell-Marke (Quadrat mit zwei Balken, #0F6E63).`,
      vorkommen: es.map((e) => ({ breite: e.breite, modus: e.modus, bild: e.bild ? e.bild.replace(AUS, '') : null })),
    });
  }
}
const funde = [...gruppen.values()].sort((a, b) => PRIO[a.prio] - PRIO[b.prio] || b.vorkommen.length - a.vorkommen.length || a.regel.localeCompare(b.regel));
funde.forEach((f, i) => { f.nr = i + 1; });

// ---------- Konsistenz (App ↔ Konto, Konto-Seiten untereinander), aus 1280 hell ----------
const ref = ergebnisse.filter((e) => e.breite === Math.max(...BREITEN) && e.modus === MODI[0] && e.kennzahlen);
const konsistenz = ref.map((e) => ({ seite: e.seite, ...e.kennzahlen }));
const BEGRIFFE = {
  anmelden: /^(anmelden|einloggen|login|log in|sign in)$/i,
  registrieren: /^(registrieren|konto anlegen|konto erstellen|kostenlos registrieren|jetzt registrieren|sign up)$/i,
  abmelden: /^(abmelden|ausloggen|logout)$/i,
  zurApp: /^(zur app|zum editor|zurück zur app|neue rechnung|rechnung schreiben|app öffnen)$/i,
  rechnungsliste: /^(rechnungen|archiv|meine rechnungen|belege|rechnungen anzeigen)$/i,
  einstellungen: /^(einstellungen|einstellungen öffnen|firmendaten|konto-einstellungen)$/i,
};
const begriffe = {};
for (const k of konsistenz) {
  for (const t of k.knopfTexte ?? []) {
    for (const [b, re] of Object.entries(BEGRIFFE)) {
      if (re.test(t.trim())) { (begriffe[b] ??= {}); (begriffe[b][t.trim()] ??= new Set()).add(k.seite); }
    }
  }
}
const begriffsListe = Object.entries(begriffe).map(([b, v]) => ({ begriff: b, varianten: Object.fromEntries(Object.entries(v).map(([t, s]) => [t, [...s]])) }));
const unterschiede = (feld, f) => {
  const m = new Map();
  for (const k of konsistenz) { const w = f(k); if (w == null) continue; const s = JSON.stringify(w); if (!m.has(s)) m.set(s, []); m.get(s).push(k.seite); }
  return { feld, werte: [...m].map(([w, s]) => ({ wert: JSON.parse(w), seiten: s })) };
};
const vergleich = [
  unterschiede('Marke (Kopf-Logo)', (k) => k.marke ? `${k.marke.art}${k.marke.belegIcon ? ' (Beleg-Icon)' : ''} · „${k.marke.text}“` : 'keine Marke im Kopf'),
  unterschiede('Markenfläche (Hintergrund des Zeichens)', (k) => k.marke?.hintergrund ?? null),
  unterschiede('Favicon', (k) => k.favicon ? (k.favicon.startsWith('data:') ? `data:… (${k.favicon.match(/stroke='([^']+)'/)?.[1] ?? '?'})` : k.favicon) : 'keins'),
  unterschiede('Primärknopf Hintergrund', (k) => k.primaerKnopf?.bg ?? null),
  unterschiede('Primärknopf Radius', (k) => k.primaerKnopf?.radius ?? null),
  unterschiede('Primärknopf Höhe', (k) => k.primaerKnopf ? `${k.primaerKnopf.hoehe}px` : null),
  unterschiede('Primärknopf Schrift', (k) => k.primaerKnopf ? `${k.primaerKnopf.schrift} / ${k.primaerKnopf.gewicht}` : null),
  unterschiede('Linkfarbe', (k) => k.link?.farbe ?? null),
  unterschiede('Schrift', (k) => k.schrift),
  unterschiede('Grundschriftgröße', (k) => k.grundgroesse),
  unterschiede('H1', (k) => k.h1 ? `${k.h1.groesse} / ${k.h1.gewicht}` : 'keine h1'),
  unterschiede('Seitenhintergrund hell', (k) => k.seitenGrund),
];
// Knopfstile über alle Seiten: welche Varianten gibt es, wo?
const stilSeiten = new Map();
for (const k of konsistenz) for (const sig of Object.keys(k.knopfStile ?? {})) { if (!stilSeiten.has(sig)) stilSeiten.set(sig, new Set()); stilSeiten.get(sig).add(k.seite); }
const knopfStile = [...stilSeiten].map(([stil, s]) => ({ stil, seiten: [...s] })).sort((a, b) => b.seiten.length - a.seiten.length);

// ---------- Beispielbilder in 2x ----------
const beispiele = [];
if (!OHNE_BILDER && BEISPIELE > 0) {
  // Vielfalt: erst je Regel ein Beispiel (App und Konto getrennt), dann auffüllen
  const kandidaten = [];
  const gesehen = new Set();
  for (const runde of [1, 2, 3]) {
    for (const f of funde) {
      if (kandidaten.length >= BEISPIELE) break;
      if (f.prio === 'P3' || !f.selektor || kandidaten.some((k) => k.f === f)) continue;
      const seite = SEITEN.find((s) => s.id === f.seite);
      if (!seite) continue;
      const schluessel = `${f.regel}|${seite.art}|${runde}`;
      if (gesehen.has(schluessel)) continue;
      if (runde > 1 && !gesehen.has(`${f.regel}|${seite.art}|${runde - 1}`)) continue;
      gesehen.add(schluessel);
      kandidaten.push({ f, seite });
    }
  }
  for (const { f, seite } of kandidaten) {
    const v = f.vorkommen.slice().sort((a, b) => a.breite - b.breite)[0];
    const datei = join(AUS, 'beispiele', `${String(f.nr).padStart(3, '0')}-${f.regel}-${f.seite}-${v.breite}-${v.modus}.png`);
    try {
      await pruefe(browser, seite, v.breite, v.modus, { dpr: 2, markiere: f.selektor, bildPfad: datei });
      f.beispiel = datei.replace(AUS, '');
      beispiele.push(f.beispiel);
    } catch { /* weiter */ }
  }
}
await browser.close();

// ---------- Ausgabe ----------
const zahl = { P1: 0, P2: 0, P3: 0 };
for (const f of funde) zahl[f.prio]++;
const rohZahl = ergebnisse.reduce((n, e) => n + e.funde.length, 0);
const dauer = Math.round((Date.now() - start) / 1000);
const json = {
  basis: BASIS, zeit: new Date().toISOString(), dauerSekunden: dauer, breiten: BREITEN, modi: MODI, seiten: seiten.map((s) => s.id),
  ansichten: jobs.length, zahl, rohZahl, funde, modusAbgleich: abgleich, sprachen: sprachTabelle, konsistenz, begriffe: begriffsListe, vergleich, knopfStile,
  ansichtenDetail: ergebnisse.map((e) => ({ seite: e.seite, url: e.url, breite: e.breite, modus: e.modus, cls: e.cls, zaehler: e.zaehler, erwartet: e.erwartet, fehler: e.fehler, bild: e.bild?.replace(AUS, '') })),
};
await writeFile(join(AUS, 'befund.json'), JSON.stringify(json, null, 2));

const md = [];
const zeile = (...z) => md.push(z.join(''));
zeile(`# UI/UX-Rundgang ${json.zeit.slice(0, 16).replace('T', ' ')} UTC`);
zeile('');
zeile(`Basis \`${BASIS}\`, ${jobs.length} Ansichten (${seiten.length} Seiten x Breiten ${BREITEN.join(', ')} x ${MODI.join('/')}), Dauer ${dauer} s.`);
zeile(`**Funde: ${funde.length}** (P1 ${zahl.P1}, P2 ${zahl.P2}, P3 ${zahl.P3}); ${rohZahl} Einzelbefunde über alle Ansichten.`);
zeile('');
zeile('P1 sichtbar kaputt, P2 unschön oder inkonsistent, P3 Feinschliff. Gleiche Regel, Seite und Element sind über Breiten und Modi zusammengefasst.');
zeile('');
zeile('## Funde nach Regel');
zeile('');
zeile('| Regel | P1 | P2 | P3 |');
zeile('|---|---:|---:|---:|');
const jeRegel = {};
for (const f of funde) { jeRegel[f.regel] ??= { P1: 0, P2: 0, P3: 0 }; jeRegel[f.regel][f.prio]++; }
for (const [r, z] of Object.entries(jeRegel)) zeile(`| ${r} | ${z.P1} | ${z.P2} | ${z.P3} |`);
zeile('');
const kurzVorkommen = (f) => {
  const m = new Map();
  for (const v of f.vorkommen) { if (!m.has(v.modus)) m.set(v.modus, []); m.get(v.modus).push(v.breite); }
  return [...m].map(([mo, b]) => `${mo}: ${[...new Set(b)].sort((x, y) => x - y).join(', ')}`).join(' · ');
};
for (const p of ['P1', 'P2', 'P3']) {
  const liste = funde.filter((f) => f.prio === p);
  zeile(`## ${p} (${liste.length})`);
  zeile('');
  const grenze = p === 'P3' ? 150 : 400;
  for (const f of liste.slice(0, grenze)) {
    const bild = f.beispiel ?? f.vorkommen.find((v) => v.bild)?.bild;
    zeile(`- **#${f.nr} ${f.regel}** · \`${f.seite}\` · ${kurzVorkommen(f)}`);
    zeile(`  ${f.detail}${f.selektor ? ` Element: \`${f.selektor}\`` : ''}${f.text ? ` („${f.text.slice(0, 50)}“)` : ''}${bild ? ` Bild: \`${bild}\`` : ''}`);
  }
  if (liste.length > grenze) zeile(`- … ${liste.length - grenze} weitere in befund.json`);
  zeile('');
}
zeile('## Modus-Abgleich App ↔ Konto');
zeile('');
for (const a of abgleich) zeile(`- ${a.fall}: App **${a.app}**, ${Object.entries(a.konto).map(([k, v]) => `${k.replace('/konto/', '')} **${v}**`).join(', ')}${a.bruch ? ' → **Bruch**' : ''}`);
zeile('');
zeile('## Sprachen');
zeile('');
for (const z of sprachTabelle) zeile(`- Browser ${z.locale}: App lang=${z.app.lang} „${z.app.h1}“, Anmelden lang=${z.anmelden.lang} „${z.anmelden.h1}“, Sprachwahl ${z.app.sprachwahl || z.anmelden.sprachwahl ? 'ja' : 'nein'}`);
zeile('');
zeile(`## Konsistenz (Breite ${Math.max(...BREITEN)}, ${MODI[0]})`);
zeile('');
for (const v of vergleich) {
  if (v.werte.length <= 1) { zeile(`- ${v.feld}: einheitlich (${v.werte[0] ? JSON.stringify(v.werte[0].wert) : '–'})`); continue; }
  zeile(`- **${v.feld}: ${v.werte.length} Varianten**`);
  for (const w of v.werte) zeile(`  - ${typeof w.wert === 'string' ? w.wert : JSON.stringify(w.wert)}: ${w.seiten.join(', ')}`);
}
zeile('');
zeile(`### Knopfstile (${knopfStile.length} Varianten mit Fläche oder Rahmen)`);
zeile('');
for (const k of knopfStile) zeile(`- ${k.stil}: ${k.seiten.join(', ')}`);
zeile('');
zeile('### Begriffe');
zeile('');
for (const b of begriffsListe) {
  const n = Object.keys(b.varianten).length;
  zeile(`- ${n > 1 ? '**' : ''}${b.begriff}${n > 1 ? ` (${n} Varianten)**` : ''}: ${Object.entries(b.varianten).map(([t, s]) => `„${t}“ (${s.join(', ')})`).join('; ')}`);
}
zeile('');
zeile('## Ansichten');
zeile('');
zeile('| Seite | Breite | Modus | CLS | Funde | Bild |');
zeile('|---|---:|---|---:|---:|---|');
for (const e of ergebnisse.sort((a, b) => a.seite.localeCompare(b.seite) || a.breite - b.breite || a.modus.localeCompare(b.modus))) {
  zeile(`| ${e.seite} | ${e.breite} | ${e.modus} | ${e.cls ?? '–'} | ${e.funde.length} | ${e.bild ? `\`${e.bild.replace(AUS, '')}\`` : '–'} |`);
}
await writeFile(join(AUS, 'befund.md'), md.join('\n') + '\n');

console.log(`Fertig in ${dauer} s: ${funde.length} Funde (P1 ${zahl.P1}, P2 ${zahl.P2}, P3 ${zahl.P3}), ${rohZahl} Einzelbefunde.`);
console.log(`Bericht: ${join(AUS, 'befund.md')}`);
if (arg.streng && zahl.P1 > 0) process.exitCode = 1;
