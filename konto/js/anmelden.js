// Anmelden: E-Mail + Passwort, danach weiter zu ?weiter= (nur eigene Pfade) oder zur Übersicht.
// ?email= füllt die E-Mail vor (Fokus dann aufs Passwort), ?bestaetigt=1 zeigt eine ruhige Erfolgszeile.
// Ohne bestätigte E-Mail gibt es keine Sitzung (403 email_unverified): dann ein ruhiger Hinweis mit
// „Mail erneut senden“ (POST /api/konto/bestaetigung-anfordern).
import { api } from './api.js';
import {
  beimAbsenden, allePasswortUmschalter, markiere, siehtAusWieEmail, sicheresZiel, erneutSendenKnopf,
} from './formular.js';

const form = document.getElementById('formular');
const meldung = document.getElementById('meldung');
const email = document.getElementById('email');
const passwort = document.getElementById('passwort');
const params = new URLSearchParams(location.search);
const ziel = sicheresZiel(params.get('weiter'));

// Vorbefüllen aus der Adresse (Registrierung, Bestätigungslink)
const vorgabe = (params.get('email') || '').trim();
if (vorgabe && siehtAusWieEmail(vorgabe)) {
  email.value = vorgabe;
  passwort.focus();
}
if (params.get('bestaetigt') === '1') document.getElementById('bestaetigt').hidden = false;

allePasswortUmschalter();

// Weiterleitungsziel auch beim Wechsel zur Registrierung behalten
if (ziel !== '/konto/') {
  const link = document.getElementById('link-registrieren');
  if (link) link.search = `?weiter=${encodeURIComponent(ziel)}`;
}

// Schon angemeldet? Nicht still weiterleiten (Surhay 05.12.): Die Anmeldeseite bleibt, die E-Mail ist
// vorbefüllt, ein ruhiger Hinweis bietet „Weiter“ ohne neue Anmeldung. Fehler hier sind egal.
api('GET', '/api/konto/ich').then((daten) => {
  const mail = daten?.user?.email;
  if (!mail) return;
  if (!email.value) { email.value = mail; if (document.activeElement === document.body || document.activeElement === email) passwort.focus(); }
  document.getElementById('angemeldet-email').textContent = mail;
  document.getElementById('angemeldet-weiter').href = ziel;
  document.getElementById('angemeldet').hidden = false;
}, () => {});

// Hinweis „Bestätige zuerst deine E-Mail.“ mit Knopf für eine neue Bestätigungsmail
const unbestaetigt = document.getElementById('unbestaetigt');
const unbestaetigtStatus = document.getElementById('unbestaetigt-status');
let unbestaetigtMail = '';
function zeigeUnbestaetigt(mail) {
  unbestaetigtMail = mail;
  unbestaetigtStatus.textContent = '';
  unbestaetigt.hidden = false;
}
erneutSendenKnopf(document.getElementById('unbestaetigt-senden'), unbestaetigtStatus, () => {
  const body = { email: unbestaetigtMail };
  if (ziel !== '/konto/') body.weiter = ziel;
  return api('POST', '/api/konto/bestaetigung-anfordern', body);
});

for (const feld of [email, passwort]) feld.addEventListener('input', () => markiere(feld, false));
email.addEventListener('input', () => {
  if (!unbestaetigt.hidden && email.value.trim().toLowerCase() !== unbestaetigtMail.toLowerCase()) unbestaetigt.hidden = true;
});

// "Passwort vergessen?" übernimmt die schon eingetippte E-Mail (über sessionStorage, nicht in der Adresse)
document.getElementById('link-vergessen').addEventListener('click', () => {
  const mail = email.value.trim();
  try {
    if (siehtAusWieEmail(mail)) sessionStorage.setItem('konto:email', mail);
    else sessionStorage.removeItem('konto:email');
  } catch { /* egal */ }
});

beimAbsenden(form, meldung, {
  ladeText: 'Anmelden …',
  pruefen() {
    const mailOk = siehtAusWieEmail(email.value.trim());
    markiere(email, !mailOk);
    markiere(passwort, !passwort.value);
    if (!mailOk) return 'Bitte gib eine gültige E-Mail-Adresse ein.';
    if (!passwort.value) return 'Bitte gib dein Passwort ein.';
    return '';
  },
  async senden() {
    const mail = email.value.trim();
    try {
      await api('POST', '/api/konto/anmelden', { email: mail, passwort: passwort.value });
    } catch (e) {
      // Passwort stimmt, aber die E-Mail ist noch nicht bestätigt: keine Fehlerbox, ruhiger Hinweis
      if (e && e.code === 'email_unverified') { zeigeUnbestaetigt(mail); return; }
      throw e;
    }
    location.assign(ziel);
  },
});
