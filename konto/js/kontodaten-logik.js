// Logik für die eigenen Kontodaten (Reiter „Konto“ in den Einstellungen, E-Mail und Passwort ändern),
// ohne DOM und testbar. Texte: Deutsch, Du-Form, keine Gedankenstriche.
import { passwortZuBekannt, TEXT_ZU_BEKANNT } from './passwort-staerke.js';

export const KONTO_PFADE = Object.freeze({
  profil: '/api/konto/profil',
  email: '/api/konto/email',
  emailBestaetigen: '/api/konto/email-bestaetigen',
  passwort: '/api/konto/passwort',
  einstellungen: '/konto/einstellungen.html#konto',
});

/** Sprachen der Oberfläche, Namen jeweils in der eigenen Sprache. */
export const SPRACHEN = Object.freeze([
  Object.freeze({ code: 'de', name: 'Deutsch' }),
  Object.freeze({ code: 'en', name: 'English' }),
  Object.freeze({ code: 'tr', name: 'Türkçe' }),
]);

export const NAME_MAX = 120;
export const PASSWORT_MIN = 10;
export const PASSWORT_MAX = 200;

/** Unbekannte oder fehlende Sprache wird Deutsch. */
export function spracheVon(locale) {
  return SPRACHEN.some((s) => s.code === locale) ? locale : 'de';
}

/** Name aus der Eingabe: getrimmt, leer wird null (wie der Server). */
export function nameAusEingabe(text) {
  const n = String(text ?? '').trim();
  return n ? n : null;
}

/** Fehlertext für den Namen oder ''. */
export function pruefeName(text) {
  const n = nameAusEingabe(text);
  if (n && [...n].length > NAME_MAX) return `Höchstens ${NAME_MAX} Zeichen.`;
  return '';
}

/** Hat sich der Name gegenüber dem gespeicherten geändert? */
export function nameGeaendert(eingabe, gespeichert) {
  return nameAusEingabe(eingabe) !== (gespeichert ? String(gespeichert) : null);
}

/** Hinweis bei ausstehender Änderung der E-Mail-Adresse. */
export function ausstehendText(email) {
  return email ? `Bestätigung an ${email} ausstehend` : '';
}

const siehtAusWieEmail = (t) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) && t.length <= 254;

/**
 * Prüft das Formular „E-Mail ändern“.
 * @returns {Array<{ feld: 'email'|'passwort', text: string }>}
 */
export function pruefeEmailAenderung({ email, passwort, aktuell }) {
  const fehler = [];
  const e = String(email ?? '').trim();
  if (!e) fehler.push({ feld: 'email', text: 'Bitte gib deine neue E-Mail-Adresse ein.' });
  else if (!siehtAusWieEmail(e)) fehler.push({ feld: 'email', text: 'Bitte gib eine gültige E-Mail-Adresse ein.' });
  else if (aktuell && e.toLowerCase() === String(aktuell).toLowerCase()) fehler.push({ feld: 'email', text: 'Das ist schon deine E-Mail-Adresse.' });
  if (!passwort) fehler.push({ feld: 'passwort', text: 'Bitte gib dein Passwort ein.' });
  return fehler;
}

/**
 * Prüft das Formular „Passwort ändern“.
 * @returns {Array<{ feld: 'aktuell'|'neu'|'wiederholen', text: string }>}
 */
export function pruefePasswortAenderung({ aktuell, neu, wiederholen }) {
  const fehler = [];
  const laenge = [...String(neu ?? '')].length;
  if (!aktuell) fehler.push({ feld: 'aktuell', text: 'Bitte gib dein aktuelles Passwort ein.' });
  if (laenge < PASSWORT_MIN) fehler.push({ feld: 'neu', text: `Mindestens ${PASSWORT_MIN} Zeichen.` });
  else if (laenge > PASSWORT_MAX) fehler.push({ feld: 'neu', text: `Höchstens ${PASSWORT_MAX} Zeichen.` });
  else if (passwortZuBekannt(String(neu ?? ''))) fehler.push({ feld: 'neu', text: TEXT_ZU_BEKANNT });
  else if (aktuell && neu === aktuell) fehler.push({ feld: 'neu', text: 'Das neue Passwort muss anders sein als das alte.' });
  if (laenge >= PASSWORT_MIN && wiederholen !== neu) fehler.push({ feld: 'wiederholen', text: 'Die Passwörter stimmen nicht überein.' });
  return fehler;
}

/**
 * Fehler der API beim Ändern der E-Mail: zu welchem Feld er gehört und was dort steht.
 * feld null heißt: allgemeine Meldung über dem Formular.
 */
export function emailFehler(err) {
  switch (err?.code) {
    case 'wrong_password': return { feld: 'passwort', text: 'Das Passwort stimmt nicht.' };
    case 'email_taken': return { feld: 'email', text: 'Mit dieser E-Mail gibt es schon ein Konto.' };
    case 'same_email': return { feld: 'email', text: 'Das ist schon deine E-Mail-Adresse.' };
    case 'invalid_email': return { feld: 'email', text: 'Bitte gib eine gültige E-Mail-Adresse ein.' };
    default: return { feld: null, text: '' };
  }
}

/** Fehler der API beim Ändern des Passworts, wie emailFehler. */
export function passwortFehler(err) {
  switch (err?.code) {
    case 'wrong_password': return { feld: 'aktuell', text: 'Das Passwort stimmt nicht.' };
    case 'weak_password': return { feld: 'neu', text: `Dein Passwort braucht mindestens ${PASSWORT_MIN} Zeichen.` };
    case 'common_password': return { feld: 'neu', text: TEXT_ZU_BEKANNT };
    case 'same_password': return { feld: 'neu', text: 'Das neue Passwort muss anders sein als das alte.' };
    default: return { feld: null, text: '' };
  }
}

/** Fehler beim Bestätigen der neuen E-Mail (Link aus der Mail). */
export function bestaetigenFehlerText(err) {
  switch (err?.code) {
    case 'invalid_token': return 'Der Link ist ungültig, abgelaufen oder wurde schon benutzt.';
    case 'email_taken': return 'Mit dieser E-Mail gibt es inzwischen ein anderes Konto. Deine Adresse bleibt wie sie war.';
    default: return '';
  }
}
