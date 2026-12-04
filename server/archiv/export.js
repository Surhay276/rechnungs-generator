// GoBD-Export (TP16): alle festgeschriebenen Rechnungen einer Firma als ZIP.
// Maschinell auswertbar: Originale byte-gleich, CSV-Listen, Protokoll, Prüfsummen,
// Nummernkreis-Lücken und Verfahrensdokumentation. Gleicher Datenstand und gleiches
// `jetzt` geben dieselben Bytes (keine Zufallswerte, feste Reihenfolge).
import { scaledToString } from '../../shared/money.js';
import { DOCUMENT_KINDS } from '../../shared/tax.js';
import { kanonischesJson, sha256Hex } from './kanonisch.js';
import { liste } from './kette.js';
import { luecken } from './nummernkreis.js';
import { verfahrensdokuHtml, verfahrensdokuDateiname, firmaFuerDoku } from './verfahrensdoku.js';
import { firmaLesen, jsonLesen } from '../daten/repo.js';
import { TRIGGER } from './schutz.js';
import { zipErstellen } from './zip.js';

const BOM = '﻿';
const CRLF = '\r\n';
const SPRACHEN = new Set(['de', 'en', 'tr']);
const ARTEN = ['json', 'pdf', 'xml'];

// ---------- Texte je Sprache ----------

const TEXTE = {
  de: {
    ordner: 'rechnungen',
    dateien: {
      liesmich: 'LIESMICH.txt',
      rechnungen: 'rechnungen.csv',
      protokoll: 'protokoll.csv',
      luecken: 'nummernkreis-luecken.csv',
      verfahren: verfahrensdokuDateiname('de'),
      pruefsummen: 'pruefsummen.sha256',
    },
    zip: 'saldwell-archiv',
    rechnungenKopf: ['Rechnungsnummer', 'Rechnungsdatum', 'Art', 'Kunde', 'Brutto', 'Währung',
      'Festgeschrieben am (UTC)', 'SHA-256 Rechnungsdaten', 'Dateien'],
    protokollKopf: ['Nr.', 'Zeitpunkt (UTC)', 'Nutzer', 'Aktion', 'Rechnung (ID)', 'Details',
      'SHA-256 vorheriger Eintrag', 'SHA-256'],
    lueckenKopf: ['Serie', 'Laufende Nummer', 'Fehlende Rechnungsnummer', 'Begründung', 'Begründet am (UTC)'],
    arten: Object.fromEntries(Object.entries(DOCUMENT_KINDS).map(([k, v]) => [k, v.title])),
    ohneNummer: 'ohne-nummer',
  },
  en: {
    ordner: 'invoices',
    dateien: {
      liesmich: 'README.txt',
      rechnungen: 'invoices.csv',
      protokoll: 'audit-log.csv',
      luecken: 'number-gaps.csv',
      verfahren: verfahrensdokuDateiname('en'),
      pruefsummen: 'checksums.sha256',
    },
    zip: 'saldwell-archive',
    rechnungenKopf: ['Invoice number', 'Invoice date', 'Type', 'Customer', 'Gross', 'Currency',
      'Finalised at (UTC)', 'SHA-256 invoice data', 'Files'],
    protokollKopf: ['No.', 'Time (UTC)', 'User', 'Action', 'Invoice (ID)', 'Details',
      'SHA-256 previous entry', 'SHA-256'],
    lueckenKopf: ['Series', 'Sequence number', 'Missing invoice number', 'Reason', 'Reason given at (UTC)'],
    arten: { invoice: 'Invoice', partial: 'Partial invoice', final: 'Final invoice', storno: 'Cancellation invoice' },
    ohneNummer: 'no-number',
  },
  tr: {
    ordner: 'faturalar',
    dateien: {
      liesmich: 'BENIOKU.txt',
      rechnungen: 'faturalar.csv',
      protokoll: 'islem-kaydi.csv',
      luecken: 'numara-bosluklari.csv',
      verfahren: verfahrensdokuDateiname('tr'),
      pruefsummen: 'saglama-toplamlari.sha256',
    },
    zip: 'saldwell-arsiv',
    rechnungenKopf: ['Fatura numarası', 'Fatura tarihi', 'Tür', 'Müşteri', 'Brüt', 'Para birimi',
      'Kesinleşme zamanı (UTC)', 'SHA-256 fatura verisi', 'Dosyalar'],
    protokollKopf: ['No.', 'Zaman (UTC)', 'Kullanıcı', 'İşlem', 'Fatura (ID)', 'Ayrıntılar',
      'SHA-256 önceki kayıt', 'SHA-256'],
    lueckenKopf: ['Seri', 'Sıra numarası', 'Eksik fatura numarası', 'Gerekçe', 'Gerekçe zamanı (UTC)'],
    arten: { invoice: 'Fatura', partial: 'Ara fatura', final: 'Kesin fatura', storno: 'İptal faturası' },
    ohneNummer: 'numarasiz',
  },
};

