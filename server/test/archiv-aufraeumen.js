// Hilfe für DB-Tests: löscht Rechnungen und Archivdaten von Testfirmen.
// Die GoBD-Trigger (server/archiv/schutz.js) sperren das Löschen festgeschriebener
// Rechnungen, Originale und Protokolleinträge. Ausnahme nur mit der Sitzungsvariable
// @saldwell_aufbewahrung_abgelaufen = 1 auf derselben Verbindung.

/** Löscht Archiv, Nummernkreis und Rechnungen der Firmen (IDs). */
export async function archivAufraeumen(pool, firmenIds) {
  const ids = [...new Set((firmenIds ?? []).filter(Boolean))];
  if (!ids.length) return;
  const conn = await pool.getConnection();
  try {
    await conn.query('SET @saldwell_aufbewahrung_abgelaufen = 1');
    for (const tabelle of ['archive_log', 'invoice_documents', 'number_gap_notes', 'number_series', 'invoices']) {
      await conn.query(`DELETE FROM ${tabelle} WHERE company_id IN (?)`, [ids]);
    }
  } finally {
    await conn.query('SET @saldwell_aufbewahrung_abgelaufen = NULL').catch(() => {});
    conn.release();
  }
}
