// UI-Prüfung der Gratis-App: öffnet die App in mehreren Breiten und Zuständen und meldet
//  1. horizontalen Überlauf (Seite oder Scrollbereich breiter als das Fenster),
//  2. sichtbare Elemente außerhalb des Fensters bzw. abgeschnitten,
//  3. Bedienelemente, die von fixierten oder klebenden Leisten verdeckt bleiben, auch wenn man sie mittig ins Bild scrollt,
//  4. Trefferflächen unter 44 px bei Touch bis 1024 px, unter 24 px mit Maus ab 1280 px
//     (Breite oder Höhe; Textlinks im Fließtext ausgenommen, WCAG 2.5.8),
//  5. Textkontrast unter 4,5 : 1 (große Schrift 3 : 1), hell und dunkel,
//  6. Layout-Sprünge in Kopfzeile und Schritten beim Wechsel zwischen den Schritten.
//
// Aufruf: Server starten (z. B. PORT=3104 npm start), dann
//   node scripts/ui-pruefung.mjs [--url http://127.0.0.1:3104/] [--json bericht.json] [--details]
// Die App läuft nur mit Konto: die Seite braucht eine Sitzung (sonst leitet der Server zur Anmeldung um).
// Braucht Playwright (nur zum Prüfen, kein Teil der App).
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { sampleSettings, sampleInvoice } from '../shared/samples.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const arg = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const URL_APP = arg('--url', 'http://127.0.0.1:3104/');
const JSON_OUT = arg('--json', null);
const DETAILS = args.includes('--details');
const BREITEN = [280, 360, 390, 717, 1024, 1280, 1440];
const THEMES = ['light', 'dark'];

// Zustände: jeweils eine Funktion, die die Seite in den Zustand bringt
const ZUSTAENDE = {
  leer: async () => {},
  'beispiel-schritt-1': async (p) => { await beispiel(p); },
  'beispiel-schritt-2': async (p) => { await beispiel(p); await p.click('.step[data-step="2"]'); },
  'beispiel-schritt-3': async (p) => { await beispiel(p); await p.click('.step[data-step="3"]'); },
  vorschau: async (p) => {
    await beispiel(p);
    if (await p.isVisible('.tab[data-view="preview"]')) await p.click('.tab[data-view="preview"]');
  },
  archiv: async (p) => { await beispiel(p); await p.click('#open-archive'); await p.waitForTimeout(350); },
};

/** Beispieldaten (shared/samples.mjs) als Speicherstand setzen und neu laden: die App ergänzt den Rest beim Laden. */
async function beispiel(p) {
  const heute = new Date().toISOString().slice(0, 10);
  const rechnung = { ...sampleInvoice(heute), id: 'beispiel', number: '', serviceFrom: `${heute.slice(0, 8)}01`, serviceTo: heute, prepayments: [], updatedAt: Date.now() };
  const stand = { settings: sampleSettings(), customers: [{ ...rechnung.customer }], invoices: [rechnung], currentId: rechnung.id };
  await p.evaluate((roh) => localStorage.setItem('rechnungen:v3', roh), JSON.stringify(stand));
  await p.reload({ waitUntil: 'networkidle' });
}

