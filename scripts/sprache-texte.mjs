// Sammelt die sichtbaren deutschen Texte der Konto-Seiten (konto/*.html und konto/js/*.js) für die
// Wörterbücher konto/js/sprache-en.js und konto/js/sprache-tr.js.
//
//   node scripts/sprache-texte.mjs            Liste aller gefundenen Texte (JSON) auf stdout
//   node scripts/sprache-texte.mjs --fehlend  nur Texte, die im englischen Wörterbuch (fest oder per Muster) fehlen
//
// HTML: Textknoten und die Attribute placeholder, aria-label, title, alt, value (ohne <script>/<style>/<svg>).
// JS: Zeichenketten in Anführungszeichen und Template-Literale, die nach deutschem Fließtext aussehen
// (Template-Teile ${…} werden zu „{}“ und kommen als Muster in Frage). Das ist eine Heuristik: lieber zu viel
// als zu wenig, Code-Bezeichner (Klassen, Pfade, Schlüssel) werden ausgefiltert.
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const KONTO = join(ROOT, 'konto');
const norm = (s) => s.replace(/\s+/g, ' ').trim();

const entities = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&shy;/g, '');

// Bleibt in allen Sprachen gleich (Namen, Marken, Tasten, Beispielwerte) oder ist über RegExp-Muster in den
// Wörterbüchern abgedeckt (Einzahl/Mehrzahl): taucht in --fehlend nicht auf.
export const IGNORIEREN = new Set([
  'DE00 0000 0000 0000 0000 00', 'DOMContentLoaded', 'Deutsch', 'English', 'Türkçe', 'End', 'Enter', 'Escape', 'Tab', 'Home',
  'Europe/Berlin', 'Files', 'Free', 'Plus', 'Pro', 'Hex', 'Lexware', 'Make it easy, not hard.', 'OK', 'PDF', 'SHA-256',
  'SKR03', 'SKR04', 'Saldwell', 'erklärung', '0 {}px',
  // Mail-Anbieter (konto/js/mail-anbieter.js); „Gmail öffnen“ usw. deckt ein RegExp-Muster ab
  'Gmail', 'Outlook', 'GMX', 'WEB.DE', 'Yahoo Mail', 'iCloud Mail', 'T-Online', '{} öffnen',
  'Du hast diesen Monat {} Rechnungen in der Cloud erstellt. {} {} sicher in deinem Browser.',
  'In der Cloud liegen schon {} offene Entwürfe. {} {} sicher in deinem Browser.',
  'seit {} {} fällig', '{} abgeschlossene {}', '{} gesperrt im Archiv', '{} {} auf Zahlung.', '{} {} gefunden. Geprüft: {}',
  '{} {} sicher in deinem Browser.', '{} {} · {} pausiert', '{} {} überfällig.', '{} {} übersprungen:',
  // Aus shared/: Rechtsformen und Codes bleiben, Pflichthinweise auf der Rechnung bleiben deutsch (deutsches Recht)
  'GbR', 'GmbH', 'GmbH & Co. KG', 'UG (haftungsbeschränkt)', 'VATEX-EU-AE', 'VATEX-EU-F', 'VATEX-EU-G', 'VATEX-EU-IC',
  'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.', 'Nullsteuersatz nach § 12 Abs. 3 UStG.',
  'Gebrauchtgegenstände/Sonderregelung (§ 25a UStG). Die Umsatzsteuer wird nicht gesondert ausgewiesen.',
  'Sie sind gesetzlich verpflichtet, diese Rechnung zwei Jahre aufzubewahren (§ 14b Abs. 1 Satz 5 UStG).',
  'Steuerfreie Ausfuhrlieferung (§ 4 Nr. 1 Buchst. a i. V. m. § 6 UStG).',
  'Steuerfreie innergemeinschaftliche Lieferung (§ 4 Nr. 1 Buchst. b i. V. m. § 6a UStG).',
  'Steuerschuldnerschaft des Leistungsempfängers (§ 13b UStG).',
  'Ungültige Anzahl Tage: {}', 'Ungültiger Steuersatz: {}', 'Ungültiges Datum: {}', '{}T00:00:00Z',
  'büro', 'geschäftsführung', 'lorem ipsum', 'straße', "’-]*\\.?$/u.test(w))) return",
]);

