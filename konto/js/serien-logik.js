// Reine Logik für konto/serien.html (ohne DOM, auch in Node testbar):
// Rechnungen als Vorlage für eine neue Serie, beendete Serien, „Jetzt erstellen“ ersetzt den nächsten Termin.
import { INTERVALL_MONATE, plusMonate } from './angebote-felder.js';

const text = (w) => (w == null ? '' : String(w));

/**
 * Antwort von GET /api/rechnungen als Vorlagen: ohne Stornos, neueste zuerst.
 * @returns {{ clientId, nummer, kunde, datum, bruttoCent: number|null, waehrung, entwurf: boolean }[]}
 */
export function vorlagenAus(antwort) {
  const liste = Array.isArray(antwort?.rechnungen) ? antwort.rechnungen : [];
  return liste
    .filter((r) => r && text(r.clientId) && r.kind !== 'storno')
    .map((r) => ({
      clientId: text(r.clientId),
      nummer: text(r.number),
      kunde: text(r.customerName),
      datum: /^\d{4}-\d{2}-\d{2}/.exec(text(r.issueDate))?.[0] ?? '',
      bruttoCent: Number.isSafeInteger(Number(r.totalGrossCents)) && r.totalGrossCents !== null ? Number(r.totalGrossCents) : null,
      waehrung: text(r.currency) || 'EUR',
      entwurf: r.status === 'entwurf',
    }))
    .sort((a, b) => (b.datum || '').localeCompare(a.datum || '') || b.nummer.localeCompare(a.nummer));
}

/** Suche über Kunde und Nummer (ohne Groß/Klein). */
export function filterVorlagen(liste, suche) {
  const s = text(suche).trim().toLocaleLowerCase('de');
  if (!s) return liste;
  return liste.filter((r) => `${r.kunde} ${r.nummer}`.toLocaleLowerCase('de').includes(s));
}

/** Beendet: pausiert und das Enddatum liegt vor dem nächsten Termin (oder vor heute). */
export function istBeendet(serie, heute) {
  if (serie.aktiv || !serie.endDatum) return false;
  return serie.endDatum < (serie.naechstesDatum || heute) || serie.endDatum < heute;
}

/** Ersetzt „Jetzt erstellen“ den nächsten Termin? Ja, wenn er ab heute innerhalb eines Intervalls liegt (wie der Server). */
export function ersetztTermin(serie, heute) {
  const n = serie.naechstesDatum;
  if (!n || n < heute) return false;
  const monate = (INTERVALL_MONATE[serie.intervall] ?? 1) * Math.max(1, Number(serie.anzahl) || 1);
  return n <= plusMonate(heute, monate);
}
