// Reine Hilfsfunktionen für die Mahnungen in konto/rechnungen.html (ohne DOM, auch in Node testbar):
// API-Pfade, Mapping der Antworten von /api/mahnungen/*, Anfragekörper und Texte.
//
// Alle Feldzugriffe auf Antworten von /api/mahnungen/* stehen NUR hier. Weicht der Server
// (server/mahnung/README.md) ab, wird nur dieser Teil angepasst.
import { datumText, centAusText, centAlsEingabe } from './rechnungen-logik.js';

// ---------- API-Pfade ----------
const id = (v) => encodeURIComponent(String(v ?? ''));
export const PFADE = Object.freeze({
  einstellungen: '/api/mahnungen/einstellungen',
  mahnung: (clientId) => `/api/mahnungen/${id(clientId)}`,
  vorschau: (clientId) => `/api/mahnungen/${id(clientId)}/vorschau.pdf`,
  pdf: (clientId, noticeId) => `/api/mahnungen/${id(clientId)}/${id(noticeId)}/pdf`,
  pause: (clientId) => `/api/mahnungen/${id(clientId)}/pause`,
});

// ---------- kleine Helfer ----------
const text = (v) => (v == null ? '' : String(v));
function ganz(v, ersatz = 0) {
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return Number(v.trim());
  return Number.isInteger(v) ? v : ersatz;
}
const ja = (v) => v === true || v === 1 || v === '1' || v === 'true';
/** Erster vorhandener Wert (nicht null/undefined). */
const erst = (...werte) => werte.find((w) => w != null);

export const MAX_STUFE = 3;

// ---------- Texte ----------
/** „1. Mahnung“ … „3. Mahnung“, 0: leer. */
export const stufeText = (stufe) => (stufe >= 1 && stufe <= MAX_STUFE ? `${stufe}. Mahnung` : '');

/** Zinssatz in Basispunkten als Prozent: 912 → „9,12 %“. Nur ganze Zahlen. */
export function satzText(bp) {
  const n = Math.max(0, ganz(bp));
  return `${Math.floor(n / 100)},${String(n % 100).padStart(2, '0')} %`;
}

// ---------- Mapping: Mahnstand einer Rechnung ----------
function mapVerlaufEintrag(v) {
  return {
    id: text(erst(v?.id, v?.noticeId)),
    stufe: Math.max(0, ganz(erst(v?.stufe, v?.level))),
    zeit: text(erst(v?.zeit, v?.erstelltAm, v?.createdAt, v?.created_at)),
    summe: ganz(erst(v?.summe, v?.summeCents, v?.totalCents, v?.total_cents)),
    an: text(erst(v?.an, v?.empfaenger, v?.recipient)),
    automatisch: ja(erst(v?.automatisch, v?.automatic)),
    ok: erst(v?.status, '') !== 'fehler',
  };
}

/**
 * GET /api/mahnungen/:clientId → feste Namen.
 * naechste ist null, wenn keine weitere Stufe mehr geht (alle drei verschickt).
 * heute (YYYY-MM-DD) und faellig (Fälligkeit der Rechnung) dienen als Ersatz für den Zinszeitraum.
 */
