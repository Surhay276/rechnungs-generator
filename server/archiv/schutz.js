// Datenbank-Trigger als zweite Schutzschicht für das GoBD-Archiv (Phase E).
// Die App ändert festgeschriebene Rechnungen ohnehin nicht. Die Trigger sorgen dafür,
// dass auch ein Fehler im Code oder ein Eingriff per SQL (phpMyAdmin) sie nicht
// unbemerkt ändern oder löschen kann.
//
// Gesperrt wird:
// - invoices BEFORE UPDATE: bei abgeschlossener und festgeschriebener Rechnung
//   (status 'erstellt', content_sha256 gesetzt) dürfen sich data, number, final_number,
//   status, content_sha256, finalized_at, issue_date und total_gross_cents nicht ändern.
//   Andere Spalten (version, updated_at, später der Zahlstatus aus Phase F) bleiben frei.
//   Abgeschlossen, aber noch nicht festgeschrieben (vor Phase E): genau einmal festschreiben
//   ist erlaubt, d. h. final_number und content_sha256 von NULL auf einen Wert setzen.
//   Die übrigen geschützten Spalten bleiben auch dann unverändert.
// - invoices BEFORE DELETE: abgeschlossene Rechnungen.
// - invoice_documents und archive_log: kein UPDATE, kein DELETE.
// Ausnahme nur mit der Sitzungsvariablen @saldwell_aufbewahrung_abgelaufen = 1
// (Löschen nach Ablauf der Aufbewahrungsfrist, Aufräumen in Tests). Sie gilt nur für die
// eine Verbindung: danach zurücksetzen oder die Verbindung schließen, nie in den Pool zurück.
//
// Jede Anweisung geht einzeln über mysql2 (kein DELIMITER nötig, multipleStatements bleibt aus).
// Läuft auf MariaDB 10.6+ und MySQL 8.0.

const AUSNAHME = 'IFNULL(@saldwell_aufbewahrung_abgelaufen, 0) <> 1';

// Meldungen in reinem ASCII: SIGNAL-Texte landen in Logs und Fehlermeldungen von Werkzeugen.
const MELDUNG_RECHNUNG = 'GoBD: festgeschriebene Rechnung darf nicht geaendert werden';
const MELDUNG_EINMAL = 'GoBD: abgeschlossene Rechnung darf nur einmal festgeschrieben werden';
const MELDUNG_LOESCHEN = 'GoBD: abgeschlossene Rechnung darf nicht geloescht werden';
const MELDUNG_DOKUMENT = 'GoBD: archiviertes Original darf nicht geaendert oder geloescht werden';
const MELDUNG_PROTOKOLL = 'GoBD: Aenderungsprotokoll darf nicht geaendert oder geloescht werden';

const signal = (text) => `SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '${text}';`;

// Spalten, die nach der Festschreibung gleich bleiben müssen (<=> vergleicht NULL-sicher).
const ALLE = ['data', 'number', 'final_number', 'status', 'content_sha256', 'finalized_at', 'issue_date', 'total_gross_cents', 'deleted_at'];
const geaendert = (spalten) => spalten.map((s) => `NOT (NEW.${s} <=> OLD.${s})`).join(' OR ');
const OHNE_FESTSCHREIBUNG = ALLE.filter((s) => s !== 'final_number' && s !== 'content_sha256');

/** Trigger: Name, Tabelle, Zeitpunkt, Körper (BEGIN ... END). */
export const TRIGGER = Object.freeze([
  {
    name: 'saldwell_invoices_bu',
    tabelle: 'invoices',
    ereignis: 'BEFORE UPDATE',
    koerper: `BEGIN
  IF OLD.status = 'erstellt' AND ${AUSNAHME} THEN
    IF OLD.content_sha256 IS NOT NULL THEN
      IF ${geaendert(ALLE)} THEN
        ${signal(MELDUNG_RECHNUNG)}
      END IF;
    ELSE
      IF ${geaendert(OHNE_FESTSCHREIBUNG)}
         OR (OLD.final_number IS NOT NULL AND NOT (NEW.final_number <=> OLD.final_number)) THEN
        ${signal(MELDUNG_EINMAL)}
      END IF;
    END IF;
  END IF;
END`,
  },
  {
    name: 'saldwell_invoices_bd',
    tabelle: 'invoices',
    ereignis: 'BEFORE DELETE',
    koerper: `BEGIN
  IF OLD.status = 'erstellt' AND ${AUSNAHME} THEN
    ${signal(MELDUNG_LOESCHEN)}
  END IF;
END`,
  },
  ...['UPDATE', 'DELETE'].map((art) => ({
    name: `saldwell_invoice_documents_${art === 'UPDATE' ? 'bu' : 'bd'}`,
    tabelle: 'invoice_documents',
    ereignis: `BEFORE ${art}`,
    koerper: `BEGIN
  IF ${AUSNAHME} THEN
    ${signal(MELDUNG_DOKUMENT)}
  END IF;
END`,
  })),
  ...['UPDATE', 'DELETE'].map((art) => ({
    name: `saldwell_archive_log_${art === 'UPDATE' ? 'bu' : 'bd'}`,
    tabelle: 'archive_log',
    ereignis: `BEFORE ${art}`,
    koerper: `BEGIN
  IF ${AUSNAHME} THEN
    ${signal(MELDUNG_PROTOKOLL)}
  END IF;
END`,
  })),
]);

