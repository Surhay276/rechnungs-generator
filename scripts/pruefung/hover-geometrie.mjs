#!/usr/bin/env node
// Prüft im Browser, ob Hover etwas verschiebt: je Konto-Seite (Desktop 1440x900) für alle sichtbaren
// a, button, [role=button], .k-nav-punkt die Boxen des Elements und seiner Kinder (besonders svg.k-ikon)
// in Ruhe und nach Hover + 400 ms. Abweichungen über 0,5 px werden gemeldet (Exit-Code 1).
// Läuft ohne Datenbank gegen die Konto-Vorschau (scripts/konto-vorschau.mjs).
//
//   node scripts/pruefung/hover-geometrie.mjs [--modus hell|dunkel] [--bilder <ordner/>] [--json datei]
//
// --bilder legt zusätzlich ab: Seitenleiste Ruhe vs. Hover auf „Tarif und Abo“ (2x, hell und dunkel)
// und eine kurze Aufnahme der Maus über die Nav-Punkte (WebM und GIF, braucht ffmpeg).
import { createRequire } from 'node:module';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { starteVorschau } from '../konto-vorschau.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const arg = (name, standard) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : standard; };
const MODUS = arg('--modus', 'hell');
const BILDER = arg('--bilder', null);
const JSON_DATEI = arg('--json', null);
const GRENZE = 0.5;
const ANSICHT = { width: 1440, height: 900 };

const SEITEN = [
  ['Übersicht', '/konto/'],
  ['Rechnungen', '/konto/rechnungen.html'],
  ['Kunden', '/konto/kunden.html'],
  ['Einstellungen', '/konto/einstellungen.html'],
  ['Abo', '/konto/abo.html'],
];

const themaSkript = (modus) => `try { localStorage.setItem('rechnungen:theme', '${modus === 'dunkel' ? 'dark' : 'light'}'); } catch (e) {}`;

/** Markiert alle sichtbaren Ziele mit data-hg und gibt ihre Anzahl zurück. */
const markiere = () => {
  const ziele = [...document.querySelectorAll('a, button, [role=button], .k-nav-punkt')].filter((el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !el.closest('[hidden], [inert]');
  });
  ziele.forEach((el, i) => el.setAttribute('data-hg', String(i)));
  return ziele.length;
};

/** Boxen eines Ziels und aller Nachfahren (Schlüssel: Pfad im Teilbaum), dazu ein lesbarer Name. */
const vermesse = (i) => {
  const el = document.querySelector(`[data-hg="${i}"]`);
  if (!el) return null;
  const boxen = {};
  const geh = (knoten, pfad) => {
    const r = knoten.getBoundingClientRect();
    boxen[pfad] = { x: r.x, y: r.y, w: r.width, h: r.height, tag: knoten.tagName.toLowerCase() + (knoten.classList.length ? '.' + [...knoten.classList].join('.') : '') };
    [...knoten.children].forEach((k, n) => geh(k, `${pfad}>${n}`));
  };
  geh(el, '0');
  const text = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const r = el.getBoundingClientRect();
  return { boxen, text, mitte: { x: r.x + r.width / 2, y: r.y + r.height / 2 } };
};

async function pruefeSeite(page, basis, [name, pfad]) {
  await page.goto(basis + pfad, { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  const anzahl = await page.evaluate(markiere);
  const funde = [];
  for (let i = 0; i < anzahl; i++) {
    const ziel = page.locator(`[data-hg="${i}"]`);
    await ziel.scrollIntoViewIfNeeded({ timeout: 1000 }).catch(() => {});
    // Maus weg (Rand oben rechts ist im Kopf neben den Aktionen leer) und Ruhe abwarten
    await page.mouse.move(ANSICHT.width - 2, 2);
    await page.waitForTimeout(400);
    const vor = await page.evaluate(vermesse, i);
    if (!vor || vor.mitte.y < 0 || vor.mitte.y > ANSICHT.height) continue;
    // Nur hovern, wenn das Ziel an seiner Mitte wirklich oben liegt
    const oben = await page.evaluate(({ i, x, y }) => document.elementFromPoint(x, y)?.closest(`[data-hg="${i}"]`) != null, { i, ...vor.mitte });
    if (!oben) continue;
    await page.mouse.move(vor.mitte.x, vor.mitte.y);
    await page.waitForTimeout(400);
    const nach = await page.evaluate(vermesse, i);
    if (!nach) continue;
    for (const [k, a] of Object.entries(vor.boxen)) {
      const b = nach.boxen[k];
      if (!b) continue;
      const d = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.w - b.w), Math.abs(a.h - b.h));
      if (d > GRENZE) funde.push({ seite: name, ziel: vor.text, element: a.tag, dx: +(b.x - a.x).toFixed(2), dy: +(b.y - a.y).toFixed(2), dw: +(b.w - a.w).toFixed(2), dh: +(b.h - a.h).toFixed(2) });
    }
  }
  return { name, anzahl, funde };
}