export function mapMahnung(antwort, { heute = '', faellig = '' } = {}) {
  const n = antwort?.naechste;
  let naechste = null;
  if (n && typeof n === 'object') {
    naechste = {
      stufe: Math.min(MAX_STUFE, Math.max(1, ganz(erst(n.stufe, n.level), 1))),
      offen: ganz(erst(n.offen, n.offenCents)),
      zinsen: ganz(erst(n.zinsen, n.zinsenCents)),
      satzBp: Math.max(0, ganz(erst(n.satzBp, n.zinssatzBp))),
      zinsVon: text(erst(n.zinsenVon, n.zinsVon, n.zinsenAb, tagNach(faellig))).slice(0, 10),
      zinsBis: text(erst(n.zinsenBis, n.zinsBis, heute)).slice(0, 10),
      zinsHinweis: text(erst(n.zinsHinweis, n.satzHinweis, n.hinweis, '')),
      pauschale: ganz(erst(n.pauschale, n.pauschaleCents)),
      gebuehr: ganz(erst(n.gebuehr, n.gebuehrCents)),
      summe: ganz(erst(n.summe, n.summeCents)),
      zahlbarBis: text(erst(n.zahlbarBis, '')).slice(0, 10),
      ab: text(erst(n.ab, '')).slice(0, 10),
      waehrung: text(erst(n.waehrung, n.currency, antwort?.waehrung, 'EUR')),
    };
    // Fehlt die Summe, rechnet die Oberfläche sie aus den Teilen (ganze Cent)
    if (erst(n.summe, n.summeCents) == null) naechste.summe = naechste.offen + naechste.zinsen + naechste.pauschale + naechste.gebuehr;
  }
  const verlauf = (Array.isArray(antwort?.verlauf) ? antwort.verlauf : []).map(mapVerlaufEintrag)
    .sort((a, b) => b.zeit.localeCompare(a.zeit));
  return {
    stufe: Math.min(MAX_STUFE, Math.max(0, ganz(antwort?.stufe))),
    pausiert: ja(erst(antwort?.pausiert, antwort?.paused)),
    an: text(erst(antwort?.an, n?.an, '')),
    nachricht: text(erst(antwort?.nachricht, n?.nachricht, '')),
    naechste,
    verlauf,
  };
}

/** Tag nach einem Kalendertag (Verzug beginnt am Tag nach der Fälligkeit). */
export function tagNach(tag) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(tag));
  if (!m) return undefined;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1));
  return d.toISOString().slice(0, 10);
}

/** Zeile zu den Zinsen: „9,12 % vom 17.11.2026 bis 04.12.2026“. */
export function zinsText(n) {
  if (!n) return '';
  const zeit = n.zinsVon && n.zinsBis ? ` vom ${datumText(n.zinsVon)} bis ${datumText(n.zinsBis)}` : '';
  return `${satzText(n.satzBp)}${zeit}`;
}

/** Körper für POST /api/mahnungen/:clientId: leere Felder weglassen (der Server nimmt dann seine Vorlage). */
export function sendenKoerper({ an, nachricht, sprache }) {
  const k = {};
  if (text(an).trim()) k.an = text(an).trim();
  if (text(nachricht).trim()) k.nachricht = text(nachricht);
  if (['de', 'en', 'tr'].includes(sprache)) k.sprache = sprache;
  return k;
}

/** Körper für PUT /api/mahnungen/:clientId/pause. */
export const pauseKoerper = (pausiert) => ({ pausiert: Boolean(pausiert) });

// ---------- Mapping: Einstellungen ----------
export const GRENZEN = Object.freeze({
  // wie server/mahnung (README): tage 1 bis 90, Zahlungsziel 1 bis 30, Gebühr bis 25 €
  tage: { min: 1, max: 90 },
  zahlungszielTage: { min: 1, max: 30, standard: 7 },
  gebuehrCents: { min: 0, max: 2500 }, // höchstens 25 €: nur echte Kosten
});
export const STANDARD_STUFEN = Object.freeze([
  { tage: 7, gebuehrCents: 0 }, { tage: 14, gebuehrCents: 0 }, { tage: 14, gebuehrCents: 0 },
]);

const begrenzt = (v, { min, max }, ersatz) => Math.min(max, Math.max(min, ganz(v, ersatz)));

/**
 * GET|PUT /api/mahnungen/einstellungen → feste Namen. Der Server darf { mahnungen: {...}, funktionen }
 * oder das Objekt direkt schicken. Fehlt funktionen, gilt die Funktion als erlaubt.
 */
export function mapEinstellungen(antwort) {
  const e = antwort?.mahnungen && typeof antwort.mahnungen === 'object' ? antwort.mahnungen : (antwort?.einstellungen ?? antwort ?? {});
  const stufenRoh = Array.isArray(e.stufen) ? e.stufen : [];
  const stufen = STANDARD_STUFEN.map((s, i) => ({
    tage: begrenzt(stufenRoh[i]?.tage, GRENZEN.tage, s.tage),
    gebuehrCents: begrenzt(erst(stufenRoh[i]?.gebuehrCents, stufenRoh[i]?.gebuehr), GRENZEN.gebuehrCents, 0),
  }));
  return {
    aktiv: ja(e.aktiv),
    stufen,
    zinsen: e.zinsen == null ? true : ja(e.zinsen),
    pauschale: e.pauschale == null ? true : ja(e.pauschale),
    zahlungszielTage: begrenzt(e.zahlungszielTage, GRENZEN.zahlungszielTage, GRENZEN.zahlungszielTage.standard),
    kopieAnMich: ja(e.kopieAnMich),
    sprache: ['de', 'en', 'tr'].includes(e.sprache) ? e.sprache : 'de',
    erlaubt: antwort?.funktionen?.mahnungen !== false,
  };
}