// Fehlercodes, wenn der Datenbank-Nutzer keine Trigger anlegen darf (Shared Hosting, Binlog ohne SUPER).
const RECHTE_FEHLER = new Set([
  'ER_SPECIFIC_ACCESS_DENIED_ERROR', // 1227: SUPER bzw. TRIGGER fehlt
  'ER_BINLOG_CREATE_ROUTINE_NEED_SUPER', // 1419: log_bin an, log_bin_trust_function_creators aus
  'ER_TABLEACCESS_DENIED_ERROR', // 1142: TRIGGER-Recht auf der Tabelle fehlt
  'ER_DBACCESS_DENIED_ERROR', // 1044
  'ER_ACCESS_DENIED_ERROR', // 1045
  'ER_COLUMNACCESS_DENIED_ERROR', // 1143
  'ER_TRG_NO_DEFINER', // MySQL: Definer fehlt
]);

const normal = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

/** Liest die vorhandenen Saldwell-Trigger der aktuellen Datenbank: Name → { tabelle, ereignis, koerper }. */
async function vorhandeneTrigger(pool) {
  const [zeilen] = await pool.query(
    `SELECT TRIGGER_NAME AS name, EVENT_OBJECT_TABLE AS tabelle, ACTION_TIMING AS zeitpunkt,
            EVENT_MANIPULATION AS ereignis, ACTION_STATEMENT AS koerper
       FROM information_schema.TRIGGERS
      WHERE TRIGGER_SCHEMA = DATABASE() AND TRIGGER_NAME LIKE 'saldwell\\_%'`,
  );
  const map = new Map();
  for (const z of zeilen) {
    map.set(z.name, { tabelle: z.tabelle, ereignis: `${z.zeitpunkt} ${z.ereignis}`, koerper: normal(z.koerper) });
  }
  return map;
}

/**
 * Richtet die Schutz-Trigger ein (idempotent). Unveränderte Trigger bleiben stehen,
 * damit es beim Neustart keine Lücke ohne Schutz gibt.
 * @param {import('mysql2/promise').Pool} pool
 * @param {{ log?: { info?: Function, warn?: Function, error?: Function } }} [opts]
 * @returns {Promise<{ aktiv: boolean, grund?: string, neu?: number }>}
 */
export async function schutzEinrichten(pool, { log } = {}) {
  const melde = (stufe, text, extra) => {
    const f = log?.[stufe];
    if (typeof f === 'function') {
      if (extra) f.call(log, extra, text); else f.call(log, text);
    }
  };
  let vorhanden = new Map();
  try {
    vorhanden = await vorhandeneTrigger(pool);
  } catch { /* information_schema nicht lesbar: dann einfach neu anlegen */ }

  let neu = 0;
  try {
    for (const t of TRIGGER) {
      const ist = vorhanden.get(t.name);
      if (ist && ist.tabelle === t.tabelle && ist.ereignis === t.ereignis && ist.koerper === normal(t.koerper)) continue;
      await pool.query(`DROP TRIGGER IF EXISTS \`${t.name}\``);
      await pool.query(`CREATE TRIGGER \`${t.name}\` ${t.ereignis} ON \`${t.tabelle}\` FOR EACH ROW ${t.koerper}`);
      neu++;
    }
  } catch (err) {
    const code = err?.code ?? 'unbekannt';
    if (RECHTE_FEHLER.has(code)) {
      const grund = `Keine Rechte für Datenbank-Trigger (${code}). Das Archiv ist nur durch die App geschützt.`;
      melde('warn', grund, { code });
      return { aktiv: false, grund };
    }
    const grund = `Datenbank-Trigger konnten nicht angelegt werden (${code}). Das Archiv ist nur durch die App geschützt.`;
    melde('error', grund, { err });
    return { aktiv: false, grund };
  }
  if (neu) melde('info', `Archiv-Schutz: ${neu} Datenbank-Trigger angelegt.`);
  return { aktiv: true, neu };
}
