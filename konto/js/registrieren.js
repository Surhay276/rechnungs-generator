// Konto anlegen: E-Mail, Passwort (mind. 10 Zeichen), optional Firma, Zustimmung zu AGB und Datenschutz.
import { api } from './api.js';
import {
  beimAbsenden, allePasswortUmschalter, markiere, siehtAusWieEmail, passwortHinweis, zeigeAnsicht,
  PASSWORT_MIN, PASSWORT_MAX,
} from './formular.js';

const form = document.getElementById('formular');
const meldung = document.getElementById('meldung');
const email = document.getElementById('email');
const passwort = document.getElementById('passwort');
const firma = document.getElementById('firma');
const zustimmung = document.getElementById('zustimmung');

allePasswortUmschalter();
passwortHinweis(passwort, document.getElementById('passwort-hinweis'));
email.addEventListener('input', () => markiere(email, false));
zustimmung.addEventListener('change', () => markiere(zustimmung, false));

beimAbsenden(form, meldung, {
  ladeText: 'Konto wird angelegt …',
  pruefen() {
    const mail = email.value.trim();
    const laenge = [...passwort.value].length;
    const mailOk = siehtAusWieEmail(mail);
    const pwOk = laenge >= PASSWORT_MIN && laenge <= PASSWORT_MAX;
    markiere(email, !mailOk);
    markiere(passwort, !pwOk);
    markiere(zustimmung, !zustimmung.checked);
    if (!mailOk) return 'Bitte gib eine gültige E-Mail-Adresse ein.';
    if (laenge < PASSWORT_MIN) return `Dein Passwort braucht mindestens ${PASSWORT_MIN} Zeichen.`;
    if (laenge > PASSWORT_MAX) return `Dein Passwort darf höchstens ${PASSWORT_MAX} Zeichen haben.`;
    if (!zustimmung.checked) return 'Bitte akzeptiere die AGB und die Datenschutzerklärung.';
    return '';
  },
  async senden() {
    const mail = email.value.trim();
    const body = { email: mail, passwort: passwort.value, locale: 'de' };
    const name = firma.value.trim();
    if (name) body.firma = name;
    await api('POST', '/api/konto/registrieren', body);
    document.getElementById('erfolg-email').textContent = mail;
    passwort.value = '';
    document.getElementById('links-unten').hidden = true;
    zeigeAnsicht(document.getElementById('ansicht-formular'), document.getElementById('ansicht-erfolg'));
  },
});
