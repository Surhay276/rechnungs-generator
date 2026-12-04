// Lückenloser Nummernkreis auf dem Server (§ 14 Abs. 4 Nr. 4 UStG, GoBD).
//
// Eine Serie ist das Nummernformat mit eingesetztem Jahr/Monat, {NR} bleibt stehen,
// z. B. 'RE-2026-{NR}'. Die Serie wird in Großbuchstaben geführt, weil Nummern ohne
// Rücksicht auf Groß-/Kleinschreibung und Leerzeichen verglichen werden (wie sameNumber
// in shared/numbering.js): 're-2026-0001 ' und 'RE-2026-0001' sind dieselbe Nummer.
//
// number_series merkt sich je Serie die höchste gebuchte laufende Nummer (last_seq).
// Lücken werden aber immer aus den festgeschriebenen Rechnungen (invoices.final_number)
// neu berechnet, damit ein späterer Abschluss außer der Reihe die Lücke wieder schließt.
import {
  DEFAULT_NUMBER_FORMAT, numberPatternError, sequenceOf,
} from '../../shared/numbering.js';
import { anfragefehler } from '../lib/fehler.js';
import { inTransaktion, jsonLesen } from '../daten/repo.js';
import { anhaengen } from './kette.js';

const TOKENS = /\{(JJJJ|JJ|MM|NR)\}/g;
const DATUM = /^(\d{4})-(\d{2})(?:-(\d{2}))?/;
const MAX_SEQ = 4294967295; // INT UNSIGNED
const MAX_GRUND = 500;
const MAX_SERIE = 80;
// Obergrenze für aufgezählte Lücken (Schutz vor Tippfehlern wie RE-2026-99999999).
export const MAX_LUECKEN_LISTE = 1000;

// ---------- reine Funktionen ----------

/** Nutzbares Format: ungültige Muster fallen wie in shared/numbering.js aufs Standardformat zurück. */
function formatAus(numberFormat) {
  const f = numberFormat && typeof numberFormat === 'object' ? numberFormat : {};
  const pattern = typeof f.pattern === 'string' && !numberPatternError(f.pattern) ? f.pattern : DEFAULT_NUMBER_FORMAT.pattern;
  const width = Math.min(8, Math.max(1, Number(f.digits) || DEFAULT_NUMBER_FORMAT.digits));
  return { pattern, width };
}

function datumTeile(isoDatum) {
  const m = DATUM.exec(String(isoDatum ?? ''));
  return m ? { JJJJ: m[1], JJ: m[1].slice(2), MM: m[2] } : null;
}

/** Serie (Großbuchstaben, {NR} stehen gelassen) oder null, wenn das Datum für das Muster fehlt. */
function serieFuer(pattern, isoDatum) {
  const teile = datumTeile(isoDatum);
  const brauchtDatum = /\{(JJJJ|JJ|MM)\}/.test(pattern);
  if (brauchtDatum && !teile) return null;
  return pattern.toUpperCase().replace(TOKENS, (_, t) => (t === 'NR' ? '{NR}' : teile[t]));
}

/** Nummer einer Serie mit laufender Nummer seq, z. B. ('RE-2026-{NR}', 7, 4) → 'RE-2026-0007'. */
export function nummerAus(serie, seq, width = DEFAULT_NUMBER_FORMAT.digits) {
  return serie.replace('{NR}', String(seq).padStart(width, '0'));
}

/**
 * Serie und laufende Nummer einer Rechnungsnummer.
 * @param {string} nummer Rechnungsnummer
 * @param {{ pattern: string, digits?: number }} [numberFormat] aus settings.numberFormat
 * @param {string} isoDatum Rechnungsdatum 'YYYY-MM-DD'
 * @returns {{ serie: string, seq: number } | null} null bei freier Nummer (passt nicht zum Muster)
 */
export function serieAus(nummer, numberFormat, isoDatum) {
  const { pattern } = formatAus(numberFormat);
  const serie = serieFuer(pattern, isoDatum);
  if (!serie || serie.length > MAX_SERIE) return null;
  const text = String(nummer ?? '').trim().toUpperCase();
  if (!text) return null;
  // Muster und Nummer in Großbuchstaben: so vergleicht sequenceOf ohne Groß-/Kleinschreibung.
  const seq = sequenceOf(text, { pattern: pattern.toUpperCase(), date: isoDatum });
  if (seq === null || !Number.isSafeInteger(seq) || seq < 1 || seq > MAX_SEQ) return null;
  return { serie, seq };
}

