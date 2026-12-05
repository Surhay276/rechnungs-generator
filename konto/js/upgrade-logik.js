// Ruhige Upgrade-Hinweise im Konto: reine Logik ohne DOM, läuft im Browser (upgrade-ui.js) und in Node
// (server/test/upgrade-logik.test.js).
//
// Regeln (wie bei Sana, Browserbase und Teachable gesehen, ohne Dark Patterns nach UWG und DSA):
// - Free sieht unten in der Navigation eine kleine Tarif-Karte mit Nutzung und einem Link „Upgrade“.
// - Plus sieht dort nur dezent „Pro ansehen“, Pro und die Steuerberatung sehen keinen Hinweis.
// - Höchstens ein Hinweis pro Bildschirm: ist eine gesperrte Funktion sichtbar (Kasten .r-plan) oder hat die
//   Seite selbst einen Tarif-Hinweis (Cloud-Backup), schweigt die Karte.
// - Nie beim Arbeiten (Editor, Senden), nie als Pop-up, kein Countdown, keine erfundene Knappheit.
// - Wegklicken gilt 14 Tage (localStorage, Schlüssel PAUSE_SCHLUESSEL). Ganz abschalten und wieder
//   einschalten geht auf der Übersicht unter „Anpassen“ (Schalter „Tarif-Hinweis“, ansicht-logik.js).
import { TARIFE, NAECHSTER } from './tarife.js';

export const PREISE_URL = 'https://saldwell.de/preise/';
export const PAUSE_SCHLUESSEL = 'saldwell:upgrade:aus';
export const PAUSE_TAGE = 14;
const TAG_MS = 864e5;
const STB = 'accountant';

// Seiten, auf denen gearbeitet wird oder die selbst schon einen Tarif-Hinweis zeigen: dort keine Karte mit Upgrade
const OHNE_HINWEIS = new Set(['/', '/index.html', '/konto/senden.html', '/konto/cloud.html']);

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const zahl = (n) => new Intl.NumberFormat('de-DE').format(n);

/** Tarif-Schlüssel ('free', 'plus', 'pro') oder null, wenn unbekannt. */
export function tarifVon(plan) {
  return Object.hasOwn(TARIFE, plan ?? '') ? plan : null;
}

/** Monatsname aus 'YYYY-MM', sonst leer. */
export function monatAus(monat) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(monat ?? ''));
  return m ? MONATE[Number(m[2]) - 1] ?? '' : '';
}

/**
 * Inhalt der Tarif-Karte unten in der Navigation.
 * @param {{ plan?: string, erstellt?: number, grenze?: number, monat?: string }} stand  aus GET /api/nutzung
 * @param {{ rolle?: string|null }} [kontext]
 * @returns {{ tarif: string, tarifName: string, zeile: string, prozent: number, voll: boolean,
 *   upgrade: { ziel: string, text: string, ton: 'normal'|'dezent', href: string } | null }}
 */
export function tarifKarte(stand = {}, { rolle = null } = {}) {
  const tarif = tarifVon(stand?.plan) ?? 'free';
  const grenze = Number.isInteger(stand?.grenze) && stand.grenze > 0 ? stand.grenze : TARIFE[tarif].grenze;
  const erstellt = Math.max(0, Math.trunc(Number(stand?.erstellt) || 0));
  const genutzt = Math.min(erstellt, grenze);
  const monat = monatAus(stand?.monat);
  const zeile = `${zahl(erstellt)} von ${zahl(grenze)} Sicherungen ${monat ? `im ${monat}` : 'diesen Monat'}`;
  const ziel = rolle === STB ? null : NAECHSTER[tarif] ?? null;
  const upgrade = ziel
    ? (tarif === 'free'
      ? { ziel, text: `${TARIFE[ziel].name} ansehen`, ton: 'normal', href: PREISE_URL }
      : { ziel, text: `${TARIFE[ziel].name} ansehen`, ton: 'dezent', href: PREISE_URL })
    : null;
  return {
    tarif, tarifName: TARIFE[tarif].name, zeile,
    prozent: Math.round((genutzt * 100) / grenze), voll: erstellt >= grenze, upgrade,
  };
}

/** Zeitpunkt (ms) aus dem gespeicherten Wert; null, wenn leer oder kaputt. */
export function pauseAus(wert) {
  const n = Number(wert);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Wurde der Hinweis in den letzten 14 Tagen weggeklickt? Ein Zeitpunkt in der Zukunft zählt nicht (Uhr verstellt). */
export function pausiert(wert, jetzt = Date.now()) {
  const am = pauseAus(wert);
  if (am == null || am > jetzt) return false;
  return jetzt - am < PAUSE_TAGE * TAG_MS;
}

/** Seite ohne Upgrade-Hinweis (Editor, Senden, Cloud-Backup mit eigenem Hinweis)? */
export function ruhigeSeite(pfad = '') {
  const p = String(pfad).split(/[?#]/)[0];
  return OHNE_HINWEIS.has(p);
}

/**
 * Darf die Karte ihren Upgrade-Link zeigen? Höchstens ein Hinweis pro Bildschirm.
 * @param {{ karte: ReturnType<typeof tarifKarte>|null, pfad?: string, pause?: unknown, sperreSichtbar?: boolean, abgeschaltet?: boolean, jetzt?: number }} p
 */
export function upgradeZeigen({ karte, pfad = '', pause = null, sperreSichtbar = false, abgeschaltet = false, jetzt = Date.now() }) {
  if (!karte?.upgrade) return false;
  if (abgeschaltet) return false;
  if (ruhigeSeite(pfad)) return false;
  if (sperreSichtbar) return false;
  return !pausiert(pause, jetzt);
}

/**
 * Texte für eine gesperrte Funktion (Kasten .r-plan): Chip und Knopf. Der Zieltarif steht im Linktext
 * („Plus ansehen“, „Pro ansehen“) oder im Satz („geht mit Saldwell Pro“); ohne Angabe Plus.
 */
export function sperreTexte(...texte) {
  const alles = texte.filter(Boolean).join(' ');
  const ziel = /\bPro\b/.test(alles) ? 'pro' : 'plus';
  return { ziel, chip: TARIFE[ziel].name, knopf: `${TARIFE[ziel].name} ansehen` };
}
