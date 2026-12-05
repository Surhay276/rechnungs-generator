// Reine Logik der Seite „Cloud-Backup“ (konto/cloud.html), ohne DOM, damit sie in Node testbar ist.
// Zahlen der Nutzung aus GET /api/dashboard (backup, naechsterReset), Texte über backupTexte()
// aus dashboard-logik.js (eine Quelle mit der Übersicht). Liste aus GET /api/rechnungen.
import { backupTexte, datumText } from './dashboard-logik.js';
import { TARIFE, NAECHSTER, ABO_URL, aboUrl } from './tarife.js';

export const PFADE = Object.freeze({
  ich: '/api/konto/ich',
  dashboard: '/api/dashboard',
  rechnungen: '/api/rechnungen',
  /** Rechnung im Editor öffnen (wie PFADE.editor in rechnungen-logik.js). */
  editor: (clientId) => `/?rechnung=${encodeURIComponent(String(clientId ?? ''))}`,
});

export const PREISE_URL = ABO_URL;
/** Ab diesem Anteil (in Prozent) erscheint ein Hinweis auf den nächsten Tarif. Vorher nie. */
export const UPGRADE_AB_PROZENT = 80;
/** So viele Zeilen zeigt die Liste auf einmal, „Weitere anzeigen“ holt die nächsten. */
export const SEITE = 25;

const zahl = (n) => new Intl.NumberFormat('de-DE').format(n);

/**
 * Inhalt der Nutzungskarte.
 * @param {object} d Antwort von GET /api/dashboard (nur backup und naechsterReset werden gelesen)
 * @param {{ nurLesen?: boolean }} [o] Steuerberatung: kein Tarif-Hinweis (sie bucht keinen Tarif)
 * @returns {{ titel: string, zeile: string, prozent: number, genutzt: number, grenze: number, voll: boolean,
 *   tarif: string, gesamt: string, hinweis: null | { text: string, link: string, href: string } }}
 */
export function nutzungKarte(d, { nurLesen = false } = {}) {
  const b = d?.backup ?? {};
  const t = backupTexte(b, d?.naechsterReset);
  const plan = TARIFE[b.plan] ? b.plan : 'free';
  const reset = datumText(d?.naechsterReset);
  const zeile = t.voll
    ? `Diesen Monat voll. Gesicherte Rechnungen bleiben erhalten.${reset ? ` Ab ${reset} geht es weiter.` : ''}`
    : t.hinweis;
  const gesichert = Math.max(0, Number(b.gesichert) || 0);
  const gesamt = gesichert === 1 ? 'Insgesamt 1 Rechnung gesichert' : `Insgesamt ${zahl(gesichert)} Rechnungen gesichert`;
  let hinweis = null;
  const naechster = TARIFE[NAECHSTER[plan]];
  if (!nurLesen && naechster && t.genutzt * 100 >= UPGRADE_AB_PROZENT * t.grenze) {
    hinweis = {
      text: `Mit ${naechster.name} sicherst du bis zu ${zahl(naechster.grenze)} Rechnungen im Monat.`,
      link: 'Preise ansehen',
      href: aboUrl(NAECHSTER[plan]),
    };
  }
  return {
    titel: t.titel, zeile, prozent: t.prozent, genutzt: t.genutzt, grenze: t.grenze, voll: t.voll,
    tarif: TARIFE[plan].name, gesamt, hinweis,
  };
}

/** Zeitpunkt zum Sortieren: abgeschlossen am, sonst Rechnungsdatum, sonst letzte Änderung. */
function zeitpunkt(r) {
  for (const w of [r?.finalizedAt, r?.issueDate, r?.updatedAt]) {
    const t = Date.parse(String(w ?? ''));
    if (Number.isFinite(t)) return t;
  }
  return 0;
}

/**
 * Gesicherte Rechnungen aus GET /api/rechnungen: nur abgeschlossene (Entwürfe zählen nicht zur Sicherung),
 * neueste zuerst. Jede Zeile: { clientId, nummer, kunde, datum, betragCents, waehrung, href }.
 */
export function gesicherteRechnungen(antwort) {
  const liste = Array.isArray(antwort?.rechnungen) ? antwort.rechnungen : (Array.isArray(antwort) ? antwort : []);
  return liste
    .filter((r) => r?.status === 'erstellt' && r?.clientId)
    .sort((a, b) => zeitpunkt(b) - zeitpunkt(a))
    .map((r) => ({
      clientId: String(r.clientId),
      nummer: String(r.number ?? '').trim() || 'Ohne Nummer',
      kunde: String(r.customerName ?? '').trim() || 'Ohne Kunde',
      datum: datumText(r.issueDate ?? r.finalizedAt ?? ''),
      betragCents: r.totalGrossCents ?? null,
      waehrung: r.currency || 'EUR',
      href: PFADE.editor(r.clientId),
    }));
}

/** Unterzeile der Liste: „14 Rechnungen“ bzw. „1 Rechnung“. */
export function anzahlText(n) {
  return n === 1 ? '1 Rechnung' : `${zahl(n)} Rechnungen`;
}
