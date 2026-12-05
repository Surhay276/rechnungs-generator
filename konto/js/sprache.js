// Sprache der Konto-Seiten: Deutsch (Original), Englisch oder Türkisch, unabhängig von der Domain.
// Gewählt wird in den Einstellungen (Reiter „Konto“, Zeile „Sprache“); gemerkt in localStorage
// 'saldwell:sprache' (de|en|tr), sonst Deutsch. Angemeldet gleicht die Seite mit user.locale aus
// GET /api/konto/ich ab (navigation.js meldet das Ergebnis per Ereignis 'saldwell:ich', keine Extra-Anfrage).
//
// Prinzip wie app/js/lang.js der Website: Die Seiten bleiben deutsch geschrieben, dieses Modul ersetzt
// sichtbare Texte (Textknoten und die Attribute placeholder, aria-label, title, alt, value bei Knöpfen)
// per Wörterbuch (sprache-en.js, sprache-tr.js, nur bei Bedarf geladen). Ein MutationObserver übersetzt
// auch später erzeugte Texte. Das deutsche Original merkt sich das Modul je Knoten, damit ein Wechsel
// zwischen Sprachen ohne Neuladen geht. Bei Deutsch passiert nichts (kein Wörterbuch, kein Observer).
// Nicht übersetzt: script/style/svg/textarea, Eingabewerte, [data-no-i18n], [translate="no"] und
// Bereiche mit fremdem lang-Attribut (z. B. der englische Slogan im Fuß).
//
//   aktuelleSprache()        'de' | 'en' | 'tr'
//   setzeSprache(locale)     merken, sofort übersetzen, <html lang> setzen
//   gleicheMitKonto(locale)  Sprache aus dem Konto übernehmen, falls gesetzt und abweichend
//
// ?lang=de|en|tr in der Adresse (Links von der Website, Vertrag W09/S01): gültige Werte gehen in den Speicher,
// der Parameter verschwindet danach per history.replaceState aus der Adresse. Unbekannte Werte werden ignoriert.
// Angemeldet gilt danach trotzdem die Sprache des Kontos (user.locale), sobald GET /api/konto/ich da ist.
import {
  SPEICHER_SCHLUESSEL, STANDARD, istSprache, spracheAus, uebersetze, uebersetzeMitRand, normalisiere, laenderWoerter,
} from './sprache-logik.js';

// Nur feste Pfade, damit konto-assets.js die dynamischen Imports versioniert
const LADER = {
  en: () => import('./sprache-en.js'),
  tr: () => import('./sprache-tr.js'),
};

// href nur bei Links und nur als fester Eintrag (z. B. AVV auf die englische bzw. türkische Seite)
const ATTRIBUTE = ['placeholder', 'aria-label', 'title', 'alt', 'value', 'data-tip', 'href'];
const KNOPF_TYPEN = new Set(['button', 'submit', 'reset']);
const UEBERSPRINGEN = 'script, style, svg, textarea, noscript, [data-no-i18n], [translate="no"], [contenteditable]';

function lies() {
  try { return spracheAus(localStorage.getItem(SPEICHER_SCHLUESSEL)); } catch { return STANDARD; }
}

/** ?lang= aus der Adresse übernehmen und entfernen (vor dem ersten Lesen des Speichers). */
function langAusAdresse() {
  let url;
  try { url = new URL(location.href); } catch { return null; }
  if (!url.searchParams.has('lang')) return null;
  const wert = url.searchParams.get('lang');
  const gueltig = istSprache(wert) ? wert : null;
  if (gueltig) {
    try { localStorage.setItem(SPEICHER_SCHLUESSEL, gueltig); } catch { /* privater Modus: gilt nur für diese Seite */ }
  }
  url.searchParams.delete('lang');
  try { history.replaceState(history.state, '', url.pathname + url.search + url.hash); } catch { /* egal */ }
  return gueltig;
}

let sprache = langAusAdresse() ?? lies();
let woerterbuch = null; // { woerter, muster } der aktiven Sprache
const cache = new Map(); // locale → Promise<woerterbuch>
const textOriginal = new WeakMap(); // Textknoten → { orig, gesetzt }
const attrOriginal = new WeakMap(); // Element → Map(attr → { orig, gesetzt })
let observer = null;

export function aktuelleSprache() { return sprache; }

function lade(locale) {
  if (!cache.has(locale)) {
    // Ländernamen kommen aus Intl, das feste Wörterbuch hat Vorrang
    cache.set(locale, LADER[locale]().then((m) => ({ woerter: { ...laenderWoerter(locale), ...m.WOERTER }, muster: m.MUSTER }))
      .catch((err) => { cache.delete(locale); throw err; }));
  }
  return cache.get(locale);
}

function fremd(el) {
  if (!el) return true;
  if (el.closest(UEBERSPRINGEN)) return true;
  const mitLang = el.closest('[lang]');
  return Boolean(mitLang && mitLang !== document.documentElement && !/^de\b/i.test(mitLang.getAttribute('lang')));
}

