// Pflicht-Haken bei der Registrierung (normal und per Team-Einladung):
// AGB annehmen und bestätigen, dass die Datenschutzerklärung gelesen wurde (Surhay 05.12.: aktives Opt-in).
// Der AGB-Haken umfasst seit Fassung 2026-12-05 den Auftragsverarbeitungsvertrag (Art. 28 DSGVO, Anlage der AGB).
// Alles landet mit Zeitpunkt und Fassung im audit_log (avv_akzeptiert liest GET /api/konto/avv wieder aus).
// Bei einer neuen Fassung der Texte ZUSTIMMUNG_VERSION hochzählen.
import { anfragefehler } from '../lib/fehler.js';

export const ZUSTIMMUNG_VERSION = '2026-12-05';

// Schema-Felder für die Routen (Werte prüft pruefeZustimmung, damit die Fehlermeldung passt)
export const ZUSTIMMUNG_FELDER = Object.freeze({ zustimmung: {}, datenschutz: {} });

/** Wirft 400 consent_required bzw. privacy_required, sonst die Angaben fürs audit_log. */
export function pruefeZustimmung(body) {
  if (body?.zustimmung !== true) throw anfragefehler(400, 'consent_required', 'Bitte akzeptiere die AGB.');
  if (body?.datenschutz !== true) {
    throw anfragefehler(400, 'privacy_required', 'Bitte bestätige, dass du die Datenschutzerklärung gelesen hast.');
  }
  const z = avvEintrag();
  return { agb_akzeptiert: z, avv_akzeptiert: { ...z }, datenschutz_gelesen: { ...z } };
}

/** Zeitpunkt und Fassung für einen Eintrag im audit_log. */
export function avvEintrag() {
  return { zeitpunkt: new Date().toISOString(), version: ZUSTIMMUNG_VERSION };
}
