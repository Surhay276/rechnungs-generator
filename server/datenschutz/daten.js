// Datenschutz im Konto (DSGVO): Auskunft und Datenübertragbarkeit (Art. 15, Art. 20)
// sowie Löschen des Kontos (Art. 17) mit Rücksicht auf die Aufbewahrungspflicht (§ 147 AO,
// § 14b UStG, GoBD). Alle Funktionen bekommen eine mysql2-Verbindung oder den Pool.
//
// Löschen in drei Fällen je eigener Firma (Rolle owner):
//   'loeschen'    Firma ohne abgeschlossene Rechnungen, Originale und Archiv-Protokoll:
//                 alles wird endgültig gelöscht.
//   'aufbewahren' Firma mit Archiv (GoBD): festgeschriebene Rechnungen, Originale und das
//                 Protokoll bleiben gesperrt liegen, bis die Frist abgelaufen ist. Adressbuch,
//                 Angebote, Serien, Einladungen und Entwürfe werden gelöscht, der Zugang endet.
//   'blockiert'   Firma mit weiteren Personen im Team: erst die Personen entfernen.
// In fremden Firmen (Rolle member oder accountant) endet nur die Mitgliedschaft.
import { neuerToken } from '../lib/ids.js';
import { hashPasswort } from '../auth/passwort.js';

export const EXPORT_FORMAT = 'saldwell-datenexport';
export const EXPORT_VERSION = 1;
export const MAX_PROTOKOLL = 5000;

/**
 * Aufbewahrung in Jahren ab Ende des Kalenderjahres der letzten Rechnung.
 * Seit 2025 gelten für Buchungsbelege 8 Jahre (§ 147 Abs. 3 AO, § 14b Abs. 1 UStG in der
 * Fassung des BEG IV). Wir rechnen vorsichtig mit 10 Jahren, bis die offene Frage geklärt ist
 * (siehe docs/recht/rechtspruefung.md).
 */
export const AUFBEWAHRUNG_JAHRE = 10;

const iso = (d) => (d instanceof Date ? d.toISOString() : (d ?? null));
/** BIGINT kommt aus mysql2 als Text: als ganze Zahl (Cent) liefern, solange sicher. */
const cent = (wert) => {
  if (wert === null || wert === undefined) return null;
  const n = Number(wert);
  return Number.isSafeInteger(n) ? n : String(wert);
};
const json = (wert) => {
  if (wert === null || wert === undefined) return null;
  if (typeof wert === 'string') { try { return JSON.parse(wert); } catch { return wert; } }
  return wert;
};

/** Alle personenbezogenen Daten einer Person als JSON-Objekt (Art. 15, Art. 20 DSGVO). */
export async function sammleDaten(db, userId, { jetzt = new Date() } = {}) {
  const [u] = await db.query(
    'SELECT id, email, name, pending_email, locale, email_verified_at, created_at, updated_at FROM users WHERE id = ? AND deleted_at IS NULL',
    [userId],
  );
  if (!u[0]) return null;
  const [sitzungen] = await db.query(
    'SELECT created_at, last_seen_at, expires_at, user_agent FROM sessions WHERE user_id = ? ORDER BY created_at',
    [userId],
  );
  const [mitglied] = await db.query(
    `SELECT c.id, c.name, c.plan, c.created_at, m.role, m.created_at AS seit
       FROM company_members m JOIN companies c ON c.id = m.company_id
      WHERE m.user_id = ? ORDER BY (m.role = 'owner') DESC, m.created_at`,
    [userId],
  );
  const firmen = [];
  for (const f of mitglied) {
    const eintrag = {
      id: f.id, name: f.name, tarif: f.plan, rolle: f.role, angelegtAm: iso(f.created_at), mitgliedSeit: iso(f.seit),
    };
    if (f.role === 'owner') eintrag.daten = await firmenDaten(db, f.id);
    else eintrag.hinweis = 'Die Daten dieser Firma verwaltet ihr Inhaber. Hier steht nur deine Mitgliedschaft.';
    firmen.push(eintrag);
  }
  const [protokoll] = await db.query(
    'SELECT action, company_id, created_at, details FROM audit_log WHERE user_id = ? ORDER BY id DESC LIMIT ?',
    [userId, MAX_PROTOKOLL],
  );
  const abo = await aboDaten(db, userId);
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    erstelltAm: jetzt.toISOString(),
    hinweis: 'Das sind alle Daten, die Saldwell zu deinem Konto speichert (Art. 15 und Art. 20 DSGVO). '
      + 'Die archivierten Originale (PDF, XML) deiner Rechnungen lädst du im Archiv als ZIP herunter.',
    konto: {
      id: u[0].id, email: u[0].email, name: u[0].name ?? null, emailAusstehend: u[0].pending_email ?? null, sprache: u[0].locale,
      emailBestaetigtAm: iso(u[0].email_verified_at), angelegtAm: iso(u[0].created_at), geaendertAm: iso(u[0].updated_at),
    },
    sitzungen: sitzungen.map((s) => ({
      angemeldetAm: iso(s.created_at), zuletztAktiv: iso(s.last_seen_at), laeuftAb: iso(s.expires_at), geraet: s.user_agent ?? null,
    })),
    firmen,
    abo,
    protokoll: protokoll.map((p) => ({
      aktion: p.action, firma: p.company_id ?? null, zeitpunkt: iso(p.created_at), details: json(p.details),
    })),
  };
}