function tueText(n) {
  if (fremd(n.parentElement)) return;
  const wert = n.nodeValue;
  let eintrag = textOriginal.get(n);
  // Hat die Seite den Text inzwischen selbst geändert, ist das neue Deutsch das Original
  if (!eintrag || eintrag.gesetzt !== wert) { eintrag = { orig: wert, gesetzt: wert }; textOriginal.set(n, eintrag); }
  if (!normalisiere(eintrag.orig)) return;
  const ziel = woerterbuch ? (uebersetzeMitRand(eintrag.orig, woerterbuch) ?? eintrag.orig) : eintrag.orig;
  if (ziel !== wert) { n.nodeValue = ziel; eintrag.gesetzt = ziel; }
}

function tueElement(el) {
  if (fremd(el)) return;
  for (const a of ATTRIBUTE) {
    if (a === 'value' && !(el.tagName === 'BUTTON' || (el.tagName === 'INPUT' && KNOPF_TYPEN.has(el.type)))) continue;
    if (a === 'href' && el.tagName !== 'A') continue;
    const wert = el.getAttribute(a);
    let karte = attrOriginal.get(el);
    let eintrag = karte?.get(a);
    if (wert == null) { karte?.delete(a); continue; }
    if (!eintrag || eintrag.gesetzt !== wert) {
      eintrag = { orig: wert, gesetzt: wert };
      if (!karte) { karte = new Map(); attrOriginal.set(el, karte); }
      karte.set(a, eintrag);
    }
    const ziel = !woerterbuch ? eintrag.orig
      : a === 'href' ? (Object.hasOwn(woerterbuch.woerter, eintrag.orig) ? woerterbuch.woerter[eintrag.orig] : eintrag.orig)
        : (uebersetze(eintrag.orig, woerterbuch) ?? eintrag.orig);
    if (ziel !== wert) { el.setAttribute(a, ziel); eintrag.gesetzt = ziel; }
  }
}

function gehe(wurzel) {
  if (wurzel.nodeType === 3) { tueText(wurzel); return; }
  if (wurzel.nodeType !== 1 && wurzel.nodeType !== 11) return;
  if (wurzel.nodeType === 1) tueElement(wurzel);
  wurzel.querySelectorAll('*').forEach(tueElement);
  const w = document.createTreeWalker(wurzel, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) tueText(n);
}

function beobachte() {
  if (observer) return;
  observer = new MutationObserver((liste) => {
    for (const m of liste) {
      if (m.type === 'characterData') tueText(m.target);
      else if (m.type === 'attributes') tueElement(m.target);
      else m.addedNodes.forEach(gehe);
    }
    observer.takeRecords(); // eigene Änderungen nicht noch einmal ansehen
  });
  observer.observe(document.documentElement, {
    subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTE,
  });
}

function wendeAn() {
  document.documentElement.lang = sprache;
  // Seitentitel wie jeder andere Textknoten (setzt eine Seite document.title neu, meldet das der Observer)
  const titel = document.querySelector('head > title');
  if (titel) gehe(titel);
  if (document.body) gehe(document.body);
}

// Bis das Wörterbuch da ist, bleibt die Seite unsichtbar (kein deutsches Aufblitzen), höchstens 1,5 s.
let verdeckt = null;
function verdecke() {
  if (verdeckt) return;
  document.documentElement.style.visibility = 'hidden';
  verdeckt = setTimeout(zeige, 1500);
}
function zeige() {
  clearTimeout(verdeckt);
  verdeckt = null;
  document.documentElement.style.removeProperty('visibility');
}

function sobaldBereit(fn) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn, { once: true });
  else fn();
}

let lauf = 0;
async function aktiviere(locale) {
  const nr = ++lauf;
  if (locale === STANDARD) {
    woerterbuch = null;
    sobaldBereit(() => { if (nr === lauf) { wendeAn(); zeige(); } });
    return;
  }
  try {
    const wb = await lade(locale);
    if (nr !== lauf) return;
    woerterbuch = wb;
    sobaldBereit(() => {
      if (nr !== lauf) return;
      wendeAn();
      beobachte();
      zeige();
    });
  } catch {
    // Ohne Wörterbuch bleibt die Seite deutsch, aber sichtbar
    zeige();
  }
}

/** Sprache wählen: merken, sofort anwenden, <html lang> setzen. Unbekannte Werte werden zu Deutsch. */
export function setzeSprache(locale) {
  const neu = spracheAus(locale);
  try { localStorage.setItem(SPEICHER_SCHLUESSEL, neu); } catch { /* privater Modus: nur für diese Seite */ }
  if (neu === sprache && (neu === STANDARD || woerterbuch)) return Promise.resolve(neu);
  sprache = neu;
  return aktiviere(neu).then(() => neu);
}

/** Sprache aus dem Konto (user.locale) übernehmen, wenn gesetzt und abweichend. */
export function gleicheMitKonto(locale) {
  if (istSprache(locale) && locale !== sprache) return setzeSprache(locale);
  return Promise.resolve(sprache);
}

// ---------- Start ----------
if (sprache !== STANDARD) {
  verdecke();
  aktiviere(sprache);
}

// navigation.js meldet die Antwort von GET /api/konto/ich (keine eigene Anfrage)
addEventListener('saldwell:ich', (e) => { gleicheMitKonto(e.detail?.user?.locale); });

// Anderer Tab hat die Sprache geändert: übernehmen
addEventListener('storage', (e) => {
  if (e.key === SPEICHER_SCHLUESSEL || e.key === null) {
    const neu = lies();
    if (neu !== sprache) { sprache = neu; aktiviere(neu); }
  }
});
