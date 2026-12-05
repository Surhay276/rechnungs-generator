// Rechnung per E-Mail versenden (TP17). Nur abgeschlossene Rechnungen, nach der Prüf-Ampel.
// Anhänge: ZUGFeRD-PDF und/oder XRechnung. Was verschickt wird, liegt als Original im GoBD-Archiv:
// Ist dort schon ein Original (z. B. vom Browser hochgeladen), geht genau dieses raus.
// Jeder Versuch landet in mail_sends (auch Fehler), der erste Erfolg setzt invoices.sent_at,
// das Archivprotokoll bekommt 'rechnung.versendet'.
// Missbrauchsschutz: nur bestätigte Konten (requireKonto), ein Empfänger plus höchstens eine Kopie,
// strenge Adressprüfung, Drossel je Firma, Längenlimits, keine Zeilenumbrüche im Betreff.
import { requireKonto } from '../auth/guard.js';
import { erstelleDrossel } from '../auth/drossel.js';
import { anfragefehler } from '../lib/fehler.js';
import { ulid } from '../lib/ids.js';
import { inTransaktion, jsonLesen, iso } from '../daten/repo.js';
import { einsetzen, PFADE_EINSTELLUNGEN, PFADE_RECHNUNG } from '../daten/assets.js';
import { CLIENT_ID_MUSTER } from '../daten/spalten.js';
import { berlinerMonat } from '../daten/grenze.js';
import { pruefeFunktion, tarifeAktiv, FREE_VERSAND_MONAT, upgradeUrlFuer } from '../plus/tarif.js';
import { dateiAblegen, dateiLesen, dateinameBereinigen } from '../archiv/dateien.js';
import { sha256Hex } from '../archiv/kanonisch.js';
import { anhaengen } from '../archiv/kette.js';
import { settingsFor } from '../../shared/lock.js';
import { istStorniert } from '../zahlung/storno.js';
import { rechnungsDateien } from './dokumente.js';
import { rechnungsMail, vorlage, absenderName, spracheAus, spracheFuerKunde } from './vorlagen.js';

export { rechnungsDateien } from './dokumente.js';
export { rechnungsMail, vorlage, vorschlagBetreff } from './vorlagen.js';

/** Höchstens 30 Versandversuche je Firma und Stunde. */
export const VERSAND_DROSSEL = Object.freeze({ limit: 30, fensterMs: 60 * 60 * 1000 });
export const MAX_BETREFF = 200;
export const MAX_NACHRICHT = 2000;
export const ANHAENGE = Object.freeze(['beide', 'pdf', 'xml']);

// Streng: nur ASCII, Punkt-Atome im lokalen Teil, Domain mit Labels und Endung aus Buchstaben.
const ADRESSE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/;

/** Ist das genau eine gültige E-Mail-Adresse? */
export function adresseGueltig(a) {
  if (typeof a !== 'string' || a.length > 254) return false;
  const at = a.lastIndexOf('@');
  if (at < 1 || at > 64) return false;
  return ADRESSE.test(a);
}

const ungueltig = (code, meldung) => anfragefehler(400, code, meldung);
const nichtGefunden = () => anfragefehler(404, 'not_found', 'Nicht gefunden.');

/** Betreff prüfen: Text, höchstens 200 Zeichen, keine Steuerzeichen oder Zeilenumbrüche. */
function betreffPruefen(betreff) {
  if (betreff === undefined || betreff === null || betreff === '') return null;
  if (typeof betreff !== 'string') throw ungueltig('invalid_subject', 'Der Betreff muss ein Text sein.');
  const b = betreff.trim();
  if (/[\u0000-\u001f\u007f\u2028\u2029]/.test(b)) throw ungueltig('invalid_subject', 'Der Betreff darf keine Zeilenumbrüche enthalten.');
  if (b.length > MAX_BETREFF) throw ungueltig('invalid_subject', `Der Betreff ist zu lang (höchstens ${MAX_BETREFF} Zeichen).`);
  return b || null;
}

/** Nachricht prüfen: Text bis 2000 Zeichen, Zeilenumbrüche ja, andere Steuerzeichen nein. */
function nachrichtPruefen(nachricht) {
  if (nachricht === undefined || nachricht === null) return '';
  if (typeof nachricht !== 'string') throw ungueltig('invalid_message', 'Die Nachricht muss ein Text sein.');
  const n = nachricht.replace(/\r\n?/g, '\n').trim();
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(n)) throw ungueltig('invalid_message', 'Die Nachricht enthält ungültige Zeichen.');
  if (n.length > MAX_NACHRICHT) throw ungueltig('invalid_message', `Die Nachricht ist zu lang (höchstens ${MAX_NACHRICHT} Zeichen).`);
  return n;
}

