// Gemeinsame Logik zum Senden einer Rechnung (Seite konto/senden.html): Adresse der Seite für alle Einstiege
// (Rechnungsliste, Übersicht), sicherer Rücksprung, Prüfung der Felder, Anhang-Zeile und der Hinweis nach dem Senden.
// Reine Funktionen ohne DOM; Zugriff auf sessionStorage nur über die übergebene Ablage.
import { sicheresZiel } from './formular.js';

export const SEITE = '/konto/senden.html';
export const STANDARD_ZURUECK = '/konto/rechnungen.html';
/** Schlüssel in sessionStorage: Hinweis „Gesendet an …“ für die Seite, auf die es nach dem Senden geht. */
export const HINWEIS_KEY = 'saldwell:senden:hinweis';

/** Rücksprungziel aus ?zurueck= (nur eigene Konto-Pfade, nie die Sende-Seite selbst), sonst die Rechnungsliste. */
export function rueckZiel(wert) {
  const ziel = sicheresZiel(wert, STANDARD_ZURUECK);
  if (!ziel.startsWith('/konto/') || ziel.split(/[?#]/)[0] === SEITE) return STANDARD_ZURUECK;
  return ziel;
}

/**
 * Adresse der Sende-Seite für eine Rechnung, z. B. /konto/senden.html?id=abc&zurueck=%2Fkonto%2F
 * @param {string} clientId
 * @param {string} [zurueck] Pfad (mit Query), auf den Zurück und der Erfolg führen
 */
export function sendenUrl(clientId, zurueck) {
  const teile = [`id=${encodeURIComponent(String(clientId ?? ''))}`];
  if (zurueck) {
    const ziel = rueckZiel(zurueck);
    if (ziel !== STANDARD_ZURUECK) teile.push(`zurueck=${encodeURIComponent(ziel)}`);
  }
  return `${SEITE}?${teile.join('&')}`;
}

/** Liest ?id= und ?zurueck= aus location.search. */
export function leseAdresse(suche) {
  const p = new URLSearchParams(suche ?? '');
  const id = String(p.get('id') ?? '').trim();
  // frisch=1: kommt direkt aus dem Editor nach dem Abschluss, der Abgleich kann noch einen Moment brauchen
  return { id: id.length > 0 && id.length <= 100 ? id : '', zurueck: rueckZiel(p.get('zurueck')), frisch: p.get('frisch') === '1' };
}

// Wie das Feld type="email" im Browser, der Server prüft danach noch strenger
const ADRESSE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Prüft An und Betreff wie bisher im Dialog.
 * texte enthält für jedes ungültige Feld seinen Text (steht direkt unter dem Feld).
 * @returns {{ ok: boolean, feld: 'an'|'betreff'|null, text: string, ungueltig: string[], texte: Record<string, string> }}
 */
export function pruefeFelder({ an, betreff }) {
  const texte = {};
  const a = String(an ?? '').trim();
  if (!a || !ADRESSE.test(a)) texte.an = 'Bitte trag eine gültige E-Mail-Adresse ein.';
  if (!String(betreff ?? '').trim()) texte.betreff = 'Bitte trag einen Betreff ein.';
  const ungueltig = Object.keys(texte);
  if (!ungueltig.length) return { ok: true, feld: null, text: '', ungueltig, texte };
  const feld = ungueltig[0];
  return { ok: false, feld, text: texte[feld], ungueltig, texte };
}

/**
 * Dateien, die an der Mail hängen (Anhang-Zeile). anhang: 'pdf' | 'xml' | 'beide'.
 * @param {string} anhang
 * @param {{ pdfName: string, xmlName: string }} namen
 * @returns {{ name: string, art: string }[]}
 */
export function anhangDateien(anhang, { pdfName, xmlName }) {
  const pdf = { name: pdfName || 'Rechnung.pdf', art: 'PDF mit E-Rechnung' };
  const xml = { name: xmlName || 'Rechnung.xml', art: 'XRechnung' };
  if (anhang === 'xml') return [xml];
  if (anhang === 'beide') return [pdf, xml];
  return [pdf];
}

/** Kopfzeile unter dem Titel: Nummer · Kunde. */
export const kopfZeile = (r) => [r?.nummer || 'Ohne Nummer', r?.kunde].filter(Boolean).join(' · ');

/** Hinweis für die nächste Seite merken (sessionStorage oder Ersatz). */
export function merkeHinweis(ablage, text) {
  try { ablage?.setItem(HINWEIS_KEY, String(text ?? '')); } catch { /* dann ohne Hinweis */ }
}

/** Gemerkten Hinweis genau einmal holen. */
export function nimmHinweis(ablage) {
  try {
    const text = ablage?.getItem(HINWEIS_KEY) ?? null;
    if (text != null) ablage.removeItem(HINWEIS_KEY);
    return text ? text.slice(0, 300) : null;
  } catch {
    return null;
  }
}

/** Wartezeiten, bis eine eben abgeschlossene Rechnung in der Cloud als abgeschlossen ankommt (Abgleich im Takt). */
export const FRISCH_WARTEN_MS = Object.freeze([800, 1500, 2500, 3500]);

/** Editor-Adresse, die den vorhandenen Storno-Ablauf für diese Rechnung startet (cloud-bruecke.js, ?storno=). */
export const stornoEditorUrl = (clientId) => `/?storno=${encodeURIComponent(String(clientId ?? ''))}`;