/**
 * Abo-Stand (Phase H) ohne Stripe-Geheimnisse und Kennungen, dazu die eigenen Abo-Rechnungen von Saldwell
 * (ohne PDF/XML; die lädt die Person unter „Tarif und Abo“).
 */
async function aboDaten(db, userId) {
  const [[u]] = await db.query('SELECT trial_ends_at, trial_reminded_at, plan_manual FROM users WHERE id = ?', [userId]);
  const [[s]] = await db.query(
    `SELECT plan, intervall, founder, status, current_period_end, cancel_at_period_end, canceled_at, business,
            immediate_start, billing, created_at, updated_at
       FROM subscriptions WHERE user_id = ?`, [userId]);
  const [rechnungen] = await db.query(
    `SELECT number, kind, issue_date, period_start, period_end, net_cents, tax_cents, gross_cents, currency, buyer,
            sent_at, created_at
       FROM billing_invoices WHERE user_id = ? ORDER BY issue_date, number`, [userId]);
  const tag = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : (d ?? null));
  return {
    testphaseEndetAm: iso(u?.trial_ends_at ?? null),
    testphaseHinweisAm: iso(u?.trial_reminded_at ?? null),
    festerTarif: u?.plan_manual ?? null,
    abo: s ? {
      tarif: s.plan ?? null, intervall: s.intervall ?? null, gruenderpreis: Boolean(s.founder), status: s.status ?? null,
      laeuftBis: iso(s.current_period_end), kuendigungZumEnde: Boolean(s.cancel_at_period_end), gekuendigtAm: iso(s.canceled_at),
      unternehmer: s.business === null || s.business === undefined ? null : Boolean(s.business),
      sofortBeginn: Boolean(s.immediate_start), rechnungsanschrift: json(s.billing),
      angelegtAm: iso(s.created_at), geaendertAm: iso(s.updated_at),
    } : null,
    rechnungen: rechnungen.map((r) => ({
      nummer: r.number, art: r.kind, datum: tag(r.issue_date), zeitraumVon: tag(r.period_start), zeitraumBis: tag(r.period_end),
      nettoCents: cent(r.net_cents), steuerCents: cent(r.tax_cents), bruttoCents: cent(r.gross_cents), waehrung: r.currency,
      kaeufer: json(r.buyer), versendetAm: iso(r.sent_at), angelegtAm: iso(r.created_at),
    })),
  };
}

