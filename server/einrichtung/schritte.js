// Reine Logik der Einrichtung (Konto-Onboarding), ohne Datenbank und ohne Fastify.
//
// Schritte und woher ihr Stand kommt:
//   uebernahme      gespeichert: Wahl "Daten aus diesem Browser übernehmen" (ja oder nein).
//                   Nur sichtbar, wenn gewählt wurde (der Server weiß nicht, ob es Gastdaten gab).
//   firma           abgeleitet: Mindestangaben vollständig (shared/firma-minimum.js, § 14 UStG)
//   bezahlung       abgeleitet: IBAN eingetragen, oder ausdrücklich als erledigt gespeichert (optional)
//   erste-rechnung  abgeleitet: mindestens eine abgeschlossene Rechnung der Firma
// Gespeichert wird nur, was sich nicht ableiten lässt (users.onboarding, siehe 007_einrichtung.sql).
import { mindestangabenVollstaendig } from '../../shared/firma-minimum.js';

export const SCHLUESSEL = Object.freeze(['uebernahme', 'firma', 'bezahlung', 'erste-rechnung']);
export const OPTIONAL = Object.freeze(new Set(['bezahlung']));
/** Schritte, die nur abgeleitet werden: ein gespeichertes "erledigt" zählt dort nicht. */
const NUR_ABGELEITET = new Set(['firma', 'erste-rechnung']);
export const UEBERNAHME_WERTE = Object.freeze(['ja', 'nein']);

const istObjekt = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const gefuellt = (x) => typeof x === 'string' && x.trim() !== '';

/**
 * Gespeicherten Stand (JSON-Spalte) robust lesen. Unbekanntes fällt weg.
 * @returns {{ erledigt: string[], ausgeblendet: boolean, gestartet: boolean, uebernahme: 'ja'|'nein'|null }}
 */
export function leseGespeichert(wert) {
  const z = istObjekt(wert) ? wert : {};
  const erledigt = Array.isArray(z.erledigt)
    ? [...new Set(z.erledigt.filter((k) => SCHLUESSEL.includes(k)))]
    : [];
  return {
    erledigt,
    ausgeblendet: z.ausgeblendet === true,
    gestartet: z.gestartet === true,
    uebernahme: UEBERNAHME_WERTE.includes(z.uebernahme) ? z.uebernahme : null,
  };
}

/**
 * Wendet eine Änderung (Body von PUT /api/konto/einrichtung) auf den gespeicherten Stand an.
 * erledigt wird ergänzt (nie entfernt), ausgeblendet und uebernahme werden gesetzt.
 * gestartet (Einrichtung einmal geöffnet) lässt sich nur setzen, nicht zurücknehmen.
 */
export function aendere(gespeichert, aenderung = {}, jetzt = new Date()) {
  const alt = leseGespeichert(gespeichert);
  const erledigt = new Set(alt.erledigt);
  for (const k of aenderung.erledigt ?? []) if (SCHLUESSEL.includes(k)) erledigt.add(k);
  const uebernahme = UEBERNAHME_WERTE.includes(aenderung.uebernahme) ? aenderung.uebernahme : alt.uebernahme;
  const neu = {
    erledigt: SCHLUESSEL.filter((k) => erledigt.has(k)),
    ausgeblendet: typeof aenderung.ausgeblendet === 'boolean' ? aenderung.ausgeblendet : alt.ausgeblendet,
    gestartet: alt.gestartet || aenderung.gestartet === true,
    aktualisiert: jetzt.toISOString(),
  };
  if (uebernahme) neu.uebernahme = uebernahme;
  // Ansicht der Übersicht (ansicht.js) gehört nicht zur Einrichtung, bleibt aber erhalten
  if (istObjekt(gespeichert) && istObjekt(gespeichert.ansicht)) neu.ansicht = gespeichert.ansicht;
  return neu;
}

/**
 * Stand aller Schritte für die Oberfläche.
 * @param {object} p
 * @param {object|null} p.settings     Einstellungen der Firma (companies.settings)
 * @param {boolean}     p.hatErstellte mindestens eine abgeschlossene Rechnung
 * @param {object|null} p.gespeichert  users.onboarding
 * @returns {{ schritte: { key: string, erledigt: boolean, optional: boolean }[], ausgeblendet: boolean, gestartet: boolean, fertig: boolean }}
 */
export function berechneSchritte({ settings = null, hatErstellte = false, gespeichert = null } = {}) {
  const g = leseGespeichert(gespeichert);
  const s = istObjekt(settings) ? settings : {};
  const abgeleitet = {
    uebernahme: g.uebernahme !== null,
    firma: mindestangabenVollstaendig(s),
    bezahlung: gefuellt(s.company?.iban),
    'erste-rechnung': Boolean(hatErstellte),
  };
  const schritte = SCHLUESSEL
    .filter((key) => key !== 'uebernahme' || g.uebernahme !== null)
    .map((key) => ({
      key,
      erledigt: abgeleitet[key] || (!NUR_ABGELEITET.has(key) && g.erledigt.includes(key)),
      optional: OPTIONAL.has(key),
    }));
  return { schritte, ausgeblendet: g.ausgeblendet, gestartet: g.gestartet, fertig: schritte.every((x) => x.erledigt) };
}

/**
 * Soll die Übersicht zuerst in die Einrichtung (/konto/willkommen.html) führen?
 * Nur einmal je Firma: solange die Einrichtung für diese Firma nie geöffnet wurde
 * (companies.einrichtung_gesehen_at, Migration 015) und ihre Mindestangaben fehlen.
 * Wer sie einmal gesehen (und z. B. „Später“ gewählt) hat, landet wieder auf der Übersicht.
 * Ohne Angabe zur Firma (gesehen undefined) gilt die alte Regel: nur, solange die Person noch nichts gespeichert hat.
 * @param {{ gespeichert?: unknown, settings?: object|null, gesehen?: boolean }} p
 */
export function sollZurEinrichtung({ gespeichert = null, settings = null, gesehen } = {}) {
  if (mindestangabenVollstaendig(istObjekt(settings) ? settings : {})) return false;
  if (typeof gesehen === 'boolean') return !gesehen;
  // Schon einmal etwas gespeichert (Karte ausgeblendet, Wahl getroffen, Schritt erledigt): kein Neuling mehr
  return !istObjekt(gespeichert);
}

/**
 * Wohin die Umleitung führt: beim ersten Mal (noch nichts gespeichert) in die ganze Einrichtung mit der
 * Frage nach Daten aus dem Browser, für jede weitere Firma in die Schritte für eine neue Firma (?firma=neu).
 */
export function einrichtungsZiel(gespeichert, basis = '/konto/willkommen.html') {
  return istObjekt(gespeichert) ? `${basis}?firma=neu` : basis;
}

/** Name für companies.name aus den Einstellungen: getrimmt, höchstens 200 Zeichen, sonst null. */
export function firmenNameAus(settings) {
  const name = istObjekt(settings) && istObjekt(settings.company) ? settings.company.name : null;
  if (!gefuellt(name)) return null;
  return [...name.trim().replace(/\s+/g, ' ')].slice(0, 200).join('');
}
