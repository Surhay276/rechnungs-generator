// Erhebung der Bausteine (Knöpfe, Links, Überschriften, Chips) über App und Konto.
// Liest die berechneten Stile aller sichtbaren Elemente und fasst gleiche Varianten zusammen.
//
//   node scripts/pruefung/bausteine.mjs --basis http://127.0.0.1:3199 [--breite 1280] [--modus hell|dunkel] [--json datei]
//
// Braucht das Testkonto aus testdaten.mjs (Zustand mit Sitzung, siehe README.md).
import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';
import { legeTestdatenAn, anmelden, STANDARD_ZUSTAND } from './testdaten.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const arg = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, l) => (x.startsWith('--') ? [...a, [x.slice(2), l[i + 1] && !l[i + 1].startsWith('--') ? l[i + 1] : true]] : a), []));
const BASIS = String(arg.basis || 'http://127.0.0.1:3199');
const BREITE = Number(arg.breite || 1280);
const DUNKEL = arg.modus === 'dunkel';

const klick = (sel) => async (p) => { await p.click(sel); await p.waitForTimeout(400); };
const SEITEN = [
  ['app', '/', null, false],
  ['app-einstellungen', '/', klick('#open-settings'), false],
  ['app-archiv', '/', klick('#open-archive'), false],
  ['anmelden', '/konto/anmelden.html', null, false],
  ['registrieren', '/konto/registrieren.html', null, false],
  ['uebersicht', '/konto/', null, true],
  ['rechnungen', '/konto/rechnungen.html', null, true],
  ['angebote', '/konto/angebote.html', null, true],
  ['serien', '/konto/serien.html', null, true],
  ['kunden', '/konto/kunden.html', null, true],
  ['archiv', '/konto/archiv.html', null, true],
  ['team', '/konto/team.html', null, true],
  ['export', '/konto/export.html', null, true],
  ['einstellungen', '/konto/einstellungen.html', null, true],
];

const zustand = await legeTestdatenAn({ basis: BASIS, log: String(arg.log || '/tmp/ag-pruefung-server.log'), zustandPfad: String(arg.zustand || STANDARD_ZUSTAND) });
const c = await anmelden(BASIS, zustand);
const u = new URL(BASIS);
const cookies = [...c.cookies].map(([name, value]) => ({ name, value, domain: u.hostname, path: '/' }));

// Läuft im Browser: sammelt Varianten
function sammle() {
  const sichtbar = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const rgb = (c) => { const m = c.match(/[\d.]+/g); if (!m) return c; const [r, g, b, a = 1] = m.map(Number); if (a === 0) return 'transparent'; return '#' + [r, g, b].map((x) => Math.round(x).toString(16).padStart(2, '0')).join('').toUpperCase() + (a < 1 ? `/${a}` : ''); };
  const klasse = (el) => (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).filter((k) => !/^(einblenden|ist-|bestaetigt)/.test(k)).join('.') : el.id ? '#' + el.id : '');
  const aus = [];
  const art = (el) => {
    if (/^H[12]$/.test(el.tagName)) return el.tagName.toLowerCase();
    if (/chip|pille|marke-plan|-status\b|badge/.test(el.className)) return 'chip';
    if (el.matches('button, .k-knopf, [class*="btn"], [role="button"]')) return 'knopf';
    if (el.matches('a')) return 'link';
    return null;
  };
  for (const el of document.querySelectorAll('button, a, h1, h2, [class*="chip"], [class*="pille"], [class*="btn"], .k-marke-plan')) {
    const a = art(el); if (!a || !sichtbar(el)) continue;
    const s = getComputedStyle(el); const r = el.getBoundingClientRect();
    const flaeche = rgb(s.backgroundColor) !== 'transparent'; const rahmen = parseFloat(s.borderTopWidth) > 0 && rgb(s.borderTopColor) !== 'transparent';
    aus.push({ art: a, tag: el.tagName.toLowerCase(), klasse: klasse(el), hoehe: Math.round(r.height), schrift: s.fontSize, gewicht: s.fontWeight, farbe: rgb(s.color), grund: rgb(s.backgroundColor), rahmen: rahmen ? rgb(s.borderTopColor) : '', flaeche, text: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30) });
  }
  return aus;
}

const browser = await chromium.launch();
const alle = [];
for (const [id, pfad, vor, auth] of SEITEN) {
  const ctx = await browser.newContext({ viewport: { width: BREITE, height: 900 }, colorScheme: DUNKEL ? 'dark' : 'light' });
  if (auth) await ctx.addCookies(cookies);
  await ctx.addInitScript((d) => { try { localStorage.setItem('rechnungen:theme', d ? 'dark' : 'light'); localStorage.setItem('rechnungen:onboarding', 'fertig'); } catch {} }, DUNKEL);
  const p = await ctx.newPage();
  try {
    await p.goto(BASIS + pfad, { waitUntil: 'load' });
    await p.waitForTimeout(1200);
    if (vor) { await p.keyboard.press('Escape'); await p.waitForTimeout(300); await vor(p); }
    for (const e of await p.evaluate(sammle)) alle.push({ seite: id, ...e });
  } catch (f) { console.error(id, f.message); }
  await ctx.close();
}
await browser.close();

// Zusammenfassen: gleiche Art + Klasse + Werte
const gruppen = new Map();
for (const e of alle) {
  const k = [e.art, e.klasse, e.hoehe, e.schrift, e.gewicht, e.farbe, e.grund, e.rahmen].join('|');
  const g = gruppen.get(k) ?? { ...e, seiten: new Set(), anzahl: 0 };
  g.seiten.add(e.seite); g.anzahl++; gruppen.set(k, g);
}
const liste = [...gruppen.values()].map((g) => ({ ...g, seiten: [...g.seiten].join(',') }));
if (arg.json) await writeFile(String(arg.json), JSON.stringify(liste, null, 2));
for (const art of ['h1', 'h2', 'knopf', 'chip', 'link']) {
  const l = liste.filter((g) => g.art === art);
  if (art === 'knopf') {
    const varianten = l.filter((g) => g.flaeche || g.rahmen);
    console.log(`\n## ${art}: ${l.length} Varianten, davon mit Fläche oder Rahmen ${varianten.length}`);
  } else console.log(`\n## ${art}: ${l.length} Varianten`);
  for (const g of l.sort((a, b) => a.klasse.localeCompare(b.klasse))) console.log(`${g.tag}${g.klasse} | ${g.hoehe}px ${g.schrift} ${g.gewicht} | ${g.farbe} auf ${g.grund}${g.rahmen ? ' Rahmen ' + g.rahmen : ''} | ${g.anzahl}x ${g.seiten} | ${g.text}`);
}
