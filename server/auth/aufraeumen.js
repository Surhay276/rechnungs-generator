// Aufräumen im Konto-Bereich: Bots sollen die Datenbank nicht über Registrierungen füllen.
// Unbestätigte Konten speichern keine Daten (requireKonto), aber users-, companies- und
// Token-Zeilen blieben sonst liegen. Läuft regelmäßig aus dem Konto-Plugin (server/auth/index.js).
//
// Fremdschlüssel (001_init.sql, 002_konto_daten.sql, 003_schutz.sql):
//   sessions, email_tokens, company_members → users: ON DELETE CASCADE
//   companies.owner_user_id → users: RESTRICT (Firma muss vorher weg)
//   company_members, customers, company_assets → companies: CASCADE
//   invoices → companies: RESTRICT (Firmen mit Rechnungen werden nie gelöscht)
// audit_log hat keine Fremdschlüssel und bleibt (nur INSERT).

const TAG_MS = 24 * 60 * 60 * 1000;
export const STAPEL = 500;
// Höchstens so viele Stapel je Art und Lauf, damit ein Lauf nie lange dauert
const MAX_STAPEL = 20;

/**
 * Löscht unbestätigte Konten, die älter als `aelterAlsTage` sind, samt Sitzungen, E-Mail-Token,
 * Mitgliedschaften und eigener Firma. Übersprungen wird ein Nutzer, dessen Firma Rechnungen,
 * Kunden oder weitere Mitglieder hat. Außerdem: abgelaufene Sitzungen und abgelaufene oder
 * benutzte E-Mail-Token (älter als `tokenTage`).
 *
 * @param {import('mysql2/promise').Pool} pool
 * @param {{ aelterAlsTage?: number, tokenTage?: number, jetzt?: Date, stapel?: number }} [opt]
 * @returns {Promise<{ nutzer: number, firmen: number, sitzungen: number, tokens: number }>}
 */
export async function unbestaetigteLoeschen(pool, { aelterAlsTage = 7, tokenTage = 3, jetzt = new Date(), stapel = STAPEL } = {}) {
  const zaehler = { nutzer: 0, firmen: 0, sitzungen: 0, tokens: 0 };
  const grenzeNutzer = new Date(jetzt.getTime() - aelterAlsTage * TAG_MS);
  const grenzeToken = new Date(jetzt.getTime() - tokenTage * TAG_MS);
  const limit = Math.max(1, Math.min(STAPEL, Math.trunc(stapel)));

  // 1. Unbestätigte Konten (je Stapel eine Transaktion)
  for (let i = 0; i < MAX_STAPEL; i += 1) {
    const r = await loescheStapel(pool, grenzeNutzer, jetzt, limit);
    zaehler.nutzer += r.nutzer;
    zaehler.firmen += r.firmen;
    zaehler.sitzungen += r.sitzungen;
    zaehler.tokens += r.tokens;
    if (r.gefunden < limit) break;
  }

  // 2. Abgelaufene Sitzungen
  zaehler.sitzungen += await loescheInStapeln(pool,
    'DELETE FROM sessions WHERE expires_at <= ? LIMIT ?', [jetzt], limit);

  // 3. Abgelaufene oder benutzte E-Mail-Token
  zaehler.tokens += await loescheInStapeln(pool,
    'DELETE FROM email_tokens WHERE expires_at <= ? OR (used_at IS NOT NULL AND used_at <= ?) LIMIT ?',
    [grenzeToken, grenzeToken], limit);

  // 4. Ausstehende E-Mail-Änderungen ohne gültigen Link vergessen (server/auth/kontodaten.js)
  await pool.query(
    `UPDATE users u SET u.pending_email = NULL
      WHERE u.pending_email IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM email_tokens t
                         WHERE t.user_id = u.id AND t.purpose = 'email_change' AND t.used_at IS NULL AND t.expires_at > ?)
      LIMIT ?`,
    [jetzt, STAPEL * MAX_STAPEL]);

  return zaehler;
}

async function loescheInStapeln(pool, sql, werte, limit) {
  let summe = 0;
  for (let i = 0; i < MAX_STAPEL; i += 1) {
    const [r] = await pool.query(sql, [...werte, limit]);
    summe += r.affectedRows;
    if (r.affectedRows < limit) break;
  }
  return summe;
}

