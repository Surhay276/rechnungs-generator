// SQL für die Cloud-Daten. Jede Abfrage ist auf eine Firma beschränkt (company_id).
// conn ist ein mysql2-Pool oder eine Verbindung (für Transaktionen).

const DEADLOCK = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT']);

/**
 * Führt fn(conn) in einer Transaktion aus (READ COMMITTED: jede Abfrage sieht
 * den neuesten bestätigten Stand, wichtig für das Zählen nach der Firmensperre).
 * Bei Deadlock bis zu dreimal neu versuchen.
 */
export async function inTransaktion(pool, fn) {
  for (let versuch = 1; ; versuch++) {
    const conn = await pool.getConnection();
    try {
      await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await conn.beginTransaction();
      const ergebnis = await fn(conn);
      await conn.commit();
      return ergebnis;
    } catch (err) {
      try { await conn.rollback(); } catch { /* Verbindung ggf. schon weg */ }
      if (DEADLOCK.has(err?.code) && versuch < 3) continue;
      throw err;
    } finally {
      conn.release();
    }
  }
}

/** JSON-Spalte robust lesen (mysql2 liefert je nach Server Objekt oder Text). */
export function jsonLesen(wert) {
  if (wert === null || wert === undefined) return null;
  if (typeof wert === 'string') return JSON.parse(wert);
  if (Buffer.isBuffer(wert)) return JSON.parse(wert.toString('utf8'));
  return wert;
}

export const iso = (d) => (d instanceof Date ? d.toISOString() : d ?? null);

export async function protokoll(conn, { companyId, userId, action, entity, entityId, details = null }) {
  await conn.query(
    'INSERT INTO audit_log (company_id, user_id, action, entity, entity_id, created_at, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [companyId, userId ?? null, action, entity, entityId, new Date(), details ? JSON.stringify(details) : null],
  );
}

// ---------- Firma ----------

export async function firmaLesen(conn, companyId, { sperren = false } = {}) {
  const [zeilen] = await conn.query(
    `SELECT id, name, plan, settings, settings_version FROM companies WHERE id = ?${sperren ? ' FOR UPDATE' : ''}`,
    [companyId],
  );
  return zeilen[0] ?? null;
}

export async function einstellungenSpeichern(conn, companyId, settings, version) {
  const [r] = await conn.query(
    'UPDATE companies SET settings = ?, settings_version = settings_version + 1, updated_at = ? WHERE id = ? AND settings_version = ?',
    [JSON.stringify(settings), new Date(), companyId, version],
  );
  return r.affectedRows === 1;
}

/** Anzeigename der Firma (companies.name), z. B. nach dem Speichern der Einstellungen. */
export async function firmenNameSetzen(conn, companyId, name) {
  await conn.query('UPDATE companies SET name = ? WHERE id = ?', [name, companyId]);
}

/**
 * Abgeschlossene, in Saldwell erstellte Rechnungen im Zeitraum [von, bis).
 * Stornorechnungen zählen nicht: Wer eine falsche Rechnung korrigieren muss (§14c UStG),
 * darf daran nicht durch die Monatsgrenze gehindert werden.
 */
export async function erstelltImZeitraum(conn, companyId, von, bis) {
  const [[z]] = await conn.query(
    `SELECT COUNT(*) AS n FROM invoices
      WHERE company_id = ? AND source = 'app' AND status = 'erstellt' AND kind <> 'storno'
        AND finalized_at >= ? AND finalized_at < ?`,
    [companyId, von, bis],
  );
  return Number(z.n);
}

// ---------- Kunden ----------

export async function kundenListe(conn, companyId) {
  const [zeilen] = await conn.query(
    `SELECT client_id, data, version, updated_at FROM customers
      WHERE company_id = ? AND deleted_at IS NULL AND client_id IS NOT NULL
      ORDER BY name, client_id`,
    [companyId],
  );
  return zeilen;
}

export async function kundeLesen(conn, companyId, clientId, { sperren = false } = {}) {
  const [zeilen] = await conn.query(
    `SELECT id, client_id, data, version, updated_at, deleted_at FROM customers
      WHERE company_id = ? AND client_id = ?${sperren ? ' FOR UPDATE' : ''}`,
    [companyId, clientId],
  );
  return zeilen[0] ?? null;
}

export async function kundeAnlegen(conn, z) {
  await conn.query(
    `INSERT INTO customers (id, company_id, client_id, name, email, data, source, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'app', 1, ?, ?)`,
    [z.id, z.companyId, z.clientId, z.name, z.email, JSON.stringify(z.data), z.jetzt, z.jetzt],
  );
}

