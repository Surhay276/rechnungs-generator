// Runde 2: Übersicht, Kunden, Willkommen/Einrichtung, Einstellungen und Gast-Start/-Onboarding der App
// folgen den gemeinsamen Mustern: Bewegung nur über bewegung.css/bewegung.js, Skelett statt Ladetext,
// Fehler mit „Nochmal versuchen“, Leerzustand .k-leer, korrekte Rechtstexte, Barrierefreiheit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';
import { TEXTE } from '../../web/js/onboarding.js';

const lies = (...teile) => readFileSync(join(REPO_ROOT, ...teile), 'utf8');
const SEITEN = ['index', 'kunden', 'einstellungen', 'willkommen'];

test('Konto-Seiten der Runde 2: Skelett statt Ladetext, Fehlerbereich als Container', () => {
  for (const s of SEITEN) {
    const h = lies('konto', `${s}.html`);
    assert.match(h, /<link rel="stylesheet" href="\/konto\/css\/konto\.css">\s*<link rel="stylesheet" href="\/konto\/css\/bewegung\.css">/, s);
    assert.doesNotMatch(h, /class="k-laden"/, s);
    assert.doesNotMatch(h, /Wird geladen|Einen Moment/, s);
    assert.match(h, /skelett-zeile/, s);
    if (s !== 'willkommen') assert.match(h, /<div id="fehler" hidden><\/div>/, s);
  }
  for (const s of ['kunden', 'einstellungen']) {
    assert.match(lies('konto', `${s}.html`), /<div class="k-seiten-skelett" id="laden">\s*<p class="k-nur-sr" role="status">[^<]+<\/p>/, s);
  }
});

test('Leerzustände von Übersicht und Kunden nach dem Muster .k-leer', () => {
  for (const [s, id, titel] of [['index', 'rechnungen-leer', 'Noch keine Rechnung'], ['kunden', 'leer', 'Noch kein Kunde']]) {
    const h = lies('konto', `${s}.html`);
    assert.match(h, new RegExp(`<div class="k-leer[^"]*" id="${id}" hidden>\\s*<span class="k-leer-zeichen" aria-hidden="true"><(svg class="k-ikon"|span class="k-ikon-platz" data-ikon="[a-z-]+")`), s);
    assert.match(h, new RegExp(`class="k-leer-titel">${titel}<`), s);
  }
});

test('keine eigenen Lade- und Einblend-Keyframes mehr: alles über bewegung.css', () => {
  const dash = lies('konto', 'css', 'dashboard.css');
  const wk = lies('konto', 'css', 'willkommen.css');
  assert.doesNotMatch(dash, /@keyframes|d-schimmer|d-auftauchen|\.d-skelett \{/);
  assert.doesNotMatch(wk.replace(/k-drehen \.7s/g, ''), /ei-puls|wk-haken \{|ei-skelett-zeile|\.\d+s\b/);
  assert.doesNotMatch(dash, /var\(--dauer-[a-z]+, /, 'keine Rückfallwerte mehr, bewegung.css ist immer geladen');
  assert.match(wk, /animation: bw-haken var\(--dauer-lang\) var\(--kurve-raus\)/);
  const js = lies('konto', 'js', 'uebersicht.js');
  assert.match(js, /import \{ einblendenFolge, zaehleHoch \} from '\.\/bewegung\.js'/);
  assert.doesNotMatch(js, /function zaehleHoch/);
  assert.doesNotMatch(js, /style: `--i:/);
  assert.match(js, /zeigeFehlerBox\(\$\('fehler'\), \{ text, nochmal \}\)/);
  assert.doesNotMatch(lies('konto', 'js', 'einrichtung-karte.js'), /ei-skelett-zeile/);
});

test('Willkommen: Fortschritt wird angesagt, § 19 korrekt, Datenschutz verlinkt, einheitliche Begriffe', () => {
  const h = lies('konto', 'willkommen.html');
  assert.match(h, /id="zaehler" aria-live="polite"/);
  assert.match(h, /Umsatz im Vorjahr höchstens 25\.000\u00a0€ betrug und im laufenden Jahr 100\.000\u00a0€ nicht übersteigt/);
  // Hinweis gekürzt, der Link auf die Datenschutzerklärung bleibt
  assert.match(h, /Details in der <a class="k-link" href="https:\/\/saldwell\.com\/datenschutz\.html"/);
  assert.doesNotMatch(h, /Dashboard</);
  assert.match(h, />Nochmal versuchen</);
  for (const s of SEITEN) assert.doesNotMatch(lies('konto', `${s}.html`).replace(/<!--[\s\S]*?-->/g, ''), /[–—]/, s);
});

test('Gast-Onboarding: § 19 korrekt, Fokus nach Schrittwechsel auf die Überschrift', () => {
  assert.match(TEXTE.kleinInfo, /Vorjahr höchstens 25\.000\u00a0€ betrug und im laufenden Jahr 100\.000\u00a0€ nicht übersteigt/);
  assert.doesNotMatch(TEXTE.kleinInfo, /[–—]/);
  const js = lies('web', 'js', 'onboarding.js');
  assert.match(js, /titel\.focus\(\{ preventScroll: true \}\)/);
  assert.match(js, /zeigeSchritt\('firma', true\)/);
});

test('style.css der App: Klammern ausgeglichen, Startseite nicht in einem Bewegungs-Block versteckt', () => {
  const css = lies('web', 'css', 'style.css').replace(/\/\*[\s\S]*?\*\//g, '');
  let tiefe = 0;
  let tiefeStart = null;
  const start = css.indexOf('.start-marke { display: none; }');
  for (let i = 0; i < css.length; i++) {
    if (i === start) tiefeStart = tiefe;
    if (css[i] === '{') tiefe++;
    else if (css[i] === '}') tiefe--;
    assert.ok(tiefe >= 0, `zu viele schließende Klammern bei ${i}`);
  }
  assert.equal(tiefe, 0, 'jede Klammer wird geschlossen');
  assert.equal(tiefeStart, 0, 'Startseite gilt auch bei reduzierter Bewegung');
  assert.match(css, /\.start\.is-animiert \.start-liste li \{\s*animation: ga-einblenden var\(--dauer-mittel\) var\(--kurve-raus\) both;/);
  assert.doesNotMatch(css, /@keyframes start-ein/);
});
