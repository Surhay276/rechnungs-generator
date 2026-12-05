// Reine Hilfsfunktionen für konto/export.html (ohne DOM, auch in Node testbar):
// API-Pfade, Zeitraum (Monat, Quartal, Jahr, frei), Mapping der DATEV-Antworten.
//
// Alle Feldzugriffe auf Antworten von /api/datev/* stehen NUR hier (map…-Funktionen und
// Anfragekörper). Weicht der Server (server/datev/README.md) ab, wird nur dieser Teil angepasst.
import { istTag, datumText } from './rechnungen-logik.js';

// ---------- API-Pfade ----------
const q = (v) => encodeURIComponent(String(v ?? ''));
export const PFADE = Object.freeze({
  ich: '/api/konto/ich',
  einstellungen: '/api/datev/einstellungen',
  // Nur Berater- und Mandantennummer: auch für den Steuerberater (server/datev/index.js)
  nummern: '/api/datev/nummern',
  vorschau: (von, bis) => `/api/datev/vorschau?von=${q(von)}&bis=${q(bis)}`,
  export: (von, bis) => `/api/datev/export?von=${q(von)}&bis=${q(bis)}`,
  exporte: '/api/datev/exporte',
  archiv: '/konto/archiv.html',
});

// ---------- Seiten: Export und DATEV-Daten (eigene Seite statt Pop-up) ----------
export const SEITEN = Object.freeze({ export: '/konto/export.html', datev: '/konto/datev.html' });
const NUMMERN_FELDER = ['beraternummer', 'mandantennummer'];

/** Adresse der Seite DATEV-Daten; optional mit dem Feld, das den Fokus bekommen soll. */
export function datevAdresse(feld) {
  return NUMMERN_FELDER.includes(feld) ? `${SEITEN.datev}?feld=${feld}` : SEITEN.datev;
}

/** Feld aus ?feld= (nur bekannte Namen, alles andere zählt nicht). */
export function feldAusAdresse(suche) {
  const f = new URLSearchParams(String(suche ?? '')).get('feld');
  return NUMMERN_FELDER.includes(f) ? f : null;
}

/** Nach dem Speichern zurück zum Export, dort erscheint „Gespeichert.“ */
export const EXPORT_NACH_SPEICHERN = `${SEITEN.export}?gespeichert=1`;
export const gespeichertAusAdresse = (suche) => new URLSearchParams(String(suche ?? '')).get('gespeichert') === '1';

// ---------- kleine Helfer ----------
const text = (v) => (v == null ? '' : String(v));
function ganz(v, ersatz = 0) {
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return Number(v.trim());
  return Number.isInteger(v) ? v : ersatz;
}
const ja = (v) => v === true || v === 1 || v === '1' || v === 'true';
const zwei = (n) => String(n).padStart(2, '0');

// ---------- Zeitraum ----------
export const ARTEN = Object.freeze(['monat', 'quartal', 'jahr', 'frei']);
export const MONATE = Object.freeze(['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']);

/** Schaltjahr nach gregorianischem Kalender. */
export const istSchaltjahr = (jahr) => (jahr % 4 === 0 && jahr % 100 !== 0) || jahr % 400 === 0;

/** Tage im Monat (monat 1 bis 12). */
export function tageImMonat(jahr, monat) {
  if (monat === 2) return istSchaltjahr(jahr) ? 29 : 28;
  return [4, 6, 9, 11].includes(monat) ? 30 : 31;
}

const tag = (jahr, monat, t) => `${String(jahr).padStart(4, '0')}-${zwei(monat)}-${zwei(t)}`;

/** Ganzer Monat als { von, bis } (YYYY-MM-DD). */
export function zeitraumMonat(jahr, monat) {
  return { von: tag(jahr, monat, 1), bis: tag(jahr, monat, tageImMonat(jahr, monat)) };
}

/** Quartal 1 bis 4. */
export function zeitraumQuartal(jahr, quartal) {
  const erster = (quartal - 1) * 3 + 1;
  return { von: tag(jahr, erster, 1), bis: tag(jahr, erster + 2, tageImMonat(jahr, erster + 2)) };
}

/** Ganzes Kalenderjahr. */
export const zeitraumJahr = (jahr) => ({ von: tag(jahr, 1, 1), bis: tag(jahr, 12, 31) });

/** Quartal (1 bis 4) eines Monats. */
export const quartalVon = (monat) => Math.floor((monat - 1) / 3) + 1;

/**
 * Vorbelegung: der letzte abgeschlossene Monat vor heute (YYYY-MM-DD, Berliner Kalendertag).
 * Im Januar ist das der Dezember des Vorjahres.
 */
export function letzterMonat(heute) {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(text(heute));
  const jahr = Number(m?.[1] ?? 2026);
  const monat = Number(m?.[2] ?? 1);
  return monat === 1 ? { jahr: jahr - 1, monat: 12 } : { jahr, monat: monat - 1 };
}