async function loescheStapel(pool, grenze, jetzt, limit) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // Kandidaten sperren (FOR UPDATE): eine gleichzeitige Bestätigung wartet,
    // bis der Stapel fertig ist, und findet dann keinen Token mehr.
    const [zeilen] = await conn.query(
      `SELECT u.id FROM users u
        WHERE u.email_verified_at IS NULL AND u.created_at < ?
          AND NOT EXISTS (
            SELECT 1 FROM companies c
             WHERE c.owner_user_id = u.id
               AND (EXISTS (SELECT 1 FROM invoices i WHERE i.company_id = c.id)
                 OR EXISTS (SELECT 1 FROM customers k WHERE k.company_id = c.id)
                 OR EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.user_id <> u.id)))
        ORDER BY u.created_at
        LIMIT ?
        FOR UPDATE`,
      [grenze, limit],
    );
    const ids = zeilen.map((z) => z.id);
    if (!ids.length) {
      await conn.commit();
      return { gefunden: 0, nutzer: 0, firmen: 0, sitzungen: 0, tokens: 0 };
    }
    const [s] = await conn.query('DELETE FROM sessions WHERE user_id IN (?)', [ids]);
    const [t] = await conn.query('DELETE FROM email_tokens WHERE user_id IN (?)', [ids]);
    // Firma vor dem Nutzer (RESTRICT); Mitgliedschaften, Kunden und Bilder folgen per CASCADE.
    // Hat eine Firma inzwischen doch Rechnungen, scheitert das an RESTRICT und der Stapel wird zurückgerollt.
    const [f] = await conn.query('DELETE FROM companies WHERE owner_user_id IN (?)', [ids]);
    const [u] = await conn.query('DELETE FROM users WHERE id IN (?) AND email_verified_at IS NULL', [ids]);
    await conn.query(
      'INSERT INTO audit_log (company_id, user_id, action, entity, entity_id, created_at, details) VALUES (NULL, NULL, ?, ?, NULL, ?, ?)',
      ['konto.unbestaetigt_geloescht', 'user', jetzt, JSON.stringify({ nutzer: u.affectedRows, firmen: f.affectedRows })],
    );
    await conn.commit();
    return {
      gefunden: ids.length, nutzer: u.affectedRows, firmen: f.affectedRows, sitzungen: s.affectedRows, tokens: t.affectedRows,
    };
  } catch (err) {
    try { await conn.rollback(); } catch { /* Verbindung ggf. kaputt */ }
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Startet das regelmäßige Aufräumen: einmal nach `ersterLaufMs`, dann alle `intervallMs`.
 * Zeitgeber mit unref(), damit sie den Prozess (und Tests) nie am Leben halten.
 * Fehler werden nur geloggt. Liefert { lauf, stopp }.
 */
export function starteAufraeumen(pool, log, {
  ersterLaufMs = 60 * 1000, intervallMs = 6 * 60 * 60 * 1000, aelterAlsTage = 7, tokenTage = 3,
} = {}) {
  let aktiv = null; // laufendes Promise, nie zwei Läufe gleichzeitig
  let gestoppt = false;
  let intervall = null;

  function lauf() {
    if (gestoppt) return Promise.resolve(null);
    if (aktiv) return aktiv;
    aktiv = unbestaetigteLoeschen(pool, { aelterAlsTage, tokenTage })
      .then((z) => {
        if (z.nutzer || z.firmen || z.sitzungen || z.tokens) log.info({ aufraeumen: z }, 'Konto-Aufräumen erledigt');
        return z;
      })
      .catch((err) => { log.error({ err }, 'Konto-Aufräumen fehlgeschlagen'); return null; })
      .finally(() => { aktiv = null; });
    return aktiv;
  }

  const erster = setTimeout(() => {
    lauf();
    if (!gestoppt) {
      intervall = setInterval(lauf, intervallMs);
      intervall.unref();
    }
  }, ersterLaufMs);
  erster.unref();

  async function stopp() {
    gestoppt = true;
    clearTimeout(erster);
    if (intervall) clearInterval(intervall);
    if (aktiv) await aktiv;
  }

  return { lauf, stopp };
}