async function firmenDaten(db, companyId) {
  const q = async (sql) => (await db.query(sql, [companyId]))[0];
  const [einst] = await db.query('SELECT settings, plus_settings, pro_settings FROM companies WHERE id = ?', [companyId]);
  const kunden = await q(`SELECT client_id, name, email, data, source, created_at, updated_at, deleted_at
                            FROM customers WHERE company_id = ? ORDER BY name`);
  const rechnungen = await q(`SELECT client_id, number, final_number, status, kind, issue_date, due_date, customer_name,
                                     currency, total_gross_cents, paid_cents, payment_status, paid_at, sent_at,
                                     finalized_at, content_sha256, data, source, created_at, updated_at, deleted_at
                                FROM invoices WHERE company_id = ? ORDER BY issue_date, created_at`);
  const zahlungen = await q(`SELECT p.amount_cents, p.paid_on, p.note, p.created_at, p.deleted_at, i.client_id
                               FROM invoice_payments p JOIN invoices i ON i.id = p.invoice_id
                              WHERE p.company_id = ? ORDER BY p.paid_on`);
  const angebote = await q(`SELECT client_id, number, status, issue_date, valid_until, customer_name, customer_email,
                                   currency, total_gross_cents, data, created_at, updated_at, deleted_at
                              FROM offers WHERE company_id = ? ORDER BY created_at`);
  const serien = await q(`SELECT name, customer_name, data, interval_unit, interval_count, next_date, end_date, mode,
                                 recipient, active, run_count, created_at, deleted_at
                            FROM recurring_invoices WHERE company_id = ? ORDER BY created_at`);
  const versand = await q(`SELECT kind, recipient, cc, subject, status, automatic, created_at
                             FROM mail_sends WHERE company_id = ? ORDER BY created_at`);
  const nachrichtenvorlagen = await q(`SELECT name, subject, body, created_at, updated_at
                                         FROM message_templates WHERE company_id = ? ORDER BY name`);
  const mahnungen = await q(`SELECT d.level, d.open_cents, d.interest_cents, d.fee_cents, d.total_cents, d.pay_until,
                                    d.created_at, i.client_id
                               FROM dunning_notices d JOIN invoices i ON i.id = d.invoice_id
                              WHERE d.company_id = ? ORDER BY d.created_at`);
  const team = await q(`SELECT u.email, m.role, m.created_at FROM company_members m JOIN users u ON u.id = m.user_id
                         WHERE m.company_id = ? ORDER BY m.created_at`);
  const einladungen = await q(`SELECT email, role, created_at, expires_at, accepted_at, revoked_at
                                 FROM company_invites WHERE company_id = ? ORDER BY created_at`);
  const dateien = await q('SELECT sha256, bytes, created_at FROM company_assets WHERE company_id = ? ORDER BY created_at');
  const originale = await q(`SELECT d.kind, d.filename, d.size, d.sha256, d.created_at, i.client_id
                               FROM invoice_documents d JOIN invoices i ON i.id = d.invoice_id
                              WHERE d.company_id = ? ORDER BY d.created_at`);
  return {
    einstellungen: json(einst[0]?.settings),
    plusEinstellungen: json(einst[0]?.plus_settings),
    proEinstellungen: json(einst[0]?.pro_settings),
    kunden: kunden.map((k) => ({
      id: k.client_id, name: k.name, email: k.email, quelle: k.source, daten: json(k.data),
      angelegtAm: iso(k.created_at), geaendertAm: iso(k.updated_at), geloeschtAm: iso(k.deleted_at),
    })),
    rechnungen: rechnungen.map((r) => ({
      id: r.client_id, nummer: r.final_number ?? r.number, status: r.status, art: r.kind, datum: r.issue_date,
      faellig: r.due_date, kunde: r.customer_name, waehrung: r.currency, bruttoCent: cent(r.total_gross_cents),
      bezahltCent: cent(r.paid_cents), zahlstatus: r.payment_status, bezahltAm: r.paid_at, versendetAm: iso(r.sent_at),
      festgeschriebenAm: iso(r.finalized_at), pruefsumme: r.content_sha256, quelle: r.source, daten: json(r.data),
      angelegtAm: iso(r.created_at), geaendertAm: iso(r.updated_at), geloeschtAm: iso(r.deleted_at),
    })),
    zahlungen: zahlungen.map((z) => ({
      rechnung: z.client_id, betragCent: cent(z.amount_cents), am: z.paid_on, notiz: z.note,
      erfasstAm: iso(z.created_at), geloeschtAm: iso(z.deleted_at),
    })),
    angebote: angebote.map((a) => ({
      id: a.client_id, nummer: a.number, status: a.status, datum: a.issue_date, gueltigBis: a.valid_until,
      kunde: a.customer_name, kundeEmail: a.customer_email, waehrung: a.currency, bruttoCent: cent(a.total_gross_cents),
      daten: json(a.data), angelegtAm: iso(a.created_at), geaendertAm: iso(a.updated_at), geloeschtAm: iso(a.deleted_at),
    })),
    serien: serien.map((s) => ({
      name: s.name, kunde: s.customer_name, daten: json(s.data), intervall: s.interval_unit, anzahl: s.interval_count,
      naechstesDatum: s.next_date, ende: s.end_date, modus: s.mode, empfaenger: s.recipient, aktiv: Boolean(s.active),
      laeufe: s.run_count, angelegtAm: iso(s.created_at), geloeschtAm: iso(s.deleted_at),
    })),
    versand: versand.map((v) => ({
      art: v.kind, an: v.recipient, kopie: v.cc, betreff: v.subject, status: v.status,
      automatisch: Boolean(v.automatic), am: iso(v.created_at),
    })),
    nachrichtenvorlagen: nachrichtenvorlagen.map((v) => ({
      name: v.name, betreff: v.subject, nachricht: v.body, angelegtAm: iso(v.created_at), geaendertAm: iso(v.updated_at),
    })),
    mahnungen: mahnungen.map((m) => ({
      rechnung: m.client_id, stufe: m.level, offenCent: cent(m.open_cents), zinsenCent: cent(m.interest_cents),
      gebuehrCent: cent(m.fee_cents), summeCent: cent(m.total_cents), zahlbarBis: m.pay_until, am: iso(m.created_at),
    })),
    team: team.map((t) => ({ email: t.email, rolle: t.role, seit: iso(t.created_at) })),
    einladungen: einladungen.map((e) => ({
      email: e.email, rolle: e.role, am: iso(e.created_at), laeuftAb: iso(e.expires_at),
      angenommenAm: iso(e.accepted_at), zurueckgezogenAm: iso(e.revoked_at),
    })),
    dateien: dateien.map((d) => ({ sha256: d.sha256, bytes: d.bytes, am: iso(d.created_at) })),
    originale: originale.map((o) => ({
      rechnung: o.client_id, art: o.kind, dateiname: o.filename, bytes: o.size, sha256: o.sha256, am: iso(o.created_at),
    })),
  };
}

