// Passwort vergessen: Link anfordern. Der Server antwortet immer gleich (verrät nicht, ob es das Konto gibt).
import { api } from './api.js';
import { beimAbsenden, markiere, siehtAusWieEmail, zeigeAnsicht } from './formular.js';

const form = document.getElementById('formular');
const meldung = document.getElementById('meldung');
const email = document.getElementById('email');

// E-Mail aus der Anmeldung übernehmen, falls dort schon etwas stand
try {
  const vorher = sessionStorage.getItem('konto:email');
  sessionStorage.removeItem('konto:email');
  if (vorher && siehtAusWieEmail(vorher)) email.value = vorher;
} catch { /* egal */ }
// ?email= (z. B. von der Registrierung, wenn es das Konto schon gibt) hat Vorrang
const ausAdresse = (new URLSearchParams(location.search).get('email') || '').trim();
if (ausAdresse && siehtAusWieEmail(ausAdresse)) email.value = ausAdresse;


beimAbsenden(form, meldung, {
  ladeText: 'Wird geschickt …',
  felder: { invalid_email: email },
  pruefen() {
    const ok = siehtAusWieEmail(email.value.trim());
    markiere(email, !ok, 'Bitte gib eine gültige E-Mail-Adresse ein.');
    return ok ? '' : 'Bitte gib eine gültige E-Mail-Adresse ein.';
  },
  async senden() {
    const mail = email.value.trim();
    await api('POST', '/api/konto/passwort-vergessen', { email: mail });
    document.getElementById('erfolg-email').textContent = mail;
    zeigeAnsicht(document.getElementById('ansicht-formular'), document.getElementById('ansicht-erfolg'));
  },
});