/** Kurze Fehlermeldung für mail_sends, ohne Interna des Mailservers. */
function fehlerText(err) {
  if (err instanceof TypeError) return 'Die Nachricht wurde vor dem Versand abgelehnt.';
  if (err?.code === 'ETIMEDOUT' || err?.code === 'ECONNECTION' || err?.code === 'ESOCKET') return 'Der Mailserver war nicht erreichbar.';
  if (Number.isInteger(err?.responseCode) && err.responseCode >= 500) return 'Der Mailserver hat die Nachricht abgelehnt.';
  return 'Die E-Mail konnte nicht gesendet werden.';
}

async function firmaLesen(conn, companyId) {
  const [[z]] = await conn.query('SELECT id, name, plan, settings FROM companies WHERE id = ?', [companyId]);
  return z ?? null;
}

async function rechnungLesen(conn, companyId, clientId) {
  const [[z]] = await conn.query(
    `SELECT id, client_id, number, final_number, status, kind, data, sent_at FROM invoices
      WHERE company_id = ? AND client_id = ? AND deleted_at IS NULL`,
    [companyId, clientId],
  );
  return z ?? null;
}

/** Gesendete Rechnungs-Mails der Firma im Berliner Monat von jetzt. */
export async function versandImMonat(conn, companyId, jetzt = new Date()) {
  const { von, bis } = berlinerMonat(jetzt);
  const [[z]] = await conn.query(
    `SELECT COUNT(*) AS n FROM mail_sends
      WHERE company_id = ? AND kind = 'rechnung' AND status = 'gesendet' AND created_at >= ? AND created_at < ?`,
    [companyId, von, bis],
  );
  return Number(z.n);
}

/**
 * Legt PDF und XML als Originale ab (idempotent). Liegt schon ein anderes Original im Archiv,
 * gilt das archivierte (GoBD: das Archiv ist das Original) und wird verschickt.
 * @returns {Promise<{ pdf: Buffer|null, xml: Buffer|null }>}
 */
async function originaleSichern(pool, { companyId, userId, clientId, dateien, jetzt }) {
  return inTransaktion(pool, async (conn) => {
    const ergebnis = { pdf: null, xml: null };
    for (const art of ['pdf', 'xml']) {
      const bytes = dateien[art];
      const name = art === 'pdf' ? dateien.pdfName : dateien.xmlName;
      if (!bytes) {
        ergebnis[art] = (await dateiLesen(conn, { companyId, clientId, art }))?.bytes ?? null;
        continue;
      }
      try {
        await dateiAblegen(conn, { companyId, userId, clientId, art, bytes, sha256: sha256Hex(bytes), dateiname: name, jetzt });
        ergebnis[art] = bytes;
      } catch (err) {
        if (err?.code !== 'already_archived') throw err;
        const archiviert = await dateiLesen(conn, { companyId, clientId, art });
        if (!archiviert) throw err;
        ergebnis[art] = archiviert.bytes;
      }
    }
    return ergebnis;
  });
}

/**
 * Versendet eine abgeschlossene Rechnung per E-Mail.
 * @param pool    mysql2-Pool
 * @param mailer  aus server/mail/index.js (send mit cc, replyTo, fromName, attachments)
 * @param opts.companyId, opts.userId, opts.clientId
 * @param opts.an        genau ein Empfänger
 * @param opts.cc        optional eine Kopie
 * @param opts.betreff   optional (sonst Vorschlag)
 * @param opts.nachricht optional, eigener Absatz in der Mail
 * @param opts.sprache   'de' | 'en' | 'tr' (Standard nach Land des Kunden)
 * @param opts.anhang    'beide' | 'pdf' | 'xml'
 * @param opts.automatisch  true bei Versand durch einen Job (mail_sends.automatic)
 * @param opts.ampel     optional: (data, settings, { sprache }) → { stufe, ... }; 'rot' sperrt den Versand
 * @param opts.jetzt     Zeitpunkt (Tests)
 * @param opts.log       optional Logger (warn) für Mailserver-Fehler
 * @returns {Promise<{ id: string, status: 'gesendet', ampel: string|null }>}
 */
