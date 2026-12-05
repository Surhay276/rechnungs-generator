// Kündigungsbutton (§ 312k BGB) und Widerrufsbutton (§ 356a BGB), ohne Anmeldung (Phase H, Teil B).
// Vertrag: server/abo/README.md. Seiten: konto/kuendigen.html, konto/widerrufen.html (Teil C).
//
// - Jede Erklärung wird in contract_notices gespeichert (Nachweis, bleibt auch nach Löschen des Kontos).
// - Antwort immer gleich und sofort: { ok: true, eingegangenAm }. Ob es ein Konto gibt, verrät sie nicht,
//   auch nicht über die Laufzeit: Zuordnung, Stripe und Mails laufen danach im Hintergrund.
// - Eingangsbestätigung mit Inhalt, Datum und Uhrzeit an die angegebene Adresse (dauerhafter Datenträger),
//   Kopie an kontakt@saldwell.com.
// - Passt die Adresse zu einem Konto mit laufendem Abo:
//     ordentliche Kündigung  → bei Stripe cancel_at_period_end (Ende zum Laufzeitende); verlängertes
//                              Jahresabo eines Verbrauchers: Ende in einem Monat mit anteiliger
//                              Erstattung (§ 309 Nr. 9 BGB, server/abo/kuendigung.js)
//     außerordentliche       → keine Automatik, Prüfung von Hand
//     Widerruf               → Abo sofort beenden, wenn Verbraucher und innerhalb der Widerrufsfrist
//                              (14 Tage ab Abo-Beginn, plus ein Tag Puffer); sonst Prüfung von Hand.
//                              Die Erstattung bleibt manuell (die Kopie an kontakt@ sagt das).
// - Die Sitzung spielt hier keine Rolle: request.konto wird für diese Routen geleert. So sperrt auch die
//   Rollen-Sperre (Steuerberater nur lesend) den Knopf nicht, und der Vorgang hängt nie an der Sitzung.
import { createHash } from 'node:crypto';
import { anfragefehler } from '../lib/fehler.js';
import { ulid } from '../lib/ids.js';
import { erstelleDrossel } from '../auth/drossel.js';
import { normalisiereEmail } from '../auth/index.js';
import { stripeAnfrage, periodenEnde } from './stripe.js';
import { LAUFEND } from './webhook.js';
import { verbraucherKuendigen } from './kuendigung.js';
import { KONTAKT_ADRESSE } from './konfig.js';
import { vertragEingangMail, vertragKopieMail } from './vorlagen.js';

const MINUTE = 60 * 1000;
const TAG = 24 * 60 * MINUTE;
export const WIDERRUF_FRIST_TAGE = 14;
export const DROSSEL_STANDARD = Object.freeze({
  vertragIp: { limit: 10, fensterMs: 15 * MINUTE },
  vertragMail: { limit: 5, fensterMs: 60 * MINUTE },
});

const S_TEXT = (max) => ({ type: 'string', maxLength: max });
const schema = (properties, required) => ({
  body: {
    type: 'object', additionalProperties: false, propertyNames: { enum: Object.keys(properties) }, properties, required,
  },
});
const SCHEMAS = {
  kuendigung: schema({
    art: { type: 'string', enum: ['ordentlich', 'ausserordentlich'] },
    name: S_TEXT(200), email: S_TEXT(320), vertrag: S_TEXT(200), zeitpunkt: S_TEXT(40), grund: S_TEXT(2000), sprache: S_TEXT(10),
  }, ['art', 'name', 'email', 'zeitpunkt']),
  widerruf: schema({ name: S_TEXT(200), email: S_TEXT(320), vertrag: S_TEXT(200), sprache: S_TEXT(10) }, ['name', 'email']),
};