// Läuft im Browser: sammelt alle Befunde für den aktuellen Zustand
function messen(minTap) {
  // Cloud-Brücke („Anmelden“, nur am Server eingefügt) gehört nicht zur Gratis-App: eigener Bereich, hier nicht bewertet
  const FREMD = '[class*="sw-konto"]';
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const befunde = { ueberlauf: [], ausserhalb: [], verdeckt: [], klein: [], kontrast: [] };
  const name = (el) => {
    const id = el.id ? `#${el.id}` : '';
    const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '';
    const txt = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 32);
    return `${el.tagName.toLowerCase()}${id}${cls}${txt ? ` „${txt}“` : ''}`;
  };
  const sichtbar = (el) => {
    if (!el.isConnected || el.closest('[hidden], [inert]')) return false;
    // Inhalt geschlossener <details> wird nicht gezeichnet (Chromium meldet trotzdem eine Größe)
    for (let a = el; a; a = a.parentElement) if (a.parentElement?.matches('details:not([open])') && !a.matches('summary')) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    }
    return true;
  };
  // Offener Dialog: nur dessen Inhalt zählt (der Rest liegt hinter der Abdunklung)
  const dialog = document.querySelector('dialog[open]');
  const wurzel = dialog || document.body;

  // Eingeblendete Meldung (Toast): darf die Hauptknöpfe unten nicht überdecken; danach ausblenden,
  // damit die vorübergehende Meldung die übrigen Messungen nicht verfälscht
  const toast = document.querySelector('#toast.show');
  if (toast) {
    const t = toast.getBoundingClientRect();
    for (const k of document.querySelectorAll('.actionbar .btn, .sumbar .btn')) {
      if (!sichtbar(k)) continue;
      const r = k.getBoundingClientRect();
      if (r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top) befunde.verdeckt.push(`${name(k)} unter Toast`);
    }
    toast.classList.remove('show');
  }

  // 1. Überlauf
  const se = document.scrollingElement;
  if (se.scrollWidth > vw + 1) befunde.ueberlauf.push(`Seite ${se.scrollWidth}px > ${vw}px`);
  // Scrollbereiche (App-Layout mobil: .scroller; Seitenfenster: .drawer-body) dürfen nicht seitlich scrollen
  for (const el of wurzel.querySelectorAll('.scroller, .drawer-body, .modal-body')) {
    if (sichtbar(el) && el.scrollWidth > el.clientWidth + 1) befunde.ueberlauf.push(`${name(el).slice(0, 30)} scrollWidth ${el.scrollWidth} > ${el.clientWidth}`);
  }

  // Bedienelemente und Textblätter
  const bedien = [...wurzel.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, summary, label.btn, [role="slider"], [tabindex]:not([tabindex="-1"])')]
    .filter((el) => sichtbar(el) && getComputedStyle(el).pointerEvents !== 'none' && !el.closest('.paper') && !el.closest(FREMD));
  const texte = [...wurzel.querySelectorAll('*')].filter((el) => !el.closest('.paper, svg, .design-sample') && !el.closest(FREMD) && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && sichtbar(el));

  // 2. Außerhalb des Fensters / abgeschnitten (horizontal)
  const clipBox = (el) => {
    let box = { left: 0, right: vw };
    for (let a = el.parentElement; a; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.overflowX !== 'visible') {
        if (/(auto|scroll)/.test(cs.overflowX) && a.scrollWidth > a.clientWidth + 1) return null; // gewollt scrollbar
        const r = a.getBoundingClientRect();
        box = { left: Math.max(box.left, r.left), right: Math.min(box.right, r.right) };
      }
    }
    return box;
  };
  for (const el of new Set([...bedien, ...texte])) {
    const r = el.getBoundingClientRect();
    const box = clipBox(el);
    if (!box) continue;
    if (r.right > box.right + 1 || r.left < box.left - 1) befunde.ausserhalb.push(`${name(el)} x ${Math.round(r.left)}..${Math.round(r.right)} (sichtbar ${Math.round(box.left)}..${Math.round(box.right)})`);
    else if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).textOverflow !== 'ellipsis' && getComputedStyle(el).overflowX === 'hidden') befunde.ausserhalb.push(`${name(el)} Text abgeschnitten`);
  }

  // 3. Verdeckt durch fixierte/klebende Leisten
  const leiste = (el) => {
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const pos = getComputedStyle(a).position;
      if (pos === 'fixed' || pos === 'sticky') return a;
      if (a.matches('.sumbar')) return a;
    }
    return null;
  };
  for (const el of bedien) {
    const eigene = leiste(el);
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    const punkte = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 3, r.top + 3], [r.right - 3, r.bottom - 3]];
    for (const [x, y] of punkte) {
      if (x < 0 || y < 0 || x >= vw || y >= vh) { befunde.verdeckt.push(`${name(el)} nicht ins Bild scrollbar (y ${Math.round(y)})`); break; }
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit === el || el.contains(hit) || hit.contains(el) || (el.labels && [...el.labels].some((l) => l.contains(hit)))) continue;
      const l = leiste(hit);
      if (l && l !== eigene && !l.contains(el)) { befunde.verdeckt.push(`${name(el)} unter ${name(l).slice(0, 40)}`); break; }
    }
  }

  // 4. Trefferflächen < 44 px (Textlinks im Fließtext ausgenommen)
  for (const el of bedien) {
    if (el.matches('a') && getComputedStyle(el).display === 'inline' && el.parentElement && [...el.parentElement.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    let r = el.getBoundingClientRect();
    // Schalter/Kontrollkästchen: die ganze Beschriftung ist die Trefferfläche
    if (el.matches('input') && el.closest('label')) r = el.closest('label').getBoundingClientRect();
    // Vergrößerte Trefferfläche über ::before/::after mit negativem inset (z. B. Info-Knopf, Farbfelder)
    let { width: w, height: h } = r;
    for (const pseudo of ['::before', '::after']) {
      const ps = getComputedStyle(el, pseudo);
      if (ps.content === 'none' || ps.position !== 'absolute' || ps.pointerEvents === 'none') continue;
      const neg = (v) => (v.endsWith('px') ? Math.max(0, -parseFloat(v)) : 0);
      w = Math.max(w, r.width + neg(ps.left) + neg(ps.right));
      h = Math.max(h, r.height + neg(ps.top) + neg(ps.bottom));
    }
    r = { width: w, height: h };
    if (r.width < minTap - 0.5 || r.height < minTap - 0.5) befunde.klein.push(`${name(el)} ${Math.round(r.width)}×${Math.round(r.height)}`);
  }

  // 5. Kontrast
  const parse = (c) => {
    let m = c.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
    if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
    m = c.match(/color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)/);
    if (m) return [m[1] * 255, m[2] * 255, m[3] * 255, m[4] === undefined ? 1 : +m[4]];
    return null;
  };
  const mix = (a, b) => [a[0] * a[3] + b[0] * (1 - a[3]), a[1] * a[3] + b[1] * (1 - a[3]), a[2] * a[3] + b[2] * (1 - a[3]), 1];
  const hintergrund = (el) => {
    const schichten = [];
    for (let a = el; a; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.backgroundImage !== 'none' && !a.matches('select')) return null; // Verlauf/Bild: nicht bewertbar
      const c = parse(cs.backgroundColor);
      if (c && c[3] > 0) { schichten.push(c); if (c[3] >= 1) break; }
    }
    let bg = [255, 255, 255, 1];
    for (let i = schichten.length - 1; i >= 0; i--) bg = mix(schichten[i], bg);
    return bg;
  };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  for (const el of texte) {
    const cs = getComputedStyle(el);
    const fg0 = parse(cs.color); const bg = hintergrund(el);
    if (!fg0 || !bg) continue;
    const fg = mix([...fg0.slice(0, 3), fg0[3] * Number(cs.opacity)], bg);
    const L1 = lum(fg); const L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const gross = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && Number(cs.fontWeight) >= 700);
    const ziel = gross ? 3 : 4.5;
    // Deaktivierte Elemente sind von WCAG 1.4.3 ausgenommen
    if (ratio < ziel && !el.closest(':disabled, [aria-disabled="true"], .is-disabled')) befunde.kontrast.push(`${name(el)} ${ratio.toFixed(2)} : 1`);
  }
  document.scrollingElement.scrollTop = 0;
  for (const el of document.querySelectorAll('.scroller, .drawer-body')) el.scrollTop = 0;
  return befunde;
}