export async function versendeRechnung(pool, mailer, {
  companyId, userId = null, clientId, an, cc = null, betreff, nachricht, sprache, anhang = 'beide',
  automatisch = false, ampel = null, jetzt = new Date(), env = process.env, log = null,
} = {}) {
  if (!pool || !mailer) throw new Error('versendeRechnung braucht pool und mailer');
  if (typeof clientId !== 'string' || !CLIENT_ID_MUSTER.test(clientId)) throw ungueltig('invalid_id', 'Die ID ist ungültig.');
  const empfaenger = typeof an === 'string' ? an.trim() : '';
  if (!adresseGueltig(empfaenger)) {
    throw ungueltig('invalid_recipient', 'Bitte gib genau eine gültige E-Mail-Adresse als Empfänger an, z. B. name@firma.de.');
  }
  const kopie = typeof cc === 'string' && cc.trim() ? cc.trim() : null;
  if (cc !== null && cc !== undefined && cc !== '' && !adresseGueltig(kopie ?? '')) {
    throw ungueltig('invalid_cc', 'Die Adresse für die Kopie ist ungültig.');
  }
  if (!ANHAENGE.includes(anhang)) throw ungueltig('invalid_attachment', 'Wähle als Anhang pdf, xml oder beide.');
  const eigenerBetreff = betreffPruefen(betreff);
  const eigeneNachricht = nachrichtPruefen(nachricht);

  const firma = await firmaLesen(pool, companyId);
  if (!firma) throw nichtGefunden();
  const zeile = await rechnungLesen(pool, companyId, clientId);
  if (!zeile) throw nichtGefunden();
  if (zeile.status !== 'erstellt') {
    throw anfragefehler(409, 'not_finalized', 'Die Rechnung ist noch ein Entwurf. Schließe sie zuerst ab, dann kannst du sie senden.');
  }
  if (await istStorniert(pool, companyId, zeile)) {
    throw anfragefehler(409, 'invoice_cancelled',
      'Diese Rechnung ist storniert und kann nicht mehr gesendet werden. Sende deinem Kunden stattdessen die Stornorechnung.');
  }

  // Tarif: Funktion frei? Free: höchstens FREE_VERSAND_MONAT Rechnungs-Mails im Monat
  pruefeFunktion(firma.plan, 'versand', env);
  if (tarifeAktiv(env) && (firma.plan ?? 'free') === 'free') {
    const gesendet = await versandImMonat(pool, companyId, jetzt);
    if (gesendet >= FREE_VERSAND_MONAT) {
      throw anfragefehler(402, 'plan_limit',
        `Mit Saldwell Free kannst du ${FREE_VERSAND_MONAT} Rechnungen im Monat per E-Mail senden. Mit Saldwell Plus geht mehr.`,
        { plan: 'free', grenze: FREE_VERSAND_MONAT, gesendet, upgradeUrl: upgradeUrlFuer('plus') });
    }
  }

  const settings = await einsetzen(pool, companyId, jsonLesen(firma.settings) ?? {}, PFADE_EINSTELLUNGEN);
  const data = await einsetzen(pool, companyId, jsonLesen(zeile.data) ?? {}, PFADE_RECHNUNG);
  const sp = spracheAus(sprache) ?? spracheFuerKunde(data);

  // Prüf-Ampel: rot sperrt den Versand
  let stufe = null;
  if (typeof ampel === 'function') {
    const ergebnis = await ampel(data, settings, { sprache: sp });
    stufe = ['gruen', 'gelb', 'rot'].includes(ergebnis?.stufe) ? ergebnis.stufe : null;
    if (stufe === 'rot') {
      throw anfragefehler(422, 'ampel_rot', 'Die Rechnung hat noch Fehler. Die Prüf-Ampel zeigt dir, was fehlt.', { ampel: ergebnis });
    }
  }

  // Dateien erzeugen und als Originale ablegen (oder vorhandene Originale nehmen)
  const dateien = await rechnungsDateien(data, settings);
  const originale = await originaleSichern(pool, { companyId, userId, clientId, dateien, jetzt });
  if (anhang !== 'xml' && !originale.pdf) throw new Error('PDF fehlt nach dem Erzeugen');
  if (anhang !== 'pdf' && !originale.xml) {
    throw anfragefehler(422, 'einvoice_invalid',
      'Für die E-Rechnung (XRechnung) fehlen noch Angaben. Sende nur das PDF oder prüfe die Rechnung in der Ampel.',
      dateien.fehler ? { grund: dateien.fehler } : undefined);
  }
  const ersatz = String(zeile.final_number ?? zeile.number ?? clientId);
  const attachments = [];
  if (anhang !== 'xml') {
    attachments.push({ filename: dateinameBereinigen(dateien.pdfName, `${ersatz}.pdf`).replace(/[\\/]/g, '_'), content: originale.pdf, contentType: 'application/pdf' });
  }
  if (anhang !== 'pdf') {
    attachments.push({ filename: dateinameBereinigen(dateien.xmlName, `${ersatz}.xml`).replace(/[\\/]/g, '_'), content: originale.xml, contentType: 'application/xml' });
  }

  // Absender und Antwortadresse: Firma aus den aktuellen Einstellungen, sonst aus dem Schnappschuss
  const eingefroren = settingsFor(data, settings);
  const firmenname = String(eingefroren.company?.name || settings.company?.name || firma.name || '').trim();
  const antwort = [settings.company?.email, eingefroren.company?.email]
    .map((a) => (typeof a === 'string' ? a.trim() : ''))
    .find((a) => adresseGueltig(a)) ?? null;
  const mail = rechnungsMail({ data, settings, sprache: sp, betreff: eigenerBetreff, nachricht: eigeneNachricht, anhang });
  const subject = mail.subject.slice(0, 250);

  const id = ulid(jetzt.getTime());
  const protokollZeile = async (conn, status, fehler, messageId) => conn.query(
    `INSERT INTO mail_sends (id, company_id, kind, invoice_id, recipient, cc, subject, ampel, status, error, message_id, automatic, created_by, created_at)
     VALUES (?, ?, 'rechnung', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, companyId, zeile.id, empfaenger, kopie, subject, stufe, status, fehler, messageId, automatisch ? 1 : 0, userId, jetzt],
  );

  let info;
  try {
    info = await mailer.send({
      to: empfaenger, cc: kopie ?? undefined, replyTo: antwort ?? undefined, fromName: absenderName(firmenname, sp),
      subject, text: mail.text, html: mail.html, attachments,
    });
  } catch (err) {
    log?.warn?.({ err }, 'Rechnung per E-Mail: Mailserver-Fehler');
    try { await protokollZeile(pool, 'fehler', fehlerText(err), null); } catch { /* Fehler beim Protokollieren verdeckt nicht den Mailfehler */ }
    throw anfragefehler(502, 'mail_failed', 'Die E-Mail konnte gerade nicht gesendet werden. Versuche es bitte in ein paar Minuten noch einmal.', { id });
  }

  const messageId = typeof info?.messageId === 'string' ? info.messageId.slice(0, 250) : null;
  await inTransaktion(pool, async (conn) => {
    await protokollZeile(conn, 'gesendet', null, messageId);
    await conn.query('UPDATE invoices SET sent_at = ? WHERE id = ? AND company_id = ? AND sent_at IS NULL', [jetzt, zeile.id, companyId]);
    await anhaengen(conn, {
      companyId, userId, action: 'rechnung.versendet', invoiceId: zeile.id, details: { mailSendId: id, an: empfaenger, anhang, sprache: sp }, jetzt,
    });
  });
  return { id, status: 'gesendet', ampel: stufe };
}

/** Versandverlauf einer Rechnung (Rechnungen und Erinnerungen), neueste zuerst. */
export async function versandVerlauf(conn, companyId, clientId) {
  const zeile = await rechnungLesen(conn, companyId, clientId);
  if (!zeile) throw nichtGefunden();
  const [zeilen] = await conn.query(
    `SELECT id, kind, recipient, cc, subject, ampel, status, error, automatic, created_at FROM mail_sends
      WHERE company_id = ? AND invoice_id = ? ORDER BY created_at DESC, id DESC LIMIT 200`,
    [companyId, zeile.id],
  );
  return {
    sentAt: iso(zeile.sent_at),
    versand: zeilen.map((z) => ({
      id: z.id, art: z.kind, an: z.recipient, cc: z.cc, betreff: z.subject, ampel: z.ampel, status: z.status,
      fehler: z.error, automatisch: Boolean(z.automatic), zeit: iso(z.created_at),
    })),
  };
}

/**
 * Fastify-Plugin. Alle Routen nur angemeldet mit bestätigter E-Mail, auf die eigene Firma beschränkt.
 * @param opts.pool, opts.mailer
 * @param opts.ampel  optional: Prüf-Ampel (server/ampel), (data, settings, { sprache }) → Ergebnis
 * @param opts.drossel optional: { limit, fensterMs } (Standard VERSAND_DROSSEL)
 */
export async function versandPlugin(app, { pool, mailer, ampel = null, drossel: drosselOpts = VERSAND_DROSSEL } = {}) {
  if (!pool) throw new Error('versandPlugin braucht opts.pool');
  if (!mailer) throw new Error('versandPlugin braucht opts.mailer');
  const drossel = erstelleDrossel(drosselOpts);
  const firmaId = (request) => request.konto.company.id;

  function clientIdAus(request) {
    const id = request.params.clientId;
    if (typeof id !== 'string' || !CLIENT_ID_MUSTER.test(id)) throw ungueltig('invalid_id', 'Die ID ist ungültig.');
    return id;
  }

  async function sendeSchutz(request, reply) {
    await requireKonto(request);
    const schluessel = firmaId(request);
    if (!drossel.versuch(schluessel)) {
      reply.header('Retry-After', String(Math.max(1, drossel.wartezeit(schluessel))));
      throw anfragefehler(429, 'rate_limited', 'Du hast gerade sehr viele E-Mails gesendet. Warte bitte etwas und versuche es dann noch einmal.');
    }
  }

  app.post('/api/versand/rechnung/:clientId', { preHandler: sendeSchutz, bodyLimit: 16 * 1024 }, async (request, reply) => {
    const clientId = clientIdAus(request);
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw ungueltig('invalid_data', 'Die Anfrage muss ein JSON-Objekt sein.');
    if (body.kopieAnMich !== undefined && typeof body.kopieAnMich !== 'boolean') throw ungueltig('invalid_data', 'kopieAnMich muss true oder false sein.');
    if (body.sprache !== undefined && body.sprache !== null && !spracheAus(body.sprache)) throw ungueltig('invalid_language', 'Erlaubt sind die Sprachen de, en und tr.');
    let cc = null;
    if (body.kopieAnMich) {
      cc = request.konto.user?.email ?? null;
      if (!adresseGueltig(cc ?? '')) throw ungueltig('invalid_cc', 'An deine Adresse lässt sich keine Kopie senden.');
    }
    try {
      return await versendeRechnung(pool, mailer, {
        companyId: firmaId(request), userId: request.konto.user?.id ?? null, clientId,
        an: body.an, cc, betreff: body.betreff, nachricht: body.nachricht, sprache: body.sprache ?? undefined,
        anhang: body.anhang ?? 'beide', automatisch: false, ampel, log: request.log,
      });
    } catch (err) {
      // Der allgemeine Fehler-Handler zeigt bei 5xx nur "Interner Serverfehler"; hier soll der Nutzer
      // den freundlichen Text und den Code sehen (ohne Interna des Mailservers)
      if (err?.code !== 'mail_failed') throw err;
      request.log.warn({ id: err.extra?.id }, 'Rechnung per E-Mail: Versand fehlgeschlagen');
      return reply.code(502).type('application/json; charset=utf-8')
        .send({ error: err.message, status: 502, code: 'mail_failed', id: err.extra?.id });
    }
  });

  app.get('/api/versand/rechnung/:clientId', { preHandler: requireKonto }, async (request) =>
    versandVerlauf(pool, firmaId(request), clientIdAus(request)));

  app.get('/api/versand/vorlage/:clientId', { preHandler: requireKonto }, async (request) => {
    const clientId = clientIdAus(request);
    const companyId = firmaId(request);
    const sprache = request.query?.sprache;
    if (sprache !== undefined && sprache !== '' && !spracheAus(sprache)) throw ungueltig('invalid_language', 'Erlaubt sind die Sprachen de, en und tr.');
    const firma = await firmaLesen(pool, companyId);
    const zeile = await rechnungLesen(pool, companyId, clientId);
    if (!firma || !zeile) throw nichtGefunden();
    const settings = jsonLesen(firma.settings) ?? {};
    const data = jsonLesen(zeile.data) ?? {};
    const v = vorlage(data, settings, { sprache: sprache || undefined });
    return {
      ...v,
      an: adresseGueltig(v.an) ? v.an : '',
      kopieAn: request.konto.user?.email ?? null,
      abgeschlossen: zeile.status === 'erstellt',
      gesendetAm: iso(zeile.sent_at),
    };
  });
}