/** Körper für PUT /api/mahnungen/einstellungen. */
export function einstellungenKoerper(e) {
  return {
    mahnungen: {
      aktiv: Boolean(e.aktiv),
      stufen: e.stufen.map((s) => ({ tage: begrenzt(s.tage, GRENZEN.tage, 14), gebuehrCents: begrenzt(s.gebuehrCents, GRENZEN.gebuehrCents, 0) })),
      zinsen: Boolean(e.zinsen),
      pauschale: Boolean(e.pauschale),
      zahlungszielTage: begrenzt(e.zahlungszielTage, GRENZEN.zahlungszielTage, 7),
      sprache: ['de', 'en', 'tr'].includes(e.sprache) ? e.sprache : 'de',
      kopieAnMich: Boolean(e.kopieAnMich),
    },
  };
}

/**
 * Formularwerte prüfen: { werte } oder { fehler, feld } (feld = Schlüssel wie 'tage-2').
 * eingabe: { aktiv, stufen: [{ tage: Text, gebuehr: Text }], zinsen, pauschale, zahlungsziel: Text, kopieAnMich, sprache }
 */
export function pruefeEinstellungen(eingabe) {
  const stufen = [];
  for (let i = 0; i < eingabe.stufen.length; i += 1) {
    const s = eingabe.stufen[i];
    const tageText = text(s.tage).trim();
    const tage = /^\d+$/.test(tageText) ? Number(tageText) : NaN;
    if (!(tage >= GRENZEN.tage.min && tage <= GRENZEN.tage.max)) return { fehler: `Bitte für die ${i + 1}. Mahnung eine Zahl von 1 bis 90.`, feld: `tage-${i + 1}` };
    const gebuehrText = text(s.gebuehr).trim();
    const cent = gebuehrText === '' ? 0 : centAusText(gebuehrText);
    if (cent == null || cent > GRENZEN.gebuehrCents.max) return { fehler: 'Die Gebühr darf höchstens 25,00 € sein.', feld: `gebuehr-${i + 1}` };
    stufen.push({ tage, gebuehrCents: cent });
  }
  const zielText = text(eingabe.zahlungsziel).trim();
  const ziel = /^\d+$/.test(zielText) ? Number(zielText) : NaN;
  if (!(ziel >= GRENZEN.zahlungszielTage.min && ziel <= GRENZEN.zahlungszielTage.max)) return { fehler: 'Bitte ein Zahlungsziel von 1 bis 30 Tagen.', feld: 'ziel' };
  return {
    werte: {
      aktiv: Boolean(eingabe.aktiv), stufen, zinsen: Boolean(eingabe.zinsen), pauschale: Boolean(eingabe.pauschale),
      zahlungszielTage: ziel, kopieAnMich: Boolean(eingabe.kopieAnMich), sprache: eingabe.sprache,
    },
  };
}

/** Gebühr als Eingabetext: 0 → leer, 500 → „5,00“. */
export const gebuehrAlsEingabe = (cent) => (cent > 0 ? centAlsEingabe(cent) : '');

/** Kurzer Stand für die Karte: „Aus“ oder „An: nach 14, 28 und 42 Tagen“. */
export function einstellungenKurz(e) {
  if (!e?.aktiv) return 'Automatische Mahnungen sind aus.';
  const t = e.stufen.map((s) => s.tage);
  // tage zählen ab der letzten Erinnerung bzw. der Mahnung davor (server/mahnung/README.md)
  return `Automatisch, im Abstand von ${t.slice(0, -1).join(', ')} und ${t[t.length - 1]} Tagen.`;
}

/** Darf diese Rechnung gemahnt werden? Versendet, etwas offen, überfällig. */
export const kannMahnen = (r) => Boolean(r.versendetAm) && r.offenCent > 0 && r.status === 'ueberfaellig';