/** Ändert einen Kunden, wenn die Version passt. Belebt gelöschte Kunden wieder. */
export async function kundeAendern(conn, z) {
  const [r] = await conn.query(
    `UPDATE customers SET name = ?, email = ?, data = ?, version = version + 1, updated_at = ?, deleted_at = NULL
      WHERE company_id = ? AND client_id = ? AND version = ?`,
    [z.name, z.email, JSON.stringify(z.data), z.jetzt, z.companyId, z.clientId, z.version],
  );
  return r.affectedRows === 1;
}

export async function kundeLoeschen(conn, companyId, clientId) {
  const [r] = await conn.query(
    `UPDATE customers SET deleted_at = ?, version = version + 1, updated_at = ?
      WHERE company_id = ? AND client_id = ? AND deleted_at IS NULL`,
    [new Date(), new Date(), companyId, clientId],
  );
  return r.affectedRows === 1;
}

// ---------- Rechnungen ----------

export async function rechnungsListe(conn, companyId) {
  const [zeilen] = await conn.query(
    `SELECT client_id, number, status, kind, issue_date, customer_name, total_gross_cents, currency,
            version, updated_at, finalized_at, source
       FROM invoices
      WHERE company_id = ? AND deleted_at IS NULL
      ORDER BY updated_at DESC, client_id`,
    [companyId],
  );
  return zeilen;
}

export async function rechnungLesen(conn, companyId, clientId, { sperren = false } = {}) {
  const [zeilen] = await conn.query(
    `SELECT id, client_id, data, status, source, version, updated_at, finalized_at, deleted_at FROM invoices
      WHERE company_id = ? AND client_id = ?${sperren ? ' FOR UPDATE' : ''}`,
    [companyId, clientId],
  );
  return zeilen[0] ?? null;
}

export async function rechnungAnlegen(conn, z) {
  const s = z.spalten;
  await conn.query(
    `INSERT INTO invoices (id, company_id, client_id, number, status, kind, issue_date, customer_name, currency,
                           total_gross_cents, data, source, version, finalized_at, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'app', 1, ?, ?, ?, ?)`,
    [z.id, z.companyId, z.clientId, s.number, s.status, s.kind, s.issue_date, s.customer_name, s.currency,
      s.total_gross_cents, JSON.stringify(z.data), z.finalizedAt, z.userId, z.jetzt, z.jetzt],
  );
}

/**
 * Ändert eine Rechnung (Version muss passen, gespeicherter Status darf nicht 'erstellt' sein).
 * Beim Abschluss wird source = 'app': abgeschlossen in Saldwell zählt zur Grenze.
 */
export async function rechnungAendern(conn, z) {
  const s = z.spalten;
  const [r] = await conn.query(
    `UPDATE invoices SET number = ?, status = ?, kind = ?, issue_date = ?, customer_name = ?, currency = ?,
            total_gross_cents = ?, data = ?, version = version + 1, updated_at = ?, deleted_at = NULL,
            finalized_at = ?, source = IF(? IS NULL, source, 'app')
      WHERE company_id = ? AND client_id = ? AND version = ? AND status = 'entwurf'`,
    [s.number, s.status, s.kind, s.issue_date, s.customer_name, s.currency, s.total_gross_cents,
      JSON.stringify(z.data), z.jetzt, z.finalizedAt, z.finalizedAt, z.companyId, z.clientId, z.version],
  );
  return r.affectedRows === 1;
}

export async function rechnungLoeschen(conn, companyId, clientId) {
  const [r] = await conn.query(
    `UPDATE invoices SET deleted_at = ?, version = version + 1, updated_at = ?
      WHERE company_id = ? AND client_id = ? AND deleted_at IS NULL AND status = 'entwurf'`,
    [new Date(), new Date(), companyId, clientId],
  );
  return r.affectedRows === 1;
}

// ---------- Zählen für die Grenzen ----------

/** Offene (nicht gelöschte) Entwürfe der Firma. */
export async function entwuerfeAnzahl(conn, companyId) {
  const [[z]] = await conn.query(
    "SELECT COUNT(*) AS n FROM invoices WHERE company_id = ? AND status = 'entwurf' AND deleted_at IS NULL",
    [companyId],
  );
  return Number(z.n);
}

/** Nicht gelöschte Kunden der Firma. */
export async function kundenAnzahl(conn, companyId) {
  const [[z]] = await conn.query(
    'SELECT COUNT(*) AS n FROM customers WHERE company_id = ? AND deleted_at IS NULL', [companyId],
  );
  return Number(z.n);
}

/** Importierte Rechnungen der Firma (alle Zeiten). */
export async function importierteRechnungen(conn, companyId) {
  const [[z]] = await conn.query(
    "SELECT COUNT(*) AS n FROM invoices WHERE company_id = ? AND source = 'import'", [companyId],
  );
  return Number(z.n);
}
