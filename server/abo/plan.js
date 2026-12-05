// Planlogik (Phase H, TP22): Welcher Tarif gilt für eine Person und ihre Firmen?
// Vertrag: server/abo/README.md, Teil A.
//
// Das Abo gehört der Person (Inhaber, companies.owner_user_id). companies.plan ist nur der
// Zwischenspeicher des wirksamen Tarifs, den alle Module lesen. Gesetzt wird er ausschließlich
// über planAktualisieren, aus (in dieser Reihenfolge):
//   1. users.plan_manual (fester Tarif ohne Stripe),
//   2. Abo mit Status active, trialing oder past_due (subscriptions.plan),
//   3. Testphase: users.trial_ends_at > jetzt → plus,
//   4. sonst free.
// Alle Funktionen bekommen eine mysql2-Verbindung oder den Pool (db).
import { TESTPHASE_TAGE, TESTPHASE_PLAN } from './preise.js';
import { tarifeAktiv } from '../plus/tarif.js';

const TAG_MS = 864e5;
const PLAENE = Object.freeze(['free', 'plus', 'pro']);
/** Stripe-Status, bei denen das Abo gilt (past_due: Stripe versucht noch zu kassieren). */
export const AKTIVE_STATUS = Object.freeze(['active', 'trialing', 'past_due']);

const alsDatum = (wert) => {
  if (wert === null || wert === undefined || wert === '') return null;
  const d = wert instanceof Date ? wert : new Date(wert);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** true, wenn das Abo (Zeile aus subscriptions oder gleich aufgebautes Objekt) jetzt den Tarif bestimmt. */
export function aboGilt(abo, jetzt = new Date()) {
  if (!abo || !AKTIVE_STATUS.includes(abo.status)) return false;
  if (abo.plan !== 'plus' && abo.plan !== 'pro') return false;
  // Gekündigt zum Laufzeitende: Stripe meldet bis dahin active. Ist das Ende vorbei und der Webhook
  // (customer.subscription.deleted) noch nicht da, gilt das Abo trotzdem nicht mehr.
  const ende = alsDatum(abo.current_period_end ?? abo.currentPeriodEnd);
  const zumEnde = Boolean(Number(abo.cancel_at_period_end ?? abo.cancelAtPeriodEnd ?? 0));
  if (zumEnde && ende && ende.getTime() <= jetzt.getTime()) return false;
  return true;
}

/**
 * Wirksamer Tarif einer Person (rein, ohne Datenbank). Hängt nicht vom Schalter TARIFE_DURCHSETZEN ab:
 * ohne Schalter startet nur keine Testphase (trialEndsAt bleibt null), ein Abo gilt immer.
 * @param {{ planManual?: string|null, trialEndsAt?: Date|string|null, abo?: object|null }} stand
 * @param {Date} [jetzt]
 * @returns {{ plan: 'free'|'plus'|'pro', quelle: 'manuell'|'abo'|'test'|'free' }}
 */
export function wirksamerPlan({ planManual = null, trialEndsAt = null, abo = null } = {}, jetzt = new Date()) {
  if (PLAENE.includes(planManual)) return { plan: planManual, quelle: 'manuell' };
  if (aboGilt(abo, jetzt)) return { plan: abo.plan, quelle: 'abo' };
  const testEnde = alsDatum(trialEndsAt);
  if (testEnde && testEnde.getTime() > jetzt.getTime()) return { plan: TESTPHASE_PLAN, quelle: 'test' };
  return { plan: 'free', quelle: 'free' };
}

/**
 * Tarif einer Person aus der Datenbank.
 * @returns {Promise<{ plan: string, quelle: string, testEndetAm: Date|null, abo: object|null }>}
 *   abo ist die Zeile aus subscriptions (mit Stripe-IDs, nur serverseitig verwenden) oder null.
 */
export async function planLesen(db, userId, jetzt = new Date()) {
  const [nutzer] = await db.query('SELECT plan_manual, trial_ends_at FROM users WHERE id = ?', [userId]);
  const u = nutzer[0];
  if (!u) return { plan: 'free', quelle: 'free', testEndetAm: null, abo: null };
  const [abos] = await db.query('SELECT * FROM subscriptions WHERE user_id = ?', [userId]);
  const abo = abos[0] ?? null;
  const testEndetAm = alsDatum(u.trial_ends_at);
  return { ...wirksamerPlan({ planManual: u.plan_manual, trialEndsAt: testEndetAm, abo }, jetzt), testEndetAm, abo };
}

/**
 * Berechnet den wirksamen Tarif und schreibt ihn in companies.plan aller Firmen der Person
 * (owner_user_id = userId). Idempotent; protokolliert nur echte Änderungen (audit_log 'abo.tarif').
 * @returns {Promise<string>} der wirksame Tarif
 */
export async function planAktualisieren(db, userId, jetzt = new Date()) {
  const { plan, quelle } = await planLesen(db, userId, jetzt);
  const [firmen] = await db.query('SELECT id, plan FROM companies WHERE owner_user_id = ?', [userId]);
  for (const f of firmen) {
    if (f.plan === plan) continue;
    const [r] = await db.query('UPDATE companies SET plan = ? WHERE id = ? AND plan <> ?', [plan, f.id, plan]);
    if (!r.affectedRows) continue;
    await db.query(
      'INSERT INTO audit_log (company_id, user_id, action, entity, entity_id, created_at, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [f.id, userId, 'abo.tarif', 'company', f.id, jetzt, JSON.stringify({ von: f.plan, nach: plan, quelle })],
    );
  }
  return plan;
}

/**
 * Startet die 30 Tage Plus zum Testen, aber nur mit Schalter (TARIFE_DURCHSETZEN=1), wenn die Testphase
 * noch nie lief, kein Abo besteht (auch kein beendetes) und kein fester Tarif gesetzt ist. Danach
 * planAktualisieren. Sicher bei gleichzeitigen Aufrufen (bedingtes UPDATE).
 * @returns {Promise<{ gestartet: boolean, testEndetAm: Date|null, plan: string|null }>}
 */
export async function testphaseStarten(db, userId, jetzt = new Date(), env = process.env) {
  if (!tarifeAktiv(env)) return { gestartet: false, testEndetAm: null, plan: null };
  const ende = new Date(jetzt.getTime() + TESTPHASE_TAGE * TAG_MS);
  const [r] = await db.query(
    `UPDATE users SET trial_ends_at = ?
      WHERE id = ? AND trial_ends_at IS NULL AND plan_manual IS NULL AND deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = users.id AND s.status IS NOT NULL)`,
    [ende, userId],
  );
  if (!r.affectedRows) return { gestartet: false, testEndetAm: null, plan: null };
  const plan = await planAktualisieren(db, userId, jetzt);
  return { gestartet: true, testEndetAm: ende, plan };
}
