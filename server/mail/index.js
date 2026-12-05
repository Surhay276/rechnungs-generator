// E-Mail-Versand für das Konto. SMTP über ein Hostinger-Postfach (nodemailer).
// Ohne SMTP_HOST: Transport 'log' (nichts wird gesendet, nur geloggt).
// send() wirft bei Fehlern; der Aufrufer fängt und entscheidet.
import nodemailer from 'nodemailer';
import { mailKonfig } from '../config.js';

export { bestaetigungsMail, resetMail, bereitsRegistriertMail } from './vorlagen.js';

// Zeitlimits in ms: eine hängende Verbindung darf keine Anfrage blockieren.
export const ZEITLIMITS = Object.freeze({
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 20_000,
  dnsTimeout: 5_000,
});

// Prüft die Nachricht vor dem Versand (keine Header-Injektion über Zeilenumbrüche).
// Optional (Phase F): cc, replyTo (je eine Adresse), fromName (Anzeigename, z. B. "Muster GmbH über Saldwell"),
// attachments: [{ filename, content: Buffer, contentType }] (höchstens 5, zusammen höchstens 15 MB).
const MAX_ANHAENGE = 5;
const MAX_ANHANG_BYTES = 15 * 1024 * 1024;
const adresseOk = (a) => typeof a === 'string' && a.includes('@') && !/[\r\n,;<>]/.test(a) && a.length <= 320;
function pruefeNachricht(n) {
  const { to, subject, text, html, cc, replyTo, fromName, attachments } = n || {};
  if (typeof to !== 'string' || !to.includes('@') || /[\r\n]/.test(to) || to.length > 320) {
    throw new TypeError('E-Mail: ungültiger Empfänger');
  }
  if (typeof subject !== 'string' || !subject || /[\r\n]/.test(subject)) {
    throw new TypeError('E-Mail: ungültiger Betreff');
  }
  if (typeof text !== 'string' || !text) throw new TypeError('E-Mail: Text fehlt');
  if (html !== undefined && typeof html !== 'string') throw new TypeError('E-Mail: HTML muss Text sein');
  const m = { to, subject, text, html };
  if (cc !== undefined && cc !== null && cc !== '') {
    if (!adresseOk(cc)) throw new TypeError('E-Mail: ungültige Kopie-Adresse');
    m.cc = cc;
  }
  if (replyTo !== undefined && replyTo !== null && replyTo !== '') {
    if (!adresseOk(replyTo)) throw new TypeError('E-Mail: ungültige Antwortadresse');
    m.replyTo = replyTo;
  }
  if (fromName !== undefined && fromName !== null && fromName !== '') {
    if (typeof fromName !== 'string' || /[\r\n<>"]/.test(fromName) || fromName.length > 120) {
      throw new TypeError('E-Mail: ungültiger Absendername');
    }
    m.fromName = fromName;
  }
  if (attachments !== undefined && attachments !== null) {
    if (!Array.isArray(attachments) || attachments.length > MAX_ANHAENGE) throw new TypeError('E-Mail: zu viele Anhänge');
    let summe = 0;
    m.attachments = attachments.map((a) => {
      if (!a || typeof a.filename !== 'string' || !a.filename || /[\r\n\/\\]/.test(a.filename) || a.filename.length > 200) {
        throw new TypeError('E-Mail: ungültiger Dateiname im Anhang');
      }
      if (!Buffer.isBuffer(a.content)) throw new TypeError('E-Mail: Anhang muss ein Buffer sein');
      if (typeof a.contentType !== 'string' || /[\r\n]/.test(a.contentType)) throw new TypeError('E-Mail: ungültiger Anhang-Typ');
      summe += a.content.length;
      return { filename: a.filename, content: a.content, contentType: a.contentType };
    });
    if (summe > MAX_ANHANG_BYTES) throw new TypeError('E-Mail: Anhänge zu groß');
  }
  return m;
}

/** Absender: Adresse aus MAIL_FROM, Anzeigename optional ersetzt. */
export function absender(from, fromName) {
  if (!fromName) return from;
  const treffer = /<([^>]+)>/.exec(from);
  const adresse = (treffer ? treffer[1] : from).trim();
  return { name: fromName, address: adresse };
}

/**
 * Erzeugt den Mailer aus Umgebungsvariablen.
 * @param env  process.env oder ein Objekt mit SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, MAIL_FROM, SMTP_SECURE, NODE_ENV
 * @param opts.logger  Logger mit info(obj, msg) (z. B. Fastify/pino); Standard: console
 * @param opts.transportOptions  nur für Tests: nodemailer-Transport (z. B. { jsonTransport: true }) statt SMTP
 * @returns {{ transport: 'smtp'|'log', from: string, send(n): Promise<object> }}
 */
export function createMailer(env = process.env, { logger, transportOptions } = {}) {
  const k = mailKonfig(env);
  const production = env.NODE_ENV === 'production';

  if (!k.host) return logMailer({ from: k.from, production, logger });

  if (!k.user || !k.password) {
    throw new Error('E-Mail: SMTP_HOST ist gesetzt, aber SMTP_USER oder SMTP_PASSWORD fehlt');
  }
  const transporter = nodemailer.createTransport(transportOptions || {
    host: k.host,
    port: k.port,
    secure: k.secure, // 465: direktes TLS
    requireTLS: !k.secure, // 587: STARTTLS ist Pflicht, nie unverschlüsselt
    auth: { user: k.user, pass: k.password },
    tls: { minVersion: 'TLSv1.2', servername: k.host },
    // Verbindung offen halten: Anmeldung beim SMTP-Server (TLS + AUTH) kostet sonst bei jeder Mail
    // gut eine Sekunde. Der Pool baut eine geschlossene Verbindung selbst wieder auf.
    pool: true,
    maxConnections: 2,
    maxMessages: 100,
    ...ZEITLIMITS,
  });
  // Beim Start schon verbinden, damit die erste Mail nach einem Kaltstart nicht warten muss.
  // Ein Fehler hier ist nur ein Hinweis im Log, der Versand versucht es später erneut.
  if (!transportOptions && typeof transporter.verify === 'function') {
    transporter.verify().catch((err) => {
      const text = `SMTP-Verbindung beim Start fehlgeschlagen: ${err?.code || err?.message || err}`;
      if (logger && typeof logger.warn === 'function') logger.warn({ code: err?.code }, text);
      else console.warn(text);
    });
  }

  return {
    transport: 'smtp',
    from: k.from,
    async send(n) {
      const { fromName, ...m } = pruefeNachricht(n);
      const info = await transporter.sendMail({ from: absender(k.from, fromName), ...m });
      return { messageId: info.messageId, info };
    },
    close() { transporter.close?.(); },
  };
}

// Ohne SMTP: in Produktion nur Empfänger und Betreff loggen (keine Links oder Token),
// sonst den Text auf die Konsole, damit man lokal den Link anklicken kann.
function logMailer({ from, production, logger }) {
  return {
    transport: 'log',
    from,
    async send(n) {
      const m = pruefeNachricht(n);
      if (production) {
        if (logger && typeof logger.warn === 'function') {
          logger.warn({ to: m.to, subject: m.subject }, 'E-Mail nicht gesendet (kein SMTP konfiguriert)');
        } else {
          console.warn(`E-Mail nicht gesendet (kein SMTP konfiguriert): an ${m.to}, Betreff "${m.subject}"`);
        }
      } else {
        const anhaenge = (m.attachments ?? []).map((a) => `${a.filename} (${a.content.length} Bytes)`).join(', ');
        console.log(
          `\n----- E-Mail (nur Log, kein SMTP) -----\nVon: ${from}\nAn: ${m.to}\nBetreff: ${m.subject}\n${anhaenge ? `Anhänge: ${anhaenge}\n` : ''}\n${m.text}----- Ende E-Mail -----\n`,
        );
      }
      return { messageId: null };
    },
    close() {},
  };
}

/** Mailer für Tests: sammelt alle Nachrichten in .outbox statt zu senden. */
export function createMemoryMailer() {
  const outbox = [];
  return {
    transport: 'memory',
    outbox,
    async send(n) {
      const m = pruefeNachricht(n);
      outbox.push({ ...m });
      return { messageId: `memory-${outbox.length}` };
    },
    close() {},
  };
}
