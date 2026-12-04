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
function pruefeNachricht(n) {
  const { to, subject, text, html } = n || {};
  if (typeof to !== 'string' || !to.includes('@') || /[\r\n]/.test(to) || to.length > 320) {
    throw new TypeError('E-Mail: ungültiger Empfänger');
  }
  if (typeof subject !== 'string' || !subject || /[\r\n]/.test(subject)) {
    throw new TypeError('E-Mail: ungültiger Betreff');
  }
  if (typeof text !== 'string' || !text) throw new TypeError('E-Mail: Text fehlt');
  if (html !== undefined && typeof html !== 'string') throw new TypeError('E-Mail: HTML muss Text sein');
  return { to, subject, text, html };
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
    ...ZEITLIMITS,
  });

  return {
    transport: 'smtp',
    from: k.from,
    async send(n) {
      const m = pruefeNachricht(n);
      const info = await transporter.sendMail({ from: k.from, ...m });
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
        console.log(
          `\n----- E-Mail (nur Log, kein SMTP) -----\nVon: ${from}\nAn: ${m.to}\nBetreff: ${m.subject}\n\n${m.text}----- Ende E-Mail -----\n`,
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
