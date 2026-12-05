// Stammdaten der Firma in den Einstellungen: Name, Anschrift, Steuernummer, USt-IdNr., Bank (IBAN),
// Register, Kontakt und die Wahl Kleinunternehmer (§ 19 UStG). Diese Angaben stehen auf jeder Rechnung
// und darf nur der Inhaber ändern. Mitarbeiter speichern die übrigen Einstellungen (Nummernkreis,
// Design, Logo) weiter, solange die Stammdaten gleich bleiben.
import { istObjekt } from './spalten.js';

/** Schlüssel unter settings.company, die nicht zu den Stammdaten zählen (Gestaltung). */
const KEINE_STAMMDATEN = new Set(['logo']);

/** Leere Werte gelten als „nicht gesetzt“ (die Gratis-App ergänzt gern leere Felder). */
const leer = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/** Wert in eine vergleichbare Form bringen: Schlüssel sortiert, leere Werte weg, Text getrimmt. */
function normal(wert) {
  if (Array.isArray(wert)) return wert.map(normal);
  if (istObjekt(wert)) {
    const aus = {};
    for (const k of Object.keys(wert).sort()) {
      if (leer(wert[k])) continue;
      aus[k] = normal(wert[k]);
    }
    return aus;
  }
  return typeof wert === 'string' ? wert.trim() : wert;
}

/** Nur die Stammdaten aus den Einstellungen, in vergleichbarer Form. */
export function stammdatenAus(settings) {
  const s = istObjekt(settings) ? settings : {};
  const company = {};
  if (istObjekt(s.company)) {
    for (const [k, v] of Object.entries(s.company)) if (!KEINE_STAMMDATEN.has(k)) company[k] = v;
  }
  return JSON.stringify(normal({ company, kleinunternehmer: Boolean(s.kleinunternehmer) }));
}

/** true, wenn sich die Stammdaten zwischen zwei Ständen der Einstellungen unterscheiden. */
export const stammdatenGeaendert = (vorher, nachher) => stammdatenAus(vorher) !== stammdatenAus(nachher);
