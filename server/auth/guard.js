// Zugriffsschutz für API-Routen. Das Konto-Plugin (server/auth/index.js) setzt
// bei jeder Anfrage request.konto: null (nicht angemeldet) oder
//   { user: { id, email, locale, emailVerified }, company: { id, name, plan, role },
//     firmen: [{ id, name, plan, role }], rechte: { schreiben, teamVerwalten, exportieren } }
// company ist die in der Sitzung gewählte Firma (server/firmen/), Rollen siehe server/firmen/rollen.js.
import { anfragefehler } from '../lib/fehler.js';

/**
 * preHandler: nur angemeldete Nutzer mit bestätigter E-Mail.
 * 401 auth_required, 403 email_unverified.
 */
export async function requireKonto(request) {
  const konto = request.konto;
  if (!konto?.user) throw anfragefehler(401, 'auth_required', 'Bitte melde dich an.');
  if (!konto.user.emailVerified) {
    throw anfragefehler(403, 'email_unverified', 'Bitte bestätige zuerst deine E-Mail-Adresse.');
  }
  if (!konto.company?.id) throw anfragefehler(403, 'no_company', 'Zu deinem Konto gehört keine Firma.');
}

/** preHandler: nur angemeldet, E-Mail darf noch unbestätigt sein. */
export async function requireAnmeldung(request) {
  if (!request.konto?.user) throw anfragefehler(401, 'auth_required', 'Bitte melde dich an.');
}