async function bilder(browser, basis, ordner) {
  await mkdir(ordner, { recursive: true });
  for (const modus of ['hell', 'dunkel']) {
    const ctx = await browser.newContext({ viewport: ANSICHT, deviceScaleFactor: 2, reducedMotion: 'no-preference' });
    await ctx.addInitScript(themaSkript(modus));
    const page = await ctx.newPage();
    await page.goto(basis + '/konto/', { waitUntil: 'networkidle' });
    const leiste = page.locator('.k-nav-leiste').first();
    const abo = leiste.locator('.k-nav-punkt', { hasText: 'Tarif und Abo' }).first();
    await page.mouse.move(ANSICHT.width - 2, 2);
    await page.waitForTimeout(400);
    await leiste.screenshot({ path: join(ordner, `seitenleiste-ruhe-${modus}.png`) });
    await abo.hover();
    await page.waitForTimeout(400);
    await leiste.screenshot({ path: join(ordner, `seitenleiste-hover-abo-${modus}.png`) });
    await ctx.close();
  }
  // Aufnahme: Maus fährt langsam über alle Nav-Punkte und zurück (hell)
  const roh = join(tmpdir(), `hover-video-${process.pid}`);
  const ctx = await browser.newContext({ viewport: ANSICHT, recordVideo: { dir: roh, size: ANSICHT } });
  await ctx.addInitScript(themaSkript('hell'));
  const page = await ctx.newPage();
  await page.goto(basis + '/konto/', { waitUntil: 'networkidle' });
  const punkte = await page.locator('.k-nav-leiste .k-nav-punkt').evaluateAll((els) => els.map((e) => {
    const r = e.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }));
  await page.mouse.move(punkte[0].x, punkte[0].y - 40);
  await page.waitForTimeout(500);
  for (const p of [...punkte, ...punkte.slice().reverse()]) {
    await page.mouse.move(p.x, p.y, { steps: 12 });
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(400);
  const video = await page.video().path();
  await ctx.close();
  const leisteBreite = 300; // Seitenleiste 232 px plus Rand, Höhe nach den Punkten
  const hoehe = Math.min(ANSICHT.height, Math.ceil(punkte.at(-1).y + 60));
  const zuschnitt = `crop=${leisteBreite}:${hoehe}:0:0`;
  const webm = join(ordner, 'seitenleiste-hover-fahrt.webm');
  const gif = join(ordner, 'seitenleiste-hover-fahrt.gif');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-vf', zuschnitt, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '30', webm]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-vf', `${zuschnitt},fps=15,scale=${leisteBreite * 2}:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse`, gif]);
  await rm(roh, { recursive: true, force: true });
}

const vorschau = await starteVorschau({ port: 0 });
const browser = await chromium.launch();
let ergebnis;
try {
  const ctx = await browser.newContext({ viewport: ANSICHT, reducedMotion: 'no-preference' });
  await ctx.addInitScript(themaSkript(MODUS));
  const page = await ctx.newPage();
  ergebnis = [];
  for (const s of SEITEN) ergebnis.push(await pruefeSeite(page, vorschau.url, s));
  await ctx.close();
  if (BILDER) await bilder(browser, vorschau.url, BILDER);
} finally {
  await browser.close();
  await vorschau.schliessen();
}

let summe = 0;
for (const { name, anzahl, funde } of ergebnis) {
  console.log(`${name}: ${anzahl} Ziele, ${funde.length} Abweichungen`);
  for (const f of funde) console.log(`  „${f.ziel}“ ${f.element}: dx ${f.dx} dy ${f.dy} dw ${f.dw} dh ${f.dh}`);
  summe += funde.length;
}
if (JSON_DATEI) await writeFile(JSON_DATEI, JSON.stringify(ergebnis, null, 2));
process.exitCode = summe ? 1 : 0;