/** Regulärer Ausdruck für die Nummern einer Serie (ohne Groß-/Kleinschreibung); Gruppe 1 = laufende Nummer. */
function serienMuster(serie) {
  const [vor, nach] = serie.split('{NR}').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${vor}(\\d+)${nach}$`, 'i');
}

function seqInSerie(muster, nummer) {
  const hit = muster.exec(String(nummer ?? '').trim());
  if (!hit) return null;
  const seq = Number(hit[1]);
  return Number.isSafeInteger(seq) && seq >= 1 && seq <= MAX_SEQ ? seq : null;
}

// ---------- Datenbank ----------

/** Auf einem Pool eine eigene Transaktion öffnen, auf einer Verbindung die laufende nutzen. */
function mitTransaktion(conn, fn) {
  return typeof conn.getConnection === 'function' ? inTransaktion(conn, fn) : fn(conn);
}

const likeEscape = (s) => s.replace(/[\\%_]/g, (z) => `\\${z}`);

/** Höchste laufende Nummer der festgeschriebenen Rechnungen in einer Serie (0, wenn keine). */
async function hoechsteFestgeschrieben(conn, companyId, serie, { ausser = null } = {}) {
  const praefix = serie.split('{NR}')[0];
  const [zeilen] = await conn.query(
    `SELECT final_number FROM invoices
      WHERE company_id = ? AND status = 'erstellt' AND final_number IS NOT NULL AND final_number LIKE ?`,
    [companyId, `${likeEscape(praefix)}%`],
  );
  const muster = serienMuster(serie);
  let max = 0;
  for (const z of zeilen) {
    const seq = seqInSerie(muster, z.final_number);
    if (seq !== null && seq !== ausser && seq > max) max = seq;
  }
  return max;
}

/**
 * Bucht eine festgeschriebene Nummer im Nummernkreis (last_seq = max).
 * Gehört in die Abschluss-Transaktion; mit einem Pool öffnet buchen selbst eine.
 * Ist die Serie neu, zählen schon vorhandene festgeschriebene Rechnungen als bisheriger Stand
 * (Rechnungen von vor Phase E), damit keine Scheinlücken entstehen.
 * luecken listet höchstens MAX_LUECKEN_LISTE Nummern, lueckenAnzahl ist die volle Zahl.
 * @returns {Promise<{ serie: string, seq: number, erwartet: number, luecken: number[], lueckenAnzahl: number } | null>}
 */
export async function buchen(conn, { companyId, nummer, numberFormat, isoDatum, jetzt = new Date() }) {
  const treffer = serieAus(nummer, numberFormat, isoDatum);
  if (!treffer) return null;
  const { serie, seq } = treffer;
  return mitTransaktion(conn, async (c) => {
    const [[vorhanden]] = await c.query(
      'SELECT last_seq FROM number_series WHERE company_id = ? AND series = ? FOR UPDATE',
      [companyId, serie],
    );
    let bisher;
    if (vorhanden) {
      bisher = Number(vorhanden.last_seq);
    } else {
      bisher = await hoechsteFestgeschrieben(c, companyId, serie, { ausser: seq });
      // Gleichzeitiges Anlegen: der zweite wartet auf die Zeilensperre und liest danach neu.
      await c.query(
        `INSERT INTO number_series (company_id, series, last_seq, updated_at) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE company_id = company_id`,
        [companyId, serie, bisher, jetzt],
      );
      const [[neu]] = await c.query(
        'SELECT last_seq FROM number_series WHERE company_id = ? AND series = ? FOR UPDATE',
        [companyId, serie],
      );
      bisher = Number(neu.last_seq);
    }
    const luecken = [];
    for (let n = bisher + 1; n < seq && luecken.length < MAX_LUECKEN_LISTE; n++) luecken.push(n);
    const lueckenAnzahl = Math.max(0, seq - bisher - 1);
    if (seq > bisher) {
      await c.query(
        'UPDATE number_series SET last_seq = ?, updated_at = ? WHERE company_id = ? AND series = ?',
        [seq, jetzt, companyId, serie],
      );
    }
    return { serie, seq, erwartet: bisher + 1, luecken, lueckenAnzahl };
  });
}

async function nummernformatDerFirma(conn, companyId) {
  const [[firma]] = await conn.query('SELECT settings FROM companies WHERE id = ?', [companyId]);
  const settings = firma ? jsonLesen(firma.settings) : null;
  return settings?.numberFormat ?? DEFAULT_NUMBER_FORMAT;
}

const isoTag = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);

/**
 * Fehlende Nummern je Serie aus allen festgeschriebenen Rechnungen (1..höchste).
 * Format aus den Firmeneinstellungen (settings.numberFormat), Serie aus dem Rechnungsdatum.
 * Nur Serien mit Lücken, sortiert nach Serie. fehlend listet höchstens MAX_LUECKEN_LISTE Nummern,
 * anzahl ist die volle Zahl der fehlenden Nummern.
 * @param {object} [opts] { numberFormat } überschreibt die Firmeneinstellung
 * @returns {Promise<Array<{ serie: string, anzahl: number, fehlend: Array<{ seq: number, nummer: string, begruendung: { grund, von, am }|null }> }>>}
 */
export async function luecken(conn, companyId, { numberFormat } = {}) {
  const format = numberFormat ?? await nummernformatDerFirma(conn, companyId);
  const { width } = formatAus(format);
  const [zeilen] = await conn.query(
    `SELECT final_number, issue_date, finalized_at FROM invoices
      WHERE company_id = ? AND status = 'erstellt' AND final_number IS NOT NULL`,
    [companyId],
  );
  const serien = new Map(); // serie → Set(seq)
  for (const z of zeilen) {
    const t = serieAus(z.final_number, format, isoTag(z.issue_date) ?? isoTag(z.finalized_at));
    if (!t) continue;
    if (!serien.has(t.serie)) serien.set(t.serie, new Set());
    serien.get(t.serie).add(t.seq);
  }
  const [notizen] = await conn.query(
    'SELECT series, seq, reason, created_by, created_at FROM number_gap_notes WHERE company_id = ?',
    [companyId],
  );
  const begruendet = new Map(notizen.map((n) => [`${n.series}\n${n.seq}`, {
    grund: n.reason, von: n.created_by ?? null, am: n.created_at,
  }]));

  const ergebnis = [];
  for (const serie of [...serien.keys()].sort()) {
    const vergeben = serien.get(serie);
    let max = 0;
    for (const seq of vergeben) if (seq > max) max = seq;
    const anzahl = max - vergeben.size;
    if (anzahl <= 0) continue;
    const fehlend = [];
    for (let seq = 1; seq < max && fehlend.length < MAX_LUECKEN_LISTE; seq++) {
      if (vergeben.has(seq)) continue;
      fehlend.push({ seq, nummer: nummerAus(serie, seq, width), begruendung: begruendet.get(`${serie}\n${seq}`) ?? null });
    }
    ergebnis.push({ serie, anzahl, fehlend });
  }
  return ergebnis;
}

/**
 * Begründung für eine Lücke anlegen (einmalig) und im Änderungsprotokoll vermerken.
 * Mit einem Pool läuft beides in einer eigenen Transaktion.
 * @returns {Promise<{ serie: string, seq: number, grund: string, protokoll: { seq: number, sha256: string } }>}
 */
export async function begruenden(conn, { companyId, userId = null, serie, seq, grund, jetzt = new Date() }) {
  const s = String(serie ?? '').trim().toUpperCase();
  const n = Number(seq);
  if (!s || s.length > MAX_SERIE || (s.match(/\{NR\}/g) ?? []).length !== 1 || /[^\x20-\x7e]/.test(s)) {
    throw anfragefehler(400, 'invalid_series', 'Diese Nummernserie gibt es so nicht.');
  }
  if (!Number.isSafeInteger(n) || n < 1 || n > MAX_SEQ) {
    throw anfragefehler(400, 'invalid_seq', 'Die laufende Nummer muss eine ganze Zahl ab 1 sein.');
  }
  const text = String(grund ?? '').trim();
  if (!text) throw anfragefehler(400, 'reason_missing', 'Bitte gib eine Begründung für die Lücke ein.');
  if (text.length > MAX_GRUND) {
    throw anfragefehler(400, 'reason_too_long', `Die Begründung darf höchstens ${MAX_GRUND} Zeichen haben.`, { limit: MAX_GRUND });
  }
  return mitTransaktion(conn, async (c) => {
    try {
      await c.query(
        'INSERT INTO number_gap_notes (company_id, series, seq, reason, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [companyId, s, n, text, userId, jetzt],
      );
    } catch (err) {
      if (err?.code === 'ER_DUP_ENTRY') {
        throw anfragefehler(409, 'gap_already_explained', 'Für diese Nummer gibt es schon eine Begründung. Sie lässt sich nicht mehr ändern.');
      }
      throw err;
    }
    const protokoll = await anhaengen(c, {
      companyId, userId, action: 'nummernkreis.begruendet', details: { serie: s, seq: n, grund: text }, jetzt,
    });
    return { serie: s, seq: n, grund: text, protokoll };
  });
}

/**
 * Vorschlag für die nächste Nummer (höchste aus number_series und festgeschriebenen Rechnungen + 1).
 * Reserviert nichts.
 * @returns {Promise<string>}
 */
export async function naechsteNummer(conn, { companyId, numberFormat, isoDatum }) {
  const format = numberFormat ?? await nummernformatDerFirma(conn, companyId);
  const { pattern, width } = formatAus(format);
  const serie = serieFuer(pattern, isoDatum);
  if (!serie) throw anfragefehler(400, 'invalid_date', 'Bitte gib ein gültiges Datum an (JJJJ-MM-TT).');
  const [[reihe]] = await conn.query(
    'SELECT last_seq FROM number_series WHERE company_id = ? AND series = ?',
    [companyId, serie],
  );
  const max = Math.max(reihe ? Number(reihe.last_seq) : 0, await hoechsteFestgeschrieben(conn, companyId, serie));
  // Ausgabe im Muster wie in der App (Schreibweise des Musters, nicht Großbuchstaben).
  const teile = datumTeile(isoDatum) ?? {};
  return pattern.replace(TOKENS, (_, t) => (t === 'NR' ? String(max + 1).padStart(width, '0') : teile[t] ?? ''));
}