/** Sieht die Zeichenkette nach sichtbarem deutschem Text aus? */
export function istText(s) {
  const t = norm(s);
  if (t.length < 2 || !/[A-Za-zÄÖÜäöüß]{2}/.test(t)) return false;
  if (/^(?:\/|\.\/|\.\.\/|https?:|mailto:|#|\.|\[|data-|aria-|--)/.test(t)) return false;
  if (/^[a-z0-9_:.\-/]+$/.test(t)) return false; // bezeichner, pfade, schlüssel
  if (/^[A-Z_0-9]+$/.test(t)) return false; // KONSTANTEN
  if (/^[a-z]+[A-Z][A-Za-z0-9]*$/.test(t)) return false; // camelCase
  if (/^(?:GET|POST|PUT|DELETE|PATCH)$/.test(t)) return false;
  if (/^[a-z-]+(?: [a-z-]+)+$/.test(t) && !/[äöüß]/.test(t) && /(?:^|\s)(?:k|ist|an|ku|re|ue|se|ei)-/.test(t)) return false; // css-klassen
  if (/^(?:[a-z-]+\s*)+$/.test(t) && /-/.test(t) && !/\s/.test(t)) return false;
  if (/[{};]|=>|\(\)|\$\(|querySelector|\.js\b|\.css\b/.test(t)) return false;
  if (/^[A-Z][a-z]+(?:[A-Z][a-z]+)+$/.test(t)) return false; // PascalCase (ArrowDown, ApiFehler)
  if (/^[A-Z][a-z]+-[A-Z][a-z]+$/.test(t)) return false; // Kopfzeilen (Content-Type)
  if (/^[%?(]|^\S*_\S*$|^[A-Z]{2,}-X-$|\.(?:pdf|zip|xml|csv|json)$/i.test(t)) return false; // technische Werte, Dateinamen
  if (/^[a-z]/.test(t) && !/\s/.test(t) && !/[äöüß]/.test(t)) return false; // einzelnes kleines wort meist code
  // CSS-Klassen und Selektoren (k-chip k-chip--x, main h1, a, button, script[src])
  if (t.split(' ').every((w) => /^[a-z0-9{}.#X]+(?:-{1,2}[a-z0-9{}X]+)*,?$/.test(w)) && /-|\[|,|^main |^a,/.test(t)) return false;
  if (/\[|^main [a-z{]/.test(t)) return false;
  if (/^X(?:[-?/]|d:)|^X(?:ich|px)$/.test(t)) return false; // ids und adressen aus Template-Teilen
  if (/^(?:qwertz|asdfg|use strict$)/.test(t)) return false;
  return true;
}

function ausHtml(text) {
  const raus = new Set();
  const ohne = text.replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  const titel = /<title>([\s\S]*?)<\/title>/i.exec(ohne);
  if (titel) raus.add(norm(entities(titel[1])));
  const body = ohne.replace(/<head\b[\s\S]*?<\/head>/i, '');
  for (const m of body.matchAll(/>([^<>]+)</g)) {
    const t = norm(entities(m[1]));
    if (t && /[A-Za-zÄÖÜäöüß]/.test(t)) raus.add(t);
  }
  for (const m of body.matchAll(/\s(?:placeholder|aria-label|title|alt|value|data-tip)=(["'])([^"']*)\1/gi)) {
    const t = norm(entities(m[2]));
    if (istText(t)) raus.add(t);
  }
  return raus;
}

function ausJs(text) {
  const raus = new Set();
  // Kommentare entfernen (grob, reicht für den Bestand)
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
  for (const m of code.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)) {
    let s = m[1] ?? m[2] ?? m[3];
    if (m[3] != null) s = s.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '{}');
    s = s.replace(/\\n/g, ' ').replace(/\\(['"`\\])/g, '$1').replace(/\\u00a0/g, ' ');
    const t = norm(s);
    if (t === '{}' || !istText(t.replace(/\{\}/g, 'X'))) continue;
    if (/^\{\}[^A-Za-zÄÖÜäöüß]*$/.test(t)) continue;
    raus.add(t);
  }
  return raus;
}

// Shared-Module ohne sichtbare Texte für die Konto-Seiten (Rechnungsinhalt bleibt deutsch, Schlüssel, Zahlen)
const SHARED_OHNE = new Set(['speicher-schluessel.js', 'numbering.js', 'invoice.js', 'view.js']);

export function sammle() {
  const texte = new Map(); // text → Set(dateien)
  const add = (t, d) => { if (!texte.has(t)) texte.set(t, new Set()); texte.get(t).add(d); };
  for (const n of readdirSync(KONTO).filter((n) => n.endsWith('.html')).sort()) {
    for (const t of ausHtml(readFileSync(join(KONTO, n), 'utf8'))) add(t, n);
  }
  for (const n of readdirSync(join(KONTO, 'js')).filter((n) => n.endsWith('.js') && !/^sprache/.test(n)).sort()) {
    for (const t of ausJs(readFileSync(join(KONTO, 'js', n), 'utf8'))) add(t, `js/${n}`);
  }
  // Shared-Module, die Konto-Seiten importieren (Begrüßung, Farbnamen, Länder, Prüfmeldungen …): nur ihre Texte
  const shared = new Set();
  for (const n of readdirSync(join(KONTO, 'js')).filter((n) => n.endsWith('.js'))) {
    for (const m of readFileSync(join(KONTO, 'js', n), 'utf8').matchAll(/from '\.\.\/\.\.\/shared\/([a-z-]+\.js)'/g)) shared.add(m[1]);
  }
  for (const n of [...shared].sort()) {
    if (SHARED_OHNE.has(n)) continue;
    for (const t of ausJs(readFileSync(join(ROOT, 'shared', n), 'utf8'))) add(t, `shared/${n}`);
  }
  return texte;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const texte = sammle();
  let liste = [...texte.keys()].sort();
  if (process.argv.includes('--fehlend')) {
    const { uebersetze } = await import(pathToFileURL(join(KONTO, 'js', 'sprache-logik.js')).href);
    const { WOERTER, MUSTER } = await import(pathToFileURL(join(KONTO, 'js', 'sprache-en.js')).href);
    liste = liste.filter((t) => !IGNORIEREN.has(t)).filter((t) => !t.includes('{}') && uebersetze(t, { woerter: WOERTER, muster: MUSTER }) == null
      || (t.includes('{}') && uebersetze(t.replace(/\{\}/g, '7'), { woerter: WOERTER, muster: MUSTER }) == null));
  }
  if (process.argv.includes('--dateien')) {
    for (const t of liste) console.log(JSON.stringify(t), '\t', [...texte.get(t)].join(','));
  } else console.log(JSON.stringify(liste, null, 1));
  console.error(`${liste.length} Texte`);
}