/**
 * Zeitraum aus einer Auswahl der Oberfläche.
 * auswahl: { art, jahr, monat, quartal, von, bis } → { ok: true, von, bis } oder { ok: false, fehler }.
 */
export function zeitraumAus(auswahl) {
  const a = auswahl ?? {};
  const jahr = ganz(a.jahr, NaN);
  const jahrOk = Number.isInteger(jahr) && jahr >= 2000 && jahr <= 2100;
  switch (a.art) {
    case 'monat': {
      const monat = ganz(a.monat, NaN);
      if (!jahrOk || !(monat >= 1 && monat <= 12)) return { ok: false, fehler: 'Bitte wähl Monat und Jahr.' };
      return { ok: true, ...zeitraumMonat(jahr, monat) };
    }
    case 'quartal': {
      const quartal = ganz(a.quartal, NaN);
      if (!jahrOk || !(quartal >= 1 && quartal <= 4)) return { ok: false, fehler: 'Bitte wähl Quartal und Jahr.' };
      return { ok: true, ...zeitraumQuartal(jahr, quartal) };
    }
    case 'jahr':
      if (!jahrOk) return { ok: false, fehler: 'Bitte wähl ein Jahr.' };
      return { ok: true, ...zeitraumJahr(jahr) };
    case 'frei': {
      const von = text(a.von);
      const bis = text(a.bis);
      if (!istTag(von) || !istTag(bis)) return { ok: false, fehler: 'Bitte wähl ein Start- und ein Enddatum.' };
      if (von > bis) return { ok: false, fehler: 'Das Enddatum liegt vor dem Startdatum.' };
      return { ok: true, von, bis };
    }
    default:
      return { ok: false, fehler: 'Bitte wähl einen Zeitraum.' };
  }
}

/** „01.11.2026 bis 30.11.2026“. */
export const zeitraumText = ({ von, bis }) => `${datumText(von)} bis ${datumText(bis)}`;

/** Jahre für die Auswahl: aktuelles Jahr und die fünf davor, neueste zuerst. */
export function jahreFuer(heute, anzahl = 6) {
  const jahr = Number(text(heute).slice(0, 4)) || 2026;
  return Array.from({ length: anzahl }, (_, i) => jahr - i);
}

// ---------- Mapping: Einstellungen ----------
export const KONTENRAHMEN = Object.freeze(['SKR03', 'SKR04']);
export const DEBITOREN = Object.freeze(['sammelkonto', 'jeKunde']);

function debitorenArt(v) {
  const s = text(v).toLowerCase();
  if (['jekunde', 'je_kunde', 'kunde', 'einzeln', 'personenkonten', 'personenkonto'].includes(s)) return 'jeKunde';
  return 'sammelkonto';
}

/** Nur Ziffern, ohne Leerzeichen (Berater- und Mandantennummer). */
export const nurZiffern = (v) => text(v).replace(/\s/g, '');

/** Beraternummer 1001 bis 9999999 (DATEV: 4 bis 7 Stellen), Mandantennummer 1 bis 99999. */
export function pruefeNummern({ beraternummer, mandantennummer }) {
  const fehler = {};
  const b = nurZiffern(beraternummer);
  const m = nurZiffern(mandantennummer);
  if (b && (!/^\d{4,7}$/.test(b) || Number(b) < 1001)) fehler.beraternummer = 'Die Beraternummer hat 4 bis 7 Ziffern.';
  if (m && (!/^\d{1,5}$/.test(m) || Number(m) < 1)) fehler.mandantennummer = 'Die Mandantennummer hat 1 bis 5 Ziffern.';
  return fehler;
}

/**
 * GET|PUT /api/datev/einstellungen → feste Namen. Der Server darf { datev: {...} } oder das Objekt
 * direkt schicken. roh behält alle weiteren Felder (Erlöskonten, Sachkontenlänge …), damit PUT nichts verliert.
 */
export function mapEinstellungen(antwort) {
  const d = antwort?.datev && typeof antwort.datev === 'object' ? antwort.datev : (antwort?.einstellungen ?? antwort ?? {});
  const kr = text(d.kontenrahmen).toUpperCase();
  return {
    beraternummer: text(d.beraternummer ?? d.beraterNummer ?? ''),
    mandantennummer: text(d.mandantennummer ?? d.mandantenNummer ?? ''),
    kontenrahmen: KONTENRAHMEN.includes(kr) ? kr : 'SKR03',
    debitoren: debitorenArt(d.debitoren ?? d.debitorenArt),
    zahlungen: ja(d.zahlungen ?? d.zahlungenExportieren ?? d.mitZahlungen),
    vollstaendig: Boolean(text(d.beraternummer ?? d.beraterNummer).trim() && text(d.mandantennummer ?? d.mandantenNummer).trim()),
    roh: d && typeof d === 'object' ? { ...d } : {},
  };
}