const sprache = (lang) => (SPRACHEN.has(lang) ? lang : 'de');

// ---------- CSV ----------

/**
 * Ein CSV-Feld. Anführungszeichen, wenn nötig (Trenner, ", Zeilenumbruch, Rand-Leerzeichen).
 * Textfelder, die mit = + - @ oder Tab beginnen, bekommen ein ' davor, damit Tabellenprogramme
 * sie nicht als Formel ausführen (CSV-Injection). Zahlenfelder (Beträge) bleiben unverändert.
 */
export function csvFeld(wert, { text = true } = {}) {
  let s = wert === null || wert === undefined ? '' : String(wert);
  if (text && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[;"\r\n]/.test(s) || /^\s|\s$/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** CSV-Text aus Kopf und Zeilen: Trenner ;, UTF-8 mit BOM, Zeilenende CRLF (auch nach der letzten Zeile). */
function csvText(kopf, zeilen) {
  const alle = [kopf.map((k) => csvFeld(k)).join(';'), ...zeilen.map((z) => z.join(';'))];
  return BOM + alle.join(CRLF) + CRLF;
}

/** Cent (Zahl, Text oder BigInt) → „1234,56“ ohne Gleitkomma. Leer bei null. */
export function centText(cents) {
  if (cents === null || cents === undefined || cents === '') return '';
  return scaledToString(BigInt(cents), 2, { comma: true });
}

const isoZeit = (d) => {
  if (d === null || d === undefined || d === '') return '';
  const x = d instanceof Date ? d : new Date(d);
  return Number.isNaN(x.getTime()) ? String(d) : x.toISOString();
};

/**
 * rechnungen.csv
 * @param {{ nummer: string, datum: string|null, art: string, kunde: string|null, bruttoCents: number|string|bigint|null,
 *   waehrung: string, festgeschriebenAm: Date|null, sha256: string, dateien: string[] }[]} zeilen
 * @param {{ lang?: 'de'|'en'|'tr' }} [opts]
 * @returns {string}
 */
export function rechnungenCsv(zeilen, { lang = 'de' } = {}) {
  const t = TEXTE[sprache(lang)];
  return csvText(t.rechnungenKopf, zeilen.map((z) => [
    csvFeld(z.nummer),
    csvFeld(z.datum ?? ''),
    csvFeld(t.arten[z.art] ?? z.art ?? ''),
    csvFeld(z.kunde ?? ''),
    csvFeld(centText(z.bruttoCents), { text: false }),
    csvFeld(z.waehrung ?? ''),
    csvFeld(isoZeit(z.festgeschriebenAm)),
    csvFeld(z.sha256 ?? ''),
    csvFeld((z.dateien ?? []).join(', ')),
  ]));
}

/** Details eines Protokolleintrags als gespeicherten Text (kanonisches JSON), damit die Kette nachrechenbar bleibt. */
function detailsText(d) {
  if (d === null || d === undefined) return '';
  if (typeof d === 'string') return d;
  return kanonischesJson(d);
}

/**
 * protokoll.csv, aufsteigend nach seq (älteste zuerst).
 * Nimmt Einträge aus kette.liste (camelCase) oder Zeilen aus archive_log (snake_case).
 * @param {object[]} eintraege
 * @param {{ lang?: 'de'|'en'|'tr' }} [opts]
 * @returns {string}
 */
export function protokollCsv(eintraege, { lang = 'de' } = {}) {
  const t = TEXTE[sprache(lang)];
  const sortiert = [...eintraege].sort((a, b) => Number(a.seq) - Number(b.seq));
  return csvText(t.protokollKopf, sortiert.map((e) => [
    csvFeld(String(e.seq), { text: false }),
    csvFeld(isoZeit(e.createdAt ?? e.created_at)),
    csvFeld(e.userId ?? e.user_id ?? ''),
    csvFeld(e.action ?? ''),
    csvFeld(e.invoiceId ?? e.invoice_id ?? ''),
    csvFeld(detailsText(e.details)),
    csvFeld(e.prev ?? e.prevSha256 ?? e.prev_sha256 ?? ''),
    csvFeld(e.sha256 ?? ''),
  ]));
}

/**
 * nummernkreis-luecken.csv aus nummernkreis.luecken().
 * @param {{ serie: string, fehlend: { seq: number, nummer: string, begruendung: { grund, von, am }|string|null }[] }[]} serien
 */
export function lueckenCsv(serien, { lang = 'de' } = {}) {
  const t = TEXTE[sprache(lang)];
  const zeilen = [];
  for (const s of serien ?? []) {
    for (const f of s.fehlend ?? []) {
      const b = f.begruendung;
      const grund = typeof b === 'string' ? b : b?.grund ?? '';
      const am = b && typeof b === 'object' ? isoZeit(b.am) : '';
      zeilen.push([csvFeld(s.serie), csvFeld(String(f.seq), { text: false }), csvFeld(f.nummer ?? ''), csvFeld(grund), csvFeld(am)]);
    }
  }
  return csvText(t.lueckenKopf, zeilen);
}

// ---------- Dateinamen ----------

const WINDOWS_RESERVIERT = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/**
 * Sicherer Dateiname (ohne Endung) aus einer Rechnungsnummer: / \ : * ? " < > | und
 * Steuerzeichen werden zu _, Punkte und Leerzeichen am Rand fallen weg, höchstens 100 Zeichen.
 * Leer oder nur Unzulässiges → ersatz.
 */
export function sichererDateiname(nummer, ersatz = 'ohne-nummer') {
  let s = String(nummer ?? '').normalize('NFC');
  s = s.replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, '_');
  s = s.replace(/^[\s.]+|[\s.]+$/g, '');
  s = Array.from(s).slice(0, 100).join('').replace(/[\s.]+$/g, '');
  if (!s) s = ersatz;
  if (WINDOWS_RESERVIERT.test(s)) s = `_${s}`;
  return s;
}

/**
 * Vergibt eindeutige Dateinamen (ohne Endung) in der gegebenen Reihenfolge.
 * Kollisionen (auch nur in Groß-/Kleinschreibung, wichtig für Windows und macOS)
 * bekommen -2, -3, … angehängt.
 * @param {string[]} nummern
 * @returns {string[]}
 */
export function eindeutigeNamen(nummern, ersatz = 'ohne-nummer') {
  const belegt = new Set();
  return nummern.map((n) => {
    const basis = sichererDateiname(n, ersatz);
    let name = basis;
    for (let i = 2; belegt.has(name.toLowerCase()); i++) name = `${basis}-${i}`;
    belegt.add(name.toLowerCase());
    return name;
  });
}

const vergleich = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// ---------- Daten holen ----------

/** Festgeschriebene Rechnungen einer Firma, feste Reihenfolge (Datum, Nummer, ID). */
async function rechnungenLesen(conn, companyId) {
  const [zeilen] = await conn.query(
    `SELECT id, client_id, number, final_number, kind, issue_date, customer_name, total_gross_cents, currency,
            finalized_at, content_sha256
       FROM invoices
      WHERE company_id = ? AND status = 'erstellt' AND content_sha256 IS NOT NULL`,
    [companyId],
  );
  return zeilen.sort((a, b) => vergleich(a.issue_date ?? '', b.issue_date ?? '')
    || vergleich(a.final_number ?? a.number ?? '', b.final_number ?? b.number ?? '')
    || vergleich(a.id, b.id));
}

async function dokumenteLesen(conn, companyId) {
  const [zeilen] = await conn.query(
    `SELECT d.invoice_id, d.kind, d.size, d.sha256, d.content, d.created_at
       FROM invoice_documents d
       JOIN invoices i ON i.id = d.invoice_id AND i.company_id = d.company_id
      WHERE d.company_id = ? AND i.status = 'erstellt' AND i.content_sha256 IS NOT NULL`,
    [companyId],
  );
  return zeilen;
}

/** Alle Protokolleinträge über kette.liste, seitenweise (liste liefert neueste zuerst). */
async function protokollLesen(conn, companyId) {
  const alle = [];
  let vorSeq;
  for (;;) {
    const seite = await liste(conn, companyId, { limit: 10_000, ...(vorSeq !== undefined ? { vorSeq } : {}) });
    if (!seite?.length) break;
    const kleinste = Math.min(...seite.map((e) => Number(e.seq)));
    alle.push(...seite.filter((e) => vorSeq === undefined || Number(e.seq) < vorSeq));
    if (vorSeq !== undefined && kleinste >= vorSeq) break; // Schutz vor Endlosschleife
    if (kleinste <= 1) break;
    vorSeq = kleinste;
  }
  const gesehen = new Set();
  return alle.filter((e) => (gesehen.has(Number(e.seq)) ? false : gesehen.add(Number(e.seq))));
}

/** Sind alle Schutz-Trigger aus schutz.js in der Datenbank eingerichtet? Ohne Leserecht: false. */
async function schutzAktivPruefen(conn) {
  try {
    const namen = TRIGGER.map((x) => x.name);
    const [[z]] = await conn.query(
      'SELECT COUNT(*) AS n FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE() AND TRIGGER_NAME IN (?)',
      [namen],
    );
    return Number(z.n) === namen.length;
  } catch {
    return false;
  }
}

/**
 * Zeilen für rechnungen.csv direkt aus der Datenbank (auch für GET /api/archiv/rechnungen.csv).
 * @returns {Promise<object[]>} Eingabe für rechnungenCsv
 */
export async function rechnungsZeilen(conn, companyId, { lang = 'de' } = {}) {
  const t = TEXTE[sprache(lang)];
  const rechnungen = await rechnungenLesen(conn, companyId);
  const dokumente = await dokumenteLesenOhneInhalt(conn, companyId);
  const namen = eindeutigeNamen(rechnungen.map((r) => r.final_number ?? r.number ?? r.client_id), t.ohneNummer);
  return rechnungen.map((r, i) => zeileAus(r, namen[i], dokumente.filter((d) => d.invoice_id === r.id), t));
}

async function dokumenteLesenOhneInhalt(conn, companyId) {
  const [zeilen] = await conn.query(
    'SELECT invoice_id, kind FROM invoice_documents WHERE company_id = ?',
    [companyId],
  );
  return zeilen;
}

function dateiPfad(t, basis, art) {
  return `${t.ordner}/${basis}.${art}`;
}

function zeileAus(r, basis, dokumente, t) {
  const arten = new Set(dokumente.map((d) => d.kind));
  return {
    nummer: r.final_number ?? r.number ?? '',
    datum: r.issue_date ?? null,
    art: r.kind,
    kunde: r.customer_name ?? '',
    bruttoCents: r.total_gross_cents,
    waehrung: r.currency,
    festgeschriebenAm: r.finalized_at ?? null,
    sha256: r.content_sha256,
    dateien: ARTEN.filter((a) => arten.has(a)).map((a) => dateiPfad(t, basis, a)),
  };
}

// ---------- LIESMICH ----------

function liesmichText(lang, { firma, jetzt, anzahlRechnungen, anzahlDateien, d }) {
  const stand = jetzt.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
  let zeilen;
  if (lang === 'en') {
    zeilen = [
      `Saldwell archive export for ${firma}`,
      `Created: ${stand}`,
      '',
      'This archive contains all finalised invoices of your company in machine-readable form.',
      '',
      'Contents:',
      `  ${d.liesmich}  this file`,
      `  ${d.rechnungen}  list of all invoices (${anzahlRechnungen}), separator ";", UTF-8`,
      `  invoices/  the originals, unchanged byte for byte (${anzahlDateien} files):`,
      '     .json  invoice data as stored at finalisation',
      '     .pdf   PDF of the invoice, if stored',
      '     .xml   e-invoice (XRechnung or ZUGFeRD), if stored',
      `  ${d.protokoll}  change log as a hash chain (each entry contains the SHA-256 of the previous one)`,
      `  ${d.luecken}  gaps in the invoice numbers and their reasons`,
      `  ${d.verfahren}  procedure documentation (GoBD)`,
      `  ${d.pruefsummen}  SHA-256 checksums of all files in this archive`,
      '',
      'Check the checksums:',
      '  Unpack the archive, open a terminal in the unpacked folder and run:',
      `  sha256sum -c ${d.pruefsummen}`,
      '  Every line must end with "OK". On macOS use: shasum -a 256 -c ' + d.pruefsummen,
      '',
      'The column "SHA-256 invoice data" in the invoice list is the checksum of the .json file.',
      'Amounts use a comma as decimal separator. Times are in UTC.',
    ];
  } else if (lang === 'tr') {
    zeilen = [
      `${firma} için Saldwell arşiv dışa aktarımı`,
      `Oluşturulma: ${stand}`,
      '',
      'Bu arşiv, şirketinin kesinleşmiş tüm faturalarını makine tarafından okunabilir biçimde içerir.',
      '',
      'İçerik:',
      `  ${d.liesmich}  bu dosya`,
      `  ${d.rechnungen}  tüm faturaların listesi (${anzahlRechnungen}), ayırıcı ";", UTF-8`,
      `  faturalar/  asıl dosyalar, bayt bayt değiştirilmeden (${anzahlDateien} dosya):`,
      '     .json  kesinleştirme anındaki fatura verisi',
      '     .pdf   faturanın PDF dosyası, kaydedildiyse',
      '     .xml   e-fatura (XRechnung veya ZUGFeRD), kaydedildiyse',
      `  ${d.protokoll}  karma zinciri olarak değişiklik kaydı`,
      `  ${d.luecken}  fatura numaralarındaki boşluklar ve gerekçeleri`,
      `  ${d.verfahren}  usul belgesi (GoBD)`,
      `  ${d.pruefsummen}  bu arşivdeki tüm dosyaların SHA-256 sağlama toplamları`,
      '',
      'Sağlama toplamlarını kontrol et:',
      '  Arşivi aç, açılan klasörde bir terminal aç ve şunu çalıştır:',
      `  sha256sum -c ${d.pruefsummen}`,
      '  Her satır "OK" ile bitmeli. macOS üzerinde: shasum -a 256 -c ' + d.pruefsummen,
      '',
      'Tutarlarda ondalık ayırıcı virgüldür. Zamanlar UTC olarak verilmiştir.',
    ];
  } else {
    zeilen = [
      `Saldwell Archiv-Export für ${firma}`,
      `Erstellt: ${stand}`,
      '',
      'Dieses Archiv enthält alle festgeschriebenen Rechnungen deiner Firma in maschinell auswertbarer Form.',
      'So kannst du sie aufbewahren oder an dein Steuerbüro oder das Finanzamt weitergeben (GoBD).',
      '',
      'Inhalt:',
      `  ${d.liesmich}  diese Datei`,
      `  ${d.rechnungen}  Liste aller Rechnungen (${anzahlRechnungen}), Trenner ";", UTF-8`,
      `  rechnungen/  die Originale, Byte für Byte unverändert (${anzahlDateien} Dateien):`,
      '     .json  Rechnungsdaten, so wie sie beim Festschreiben gespeichert wurden',
      '     .pdf   PDF der Rechnung, falls abgelegt',
      '     .xml   E-Rechnung (XRechnung oder ZUGFeRD), falls abgelegt',
      `  ${d.protokoll}  Änderungsprotokoll als Hash-Kette (jeder Eintrag enthält den SHA-256 des vorherigen)`,
      `  ${d.luecken}  Lücken im Nummernkreis und ihre Begründung`,
      `  ${d.verfahren}  Verfahrensdokumentation (GoBD)`,
      `  ${d.pruefsummen}  SHA-256-Prüfsummen aller Dateien in diesem Archiv`,
      '',
      'Prüfsummen prüfen:',
      '  Entpacke das Archiv, öffne im entpackten Ordner ein Terminal und gib ein:',
      `  sha256sum -c ${d.pruefsummen}`,
      '  Jede Zeile muss mit "OK" enden. Auf dem Mac geht es mit: shasum -a 256 -c ' + d.pruefsummen,
      '',
      'Die Spalte "SHA-256 Rechnungsdaten" in der Rechnungsliste ist die Prüfsumme der .json-Datei.',
      'Beträge stehen mit Komma als Dezimaltrenner. Zeiten sind in UTC angegeben.',
    ];
  }
  return zeilen.join(CRLF) + CRLF;
}

// ---------- Export ----------

/**
 * Baut den GoBD-Export einer Firma.
 * @param {import('mysql2/promise').Pool|import('mysql2/promise').PoolConnection} conn
 * @param {{ companyId: string, lang?: 'de'|'en'|'tr', jetzt?: Date, schutzAktiv?: boolean }} opts
 * @returns {Promise<{ bytes: Buffer, dateiname: string }>}
 */
export async function exportZip(conn, { companyId, lang = 'de', jetzt = new Date(), schutzAktiv } = {}) {
  if (!companyId) throw new Error('exportZip: companyId fehlt.');
  const l = sprache(lang);
  const t = TEXTE[l];
  const d = t.dateien;

  const zeile = await firmaLesen(conn, companyId);
  if (!zeile) throw new Error('exportZip: Firma nicht gefunden.');
  // Firmenangaben wie in GET /api/archiv/verfahrensdokumentation (ohne Logo)
  const settings = jsonLesen(zeile.settings) ?? {};
  const firma = firmaFuerDoku(zeile, settings);

  const rechnungen = await rechnungenLesen(conn, companyId);
  const dokumente = await dokumenteLesen(conn, companyId);
  const protokoll = await protokollLesen(conn, companyId);
  const fehlend = await luecken(conn, companyId);
  const schutz = typeof schutzAktiv === 'boolean' ? schutzAktiv : await schutzAktivPruefen(conn);

  const namen = eindeutigeNamen(rechnungen.map((r) => r.final_number ?? r.number ?? r.client_id), t.ohneNummer);
  const originale = [];
  const zeilen = rechnungen.map((r, i) => {
    const eigene = dokumente.filter((x) => x.invoice_id === r.id)
      .sort((a, b) => ARTEN.indexOf(a.kind) - ARTEN.indexOf(b.kind));
    for (const dok of eigene) {
      originale.push({ name: dateiPfad(t, namen[i], dok.kind), bytes: Buffer.from(dok.content), datum: dok.created_at });
    }
    return zeileAus(r, namen[i], eigene, t);
  });

  const erzeugt = [
    { name: d.liesmich, bytes: liesmichText(l, { firma: firma.name, jetzt, anzahlRechnungen: rechnungen.length, anzahlDateien: originale.length, d }) },
    { name: d.rechnungen, bytes: rechnungenCsv(zeilen, { lang: l }) },
    { name: d.protokoll, bytes: protokollCsv(protokoll, { lang: l }) },
    { name: d.luecken, bytes: lueckenCsv(fehlend, { lang: l }) },
    { name: d.verfahren, bytes: verfahrensdokuHtml({ firma, lang: l, stand: jetzt, schutzAktiv: schutz }) },
  ].map((e) => ({ ...e, bytes: Buffer.from(e.bytes, 'utf8'), datum: jetzt }));

  const eintraege = [...erzeugt, ...originale];
  const pruefsummen = eintraege.map((e) => `${sha256Hex(e.bytes)}  ${e.name}\n`).join('');
  eintraege.push({ name: d.pruefsummen, bytes: Buffer.from(pruefsummen, 'utf8'), datum: jetzt });

  const tag = jetzt.toISOString().slice(0, 10);
  return { bytes: zipErstellen(eintraege), dateiname: `${t.zip}-${tag}.zip` };
}