const browser = await chromium.launch();
const bericht = [];
const summe = { ueberlauf: 0, ausserhalb: 0, verdeckt: 0, klein: 0, kontrast: 0, spruenge: 0 };
for (const theme of THEMES) {
  for (const breite of BREITEN) {
    // Bis 1024 px (Tablet quer) mit Touch und groben Zeiger: Trefferflächen ab 44 px.
    // Ab 1280 px Maus: WCAG 2.5.8 (AA) verlangt 24 px, 44 px wäre AAA. Dort wird mit 24 px gemessen.
    const mobil = breite <= 1024;
    const minTap = mobil ? 44 : 24;
    const ctx = await browser.newContext({ viewport: { width: breite, height: mobil ? 780 : 900 }, isMobile: mobil, hasTouch: mobil, deviceScaleFactor: 1 });
    await ctx.addInitScript((t) => { try { if (!sessionStorage.getItem('pruef')) { localStorage.clear(); sessionStorage.setItem('pruef', '1'); } localStorage.setItem('rechnungen:theme', t); } catch { /* egal */ } }, theme);
    for (const [zustand, vorbereiten] of Object.entries(ZUSTAENDE)) {
      const p = await ctx.newPage();
      await p.goto(URL_APP, { waitUntil: 'networkidle' });
      await p.evaluate(() => { localStorage.removeItem('rechnungen:v3'); });
      await p.reload({ waitUntil: 'networkidle' });
      await p.addStyleTag({ content: '*{animation-duration:0s!important;transition-duration:0s!important}' });
      await vorbereiten(p);
      await p.waitForTimeout(150);
      const b = await p.evaluate(messen, minTap);
      const zeile = { theme, breite, zustand, ...Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.length])) };
      bericht.push({ ...zeile, befunde: b });
      for (const k of Object.keys(b)) {
        // Geometrie hängt nicht vom Design ab: nur im hellen Durchlauf zählen; Kontrast in beiden
        if (k === 'kontrast' || theme === 'light') summe[k] += b[k].length;
      }
      if (DETAILS) for (const [k, v] of Object.entries(b)) for (const x of v) console.log(`  [${theme} ${breite} ${zustand}] ${k}: ${x}`);
      await p.close();
    }
    // 6. Layout-Sprünge beim Schrittwechsel: Kopfzeile und Schritte dürfen sich nicht verschieben
    if (theme === 'light') {
      const p = await ctx.newPage();
      await p.goto(URL_APP, { waitUntil: 'networkidle' });
      await beispiel(p);
      const lage = () => p.evaluate(() => [...document.querySelectorAll('.topbar, .step, .step-sep, .topbar-actions, .view-switch')].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(','); }));
      const start = await lage();
      const spruenge = [];
      for (const n of [2, 3, 1]) {
        await p.click(`.step[data-step="${n}"]`);
        await p.waitForTimeout(400);
        const jetzt = await lage();
        jetzt.forEach((v, i) => { if (v !== start[i]) spruenge.push(`Schritt ${n}: Element ${i} ${start[i]} → ${v}`); });
      }
      bericht.push({ theme, breite, zustand: 'schrittwechsel', spruenge: spruenge.length, befunde: { spruenge } });
      summe.spruenge += spruenge.length;
      if (DETAILS) for (const x of spruenge) console.log(`  [${breite}] sprung: ${x}`);
      await p.close();
    }
    await ctx.close();
  }
}
await browser.close();

console.log('Design  Breite  Zustand              Überlauf Außerhalb Verdeckt  Klein Kontrast');
for (const z of bericht.filter((x) => x.zustand !== 'schrittwechsel')) console.log(`${z.theme.padEnd(7)} ${String(z.breite).padStart(5)}   ${z.zustand.padEnd(20)} ${String(z.ueberlauf).padStart(8)} ${String(z.ausserhalb).padStart(9)} ${String(z.verdeckt).padStart(8)} ${String(z.klein).padStart(5)} ${String(z.kontrast).padStart(8)}`);
console.log(`\nSumme (Geometrie nur hell gezählt): Überlauf ${summe.ueberlauf}, außerhalb ${summe.ausserhalb}, verdeckt ${summe.verdeckt}, Trefferflächen zu klein ${summe.klein}, Kontrast ${summe.kontrast}, Layout-Sprünge beim Schrittwechsel ${summe.spruenge}`);
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ summe, bericht }, null, 2));