/** 'naechstmoeglich' oder ein gültiges Datum JJJJ-MM-TT, sonst null. */
export function zeitpunktPruefen(wert) {
  const w = String(wert ?? '').trim();
  if (w === 'naechstmoeglich') return w;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(w)) return null;
  const d = new Date(`${w}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === w ? w : null;
}

const einzeilig = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/gu, ' ').replace(/\s+/gu, ' ').trim();
const mehrzeilig = (v) => String(v ?? '').replace(/\r\n?/gu, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/gu, ' ').trim();

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: object, mailer?: object|null, konfig: object, fetch?: Function, plan: () => Promise<object>,
 *           jetzt?: () => Date, drossel?: object, kontaktAdresse?: string, warteschlange?: Set<Promise<unknown>> }} opts
 */
export async function vertragPlugin(app, opts = {}) {
  const { pool, mailer = null, konfig } = opts;
  const jetzt = opts.jetzt ?? (() => new Date());
  const kontakt = opts.kontaktAdresse ?? KONTAKT_ADRESSE;
  const konf = { ...DROSSEL_STANDARD, ...(opts.drossel || {}) };
  const drosselIp = erstelleDrossel(konf.vertragIp);
  const drosselMail = erstelleDrossel(konf.vertragMail);
  const ausstehend = opts.warteschlange ?? new Set();
  const stripe = (methode, pfad, params, extra = {}) => stripeAnfrage(konfig, methode, pfad, params, { fetch: opts.fetch, ...extra });

  if (!app.hasRequestDecorator('konto')) app.decorateRequest('konto', null);
  // Keine Sitzung für diese Routen (siehe oben). Läuft nach dem Sitzungs-Hook des Konto-Plugins.
  app.addHook('onRequest', async (request) => {
    if (String(request.url).startsWith('/api/vertrag/')) request.konto = null;
  });
  app.addHook('onClose', async () => { await Promise.allSettled([...ausstehend]); });

  function imHintergrund(log, fn) {
    const p = Promise.resolve().then(fn)
      .catch((err) => log.error({ err }, 'vertrag: Verarbeitung fehlgeschlagen'))
      .finally(() => ausstehend.delete(p));
    ausstehend.add(p);
  }

  function eingabe(request, kind) {
    if (request.validationError) throw anfragefehler(400, 'invalid_request', 'Die Anfrage ist ungültig.');
    const b = request.body;
    const name = einzeilig(b.name);
    if (!name) throw anfragefehler(400, 'name_required', 'Bitte gib deinen Namen an.');
    const email = normalisiereEmail(b.email);
    if (!email) throw anfragefehler(400, 'invalid_email', 'Bitte gib eine gültige E-Mail-Adresse ein.');
    const kurz = String(b.sprache ?? '').trim().slice(0, 2).toLowerCase();
    const sprache = ['de', 'en', 'tr'].includes(kurz) ? kurz : null;
    const daten = { name, email, vertrag: einzeilig(b.vertrag) || null, sprache };
    if (kind === 'kuendigung') {
      const zeitpunkt = zeitpunktPruefen(b.zeitpunkt);
      if (!zeitpunkt) throw anfragefehler(400, 'invalid_date', 'Bitte wähl „nächstmöglich“ oder ein gültiges Datum.');
      Object.assign(daten, { art: b.art, zeitpunkt, grund: mehrzeilig(b.grund).slice(0, 2000) || null });
    }
    return daten;
  }

  function drossle(request, email) {
    if (!drosselIp.versuch(`ip:${request.ip}`) || !drosselMail.versuch(`mail:${email}`)) {
      throw anfragefehler(429, 'rate_limited', 'Zu viele Versuche. Bitte warte etwas und versuche es erneut.');
    }
  }

  /** Ordnet zu, führt bei Stripe aus, schickt die Mails und schreibt das Ergebnis. */
  async function verarbeiten(log, { id, kind, daten, eingegangenAm }) {
    let outcome = 'kein_konto';
    let ergebnis = { art: 'ohne', endetAm: null };
    let hinweis = null;
    const [u] = await pool.query('SELECT id, locale FROM users WHERE email = ? AND deleted_at IS NULL', [daten.email]);
    const user = u[0] ?? null;
    if (user) {
      const [s] = await pool.query('SELECT stripe_subscription_id, status, business, intervall FROM subscriptions WHERE user_id = ?', [user.id]);
      const abo = s[0] ?? null;
      const laufend = Boolean(abo?.stripe_subscription_id) && LAUFEND.includes(abo.status);
      outcome = 'kein_abo';
      ergebnis = { art: 'pruefung', endetAm: null };
      if (laufend && !konfig?.secretKey) {
        outcome = 'pruefung';
      } else if (laufend) {
        const pfad = `/v1/subscriptions/${encodeURIComponent(abo.stripe_subscription_id)}`;
        try {
          const bestellung = { business: abo.business, intervall: abo.intervall };
          const kurz = kind === 'kuendigung' && daten.art === 'ordentlich' && bestellung.intervall === 'jahr' && Number(abo.business) !== 1
            ? await verbraucherKuendigen(stripe, await stripe('GET', pfad), eingegangenAm, bestellung, { log })
            : null;
          if (kurz) {
            await pool.query('UPDATE subscriptions SET cancel_at_period_end = 1, current_period_end = ? WHERE user_id = ?', [kurz.endetAm, user.id]);
            outcome = 'gekuendigt_monatsfrist';
            ergebnis = { art: 'gekuendigt', endetAm: kurz.endetAm, erstattetCent: kurz.erstattungFehler ? null : kurz.erstattetCent };
            hinweis = kurz.erstattungFehler
              ? 'Anteilige Erstattung bei Stripe fehlgeschlagen. Bitte von Hand im Stripe-Dashboard erstatten.'
              : `Anteilig erstattet: ${kurz.erstattetCent} Cent${kurz.refundId ? ` (${kurz.refundId})` : ''}.`;
          } else if (kind === 'kuendigung' && daten.art === 'ordentlich') {
            const sub = await stripe('POST', pfad, { cancel_at_period_end: true });
            const ende = periodenEnde(sub);
            await pool.query('UPDATE subscriptions SET cancel_at_period_end = 1 WHERE user_id = ?', [user.id]);
            outcome = 'gekuendigt_zum_ende';
            ergebnis = { art: 'gekuendigt', endetAm: ende ? new Date(ende * 1000) : null };
          } else if (kind === 'widerruf') {
            const sub = await stripe('GET', pfad);
            const beginn = Number.isInteger(sub?.start_date) ? sub.start_date * 1000 : null;
            const inFrist = beginn !== null && eingegangenAm.getTime() - beginn <= (WIDERRUF_FRIST_TAGE + 1) * TAG;
            if (inFrist && Number(abo.business) !== 1) {
              await stripe('DELETE', pfad);
              await pool.query(
                "UPDATE subscriptions SET status = 'canceled', canceled_at = ?, cancel_at_period_end = 0 WHERE user_id = ?",
                [eingegangenAm, user.id]);
              const p = await opts.plan();
              await p.planAktualisieren(pool, user.id, jetzt());
              outcome = 'beendet';
              ergebnis = { art: 'beendet', endetAm: eingegangenAm };
            } else {
              outcome = 'pruefung';
            }
          } else {
            outcome = 'pruefung';
          }
        } catch (err) {
          log.error({ err, notice: id }, 'vertrag: Stripe-Aufruf fehlgeschlagen');
          outcome = 'fehler';
          ergebnis = { art: 'pruefung', endetAm: null };
        }
      }
    }
    await pool.query('UPDATE contract_notices SET user_id = ?, outcome = ? WHERE id = ?', [user?.id ?? null, outcome, id]);

    if (!mailer) {
      log.error({ notice: id }, 'vertrag: Kein Mailer konfiguriert, Eingangsbestätigung nicht gesendet');
      return;
    }
    const locale = daten.sprache ?? user?.locale ?? 'de';
    await mailer.send({ to: daten.email, replyTo: kontakt, ...vertragEingangMail({ locale, kind, daten, eingegangenAm, ergebnis }) });
    await pool.query('UPDATE contract_notices SET confirmed_at = ? WHERE id = ?', [jetzt(), id]);
    await mailer.send({
      to: kontakt, replyTo: daten.email,
      ...vertragKopieMail({ kind, daten, eingegangenAm, outcome, userId: user?.id ?? null, noticeId: id, hinweis }),
    });
  }

  async function annehmen(request, kind) {
    const daten = eingabe(request, kind);
    drossle(request, daten.email);
    const id = ulid();
    const eingegangenAm = jetzt();
    const ipHash = createHash('sha256').update(String(request.ip ?? '')).digest('hex');
    await pool.query(
      `INSERT INTO contract_notices (id, kind, name, email, contract_ref, art, reason, wanted_at, outcome, ip_hash, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'eingegangen', ?, ?)`,
      [id, kind, daten.name, daten.email, daten.vertrag, daten.art ?? null, daten.grund ?? null, daten.zeitpunkt ?? null, ipHash, eingegangenAm]);
    imHintergrund(request.log, () => verarbeiten(request.log, { id, kind, daten, eingegangenAm }));
    return { ok: true, eingegangenAm: eingegangenAm.toISOString() };
  }

  const routenOpts = (s) => ({ schema: s, attachValidation: true, bodyLimit: 16 * 1024 });
  app.post('/api/vertrag/kuendigung', routenOpts(SCHEMAS.kuendigung), async (request) => annehmen(request, 'kuendigung'));
  app.post('/api/vertrag/widerruf', routenOpts(SCHEMAS.widerruf), async (request) => annehmen(request, 'widerruf'));
}