/** Ende der Aufbewahrung: 31.12. des Jahres der letzten Rechnung plus AUFBEWAHRUNG_JAHRE. */
export function aufbewahrenBis(letztesDatum) {
  if (!letztesDatum) return null;
  const jahr = Number(String(letztesDatum instanceof Date ? letztesDatum.toISOString() : letztesDatum).slice(0, 4));
  if (!Number.isInteger(jahr) || jahr < 2000) return null;
  return `${jahr + AUFBEWAHRUNG_JAHRE}-12-31`;
}

/**
 * Was mit einer eigenen Firma beim Löschen passiert (ändert nichts):
 * 'blockiert' (noch andere Mitglieder), 'aufbewahren' (GoBD-Archiv vorhanden) oder 'loeschen'.
 * @returns {Promise<{ modus: string, mitglieder: number, archiv: { rechnungen, originale, protokoll }, aufbewahrenBis: string | null }>}
 */
export async function firmaPlan(db, companyId, userId) {
  const [[mz]] = await db.query('SELECT COUNT(*) AS n FROM company_members WHERE company_id = ? AND user_id <> ?', [companyId, userId]);
  const [[rz]] = await db.query(
    "SELECT COUNT(*) AS n, MAX(COALESCE(issue_date, DATE(finalized_at))) AS letzte FROM invoices WHERE company_id = ? AND status = 'erstellt'",
    [companyId],
  );
  const [[dz]] = await db.query('SELECT COUNT(*) AS n FROM invoice_documents WHERE company_id = ?', [companyId]);
  const [[pz]] = await db.query('SELECT COUNT(*) AS n FROM archive_log WHERE company_id = ?', [companyId]);
  const archiv = { rechnungen: Number(rz.n), originale: Number(dz.n), protokoll: Number(pz.n) };
  const mitglieder = Number(mz.n);
  const hatArchiv = archiv.rechnungen + archiv.originale + archiv.protokoll > 0;
  let modus = 'loeschen';
  if (mitglieder > 0) modus = 'blockiert';
  else if (hatArchiv) modus = 'aufbewahren';
  return { modus, mitglieder, archiv, aufbewahrenBis: hatArchiv ? aufbewahrenBis(rz.letzte ?? null) : null };
}