/** Eine kurze Zeile zu den DATEV-Daten auf der Export-Seite. */
export function datenKurz(e) {
  if (!e?.vollstaendig) return 'Berater- und Mandantennummer fehlen noch.';
  return `Beraternummer ${e.beraternummer} · Mandantennummer ${e.mandantennummer}`;
}

/**
 * Körper für PUT /api/datev/einstellungen (server/datev/README.md): flach, nur die Felder dieser Seite.
 * Der Server ändert nur die geschickten Felder, Erlöskonten und Co. bleiben also erhalten.
 * debitoren heißt dort 'sammel' | 'kunde', die Nummern sind Zahlen (leer = null).
 */
export function einstellungenKoerper(_roh, e) {
  const zahl = (v) => { const z = nurZiffern(v); return z ? Number(z) : null; };
  return {
    beraternummer: zahl(e.beraternummer),
    mandantennummer: zahl(e.mandantennummer),
    kontenrahmen: KONTENRAHMEN.includes(e.kontenrahmen) ? e.kontenrahmen : 'SKR03',
    debitoren: e.debitoren === 'jeKunde' ? 'kunde' : 'sammel',
    zahlungen: Boolean(e.zahlungen),
  };
}

// ---------- Mapping: Vorschau ----------
/** Eine Warnung als Text: Zeichenkette oder { text | meldung | message, rechnung | nummer }. */
function warnungText(w) {
  if (typeof w === 'string') return w;
  const t = text(w?.text ?? w?.meldung ?? w?.message ?? w?.titel);
  const nr = text(w?.nummer ?? w?.rechnung ?? w?.number);
  return nr && t && !t.includes(nr) ? `${nr}: ${t}` : t;
}

/** GET /api/datev/vorschau → { anzahl, netto, steuer, brutto (Cent), warnungen: [Text] }. */
export function mapVorschau(antwort) {
  const s = antwort?.summen ?? {};
  return {
    anzahl: Math.max(0, ganz(antwort?.anzahl)),
    netto: ganz(s.netto ?? s.nettoCents),
    steuer: ganz(s.steuer ?? s.steuerCents),
    brutto: ganz(s.brutto ?? s.bruttoCents),
    warnungen: (Array.isArray(antwort?.warnungen) ? antwort.warnungen : []).map(warnungText).filter(Boolean),
  };
}

// ---------- Mapping: letzte Exporte ----------
/** GET /api/datev/exporte → [{ id, von, bis, anzahl, zeit, wer }], neueste zuerst. */
export function mapExporte(antwort) {
  const liste = Array.isArray(antwort?.exporte) ? antwort.exporte : (Array.isArray(antwort) ? antwort : []);
  return liste.map((x) => ({
    id: text(x?.id),
    von: text(x?.von ?? x?.periodFrom ?? x?.period_from).slice(0, 10),
    bis: text(x?.bis ?? x?.periodTo ?? x?.period_to).slice(0, 10),
    anzahl: Math.max(0, ganz(x?.anzahl ?? x?.invoiceCount ?? x?.invoice_count)),
    zeit: text(x?.zeit ?? x?.erstelltAm ?? x?.createdAt ?? x?.created_at),
    // erstelltVon kommt vom Server als { id, email }; nie das Objekt selbst anzeigen
    wer: text(x?.wer ?? x?.email ?? x?.erstelltVon?.email ?? (typeof x?.erstelltVon === 'string' ? x.erstelltVon : '')),
  })).sort((a, b) => b.zeit.localeCompare(a.zeit));
}

/** Dateiname aus Content-Disposition, sonst ein sinnvoller Ersatz. */
export function dateiname(contentDisposition, { von, bis }) {
  const h = text(contentDisposition);
  const stern = /filename\*=UTF-8''([^;]+)/i.exec(h);
  if (stern) {
    try { return decodeURIComponent(stern[1].trim()); } catch { /* weiter unten */ }
  }
  const einfach = /filename="?([^";]+)"?/i.exec(h);
  if (einfach) return einfach[1].trim();
  return `DATEV_${text(von).replaceAll('-', '')}_${text(bis).replaceAll('-', '')}.zip`;
}

/** Fehler beim Export einordnen: 'einstellungen' | 'abgemeldet' | 'plan' | 'sonst'. */
export function exportFehlerArt(err) {
  if (err?.status === 401) return 'abgemeldet';
  if (err?.status === 402 || err?.code === 'plan_required') return 'plan';
  if (err?.code === 'datev_settings_missing') return 'einstellungen';
  if (err?.status === 403 && err?.code === 'read_only') return 'nurLesen';
  return 'sonst';
}

export { datumText };

/** Körper für PUT /api/datev/nummern (Steuerberater): nur die zwei Nummern. */
export function nummernKoerper(e) {
  const zahl = (v) => { const z = nurZiffern(v); return z ? Number(z) : null; };
  return { beraternummer: zahl(e.beraternummer), mandantennummer: zahl(e.mandantennummer) };
}
