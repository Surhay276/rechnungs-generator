// Pflicht-Haken bei der Registrierung (normal und per Team-Einladung):
// AGB annehmen und bestätigen, dass die Datenschutzerklärung gelesen wurde (Surhay 05.12.: aktives Opt-in).
// Beides landet mit Zeitpunkt und Fassung im audit_log. Bei einer neuen Fassung der Texte ZUSTIMMUNG_VERSION hochzählen.
import { anfragefehler } from '../lib/fehler.js';

export const ZUSTIMMUNG_VERSION = '2026-12';

// Schema-Felder für die Routen (Werte prüft pruefeZustimmung, damit die Fehlermeldung passt)
export const ZUSTIMMUNG_FELDER = Object.freeze({ zustimmung: {}, datenschutz: {} });

/** Wirft 400 consent_required bzw. privacy_required, sonst die Angaben fürs audit_log. */
export function pruefeZustimmung(body) {
  if (body?.zustimmung !== true) throw anfragefehler(400, 'consent_required', 'Bitte akzeptiere die AGB.');
  if (body?.datenschutz !== true) {
    throw anfragefehler(400, 'privacy_required', 'Bitte bestätige, dass du die Datenschutzerklärung gelesen hast.');
  }
  const z = { zeitpunkt: new Date().toISOString(), version: ZUSTIMMUNG_VERSION };
  return { agb_akzeptiert: z, datenschutz_gelesen: { ...z } };
}