/**
 * Was beim Löschen passieren würde. Ändert nichts.
 * @returns {Promise<{ firmen: Array<{ id, name, rolle, modus, mitglieder, archiv: { rechnungen, originale, protokoll }, aufbewahrenBis }>,
 *                     blockiert: boolean, archiv: boolean }>}
 */
export async function loeschPlan(db, userId, { sperren = false } = {}) {
  const fu = sperren ? ' FOR UPDATE' : '';
  const [mitglied] = await db.query(
    `SELECT c.id, c.name, m.role FROM company_members m JOIN companies c ON c.id = m.company_id
      WHERE m.user_id = ? ORDER BY (m.role = 'owner') DESC, m.created_at${fu}`,
    [userId],
  );
  // Eigene Firmen, in denen die Person nicht (mehr) als Mitglied steht, gehören trotzdem dazu
  const [eigene] = await db.query(`SELECT id, name FROM companies WHERE owner_user_id = ?${fu}`, [userId]);
  const liste = mitglied.map((m) => ({ id: m.id, name: m.name, rolle: m.role }));
  for (const e of eigene) if (!liste.some((x) => x.id === e.id)) liste.push({ id: e.id, name: e.name, rolle: 'owner' });

  const firmen = [];
  for (const f of liste) {
    if (f.rolle !== 'owner') { firmen.push({ ...f, modus: 'verlassen' }); continue; }
    firmen.push({ ...f, ...(await firmaPlan(db, f.id, userId)) });
  }
  return {
    firmen,
    blockiert: firmen.some((f) => f.modus === 'blockiert'),
    archiv: firmen.some((f) => f.modus === 'aufbewahren'),
  };
}

/** Platzhalter-Adresse für ein geschlossenes Konto (gibt die echte Adresse für eine neue Registrierung frei). */
export const geschlosseneEmail = (userId) => `geloescht-${String(userId).toLowerCase()}@konto.invalid`;

/**
 * Löscht das Konto in einer Transaktion (conn mit beginTransaction). Vorher loeschPlan prüfen:
 * blockiert → nicht aufrufen. Liefert { modus: 'geloescht' | 'geschlossen', firmen: [...] }.
 */
export async function kontoLoeschen(conn, userId, { jetzt = new Date() } = {}) {
  const plan = await loeschPlan(conn, userId, { sperren: true });
  if (plan.blockiert) throw new Error('Konto mit Team kann nicht gelöscht werden');
  const ergebnis = [];
  for (const f of plan.firmen) {
    if (f.modus === 'verlassen') {
      await conn.query('DELETE FROM company_members WHERE company_id = ? AND user_id = ?', [f.id, userId]);
      ergebnis.push({ id: f.id, modus: 'verlassen' });
    } else if (f.modus === 'loeschen') {
      await firmaLoeschen(conn, f.id);
      ergebnis.push({ id: f.id, modus: 'geloescht' });
    } else {
      await firmaStilllegen(conn, f.id, userId, jetzt);
      ergebnis.push({ id: f.id, modus: 'aufbewahrt', aufbewahrenBis: f.aufbewahrenBis });
    }
  }
  const bleibt = ergebnis.some((e) => e.modus === 'aufbewahrt');
  await conn.query('DELETE FROM sessions WHERE user_id = ?', [userId]);
  await conn.query('DELETE FROM email_tokens WHERE user_id = ?', [userId]);
  if (bleibt) {
    // Die Firma mit Archiv verweist noch auf die Person (companies.owner_user_id, RESTRICT).
    // Die Zeile bleibt ohne E-Mail und ohne nutzbares Passwort, die Anmeldung ist unmöglich.
    const zufall = await hashPasswort(neuerToken());
    await conn.query('UPDATE users SET email = ?, name = NULL, pending_email = NULL, password_hash = ?, deleted_at = ? WHERE id = ?',
      [geschlosseneEmail(userId), zufall, jetzt, userId]);
    await conn.query(
      'INSERT INTO audit_log (company_id, user_id, action, entity, entity_id, created_at, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [null, userId, 'konto.geschlossen', 'user', userId, jetzt, JSON.stringify({ firmen: ergebnis })],
    );
    return { modus: 'geschlossen', firmen: ergebnis };
  }
  // Ohne Archiv: Protokoll-Einträge der Person mitlöschen, dann die Person selbst
  await conn.query('DELETE FROM audit_log WHERE user_id = ?', [userId]);
  await conn.query('DELETE FROM users WHERE id = ?', [userId]);
  // Nur ein anonymer Vermerk bleibt (ohne Personenbezug außer der zufälligen ID)
  await conn.query(
    'INSERT INTO audit_log (company_id, user_id, action, entity, entity_id, created_at, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [null, null, 'konto.geloescht', 'user', userId, jetzt, JSON.stringify({ firmen: ergebnis.length })],
  );
  return { modus: 'geloescht', firmen: ergebnis };
}

/** Firma ohne Archiv vollständig löschen. Reihenfolge wegen RESTRICT-Fremdschlüsseln. */
export async function firmaLoeschen(conn, companyId) {
  for (const sql of [
    'DELETE FROM dunning_notices WHERE company_id = ?',
    'DELETE FROM invoice_payments WHERE company_id = ?',
    'DELETE FROM invoices WHERE company_id = ?',
    'DELETE FROM number_gap_notes WHERE company_id = ?',
    'DELETE FROM number_series WHERE company_id = ?',
    'DELETE FROM audit_log WHERE company_id = ?',
    // Rest über ON DELETE CASCADE: Mitglieder, Kunden, Dateien, Versand, Angebote, Serien, Einladungen, DATEV
    'DELETE FROM companies WHERE id = ?',
  ]) await conn.query(sql, [companyId]);
}

/**
 * Firma mit Archiv stilllegen: Archiv bleibt unverändert (Trigger schützen es ohnehin),
 * alles andere, was nicht aufbewahrt werden muss, wird gelöscht.
 */
export async function firmaStilllegen(conn, companyId, userId, jetzt) {
  // Entwürfe ohne Original (Entwürfe sind keine Buchungsbelege)
  const [entwuerfe] = await conn.query(
    `SELECT i.id FROM invoices i WHERE i.company_id = ? AND i.status = 'entwurf'
        AND NOT EXISTS (SELECT 1 FROM invoice_documents d WHERE d.invoice_id = i.id)`,
    [companyId],
  );
  const ids = entwuerfe.map((e) => e.id);
  if (ids.length) {
    await conn.query('DELETE FROM dunning_notices WHERE invoice_id IN (?)', [ids]);
    await conn.query('DELETE FROM invoice_payments WHERE invoice_id IN (?)', [ids]);
    await conn.query('DELETE FROM invoices WHERE id IN (?)', [ids]);
  }
  for (const sql of [
    'DELETE FROM customers WHERE company_id = ?',
    'DELETE FROM offers WHERE company_id = ?',
    'DELETE FROM recurring_invoices WHERE company_id = ?',
    'DELETE FROM message_templates WHERE company_id = ?',
    'DELETE FROM company_invites WHERE company_id = ?',
    'DELETE FROM company_members WHERE company_id = ?',
  ]) await conn.query(sql, [companyId]);
  // Keine Zahlungserinnerungen und Serien mehr: Plus- und Pro-Einstellungen leeren
  await conn.query('UPDATE companies SET plus_settings = NULL, pro_settings = NULL WHERE id = ?', [companyId]);
  await conn.query(
    'INSERT INTO audit_log (company_id, user_id, action, entity, entity_id, created_at, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [companyId, userId, 'firma.stillgelegt', 'company', companyId, jetzt, JSON.stringify({ entwuerfeGeloescht: ids.length })],
  );
}
