// Anmelden: E-Mail + Passwort, danach weiter zu ?weiter= (nur eigene Pfade) oder zur Übersicht.
// ?email= füllt die E-Mail vor (Fokus dann aufs Passwort), ?bestaetigt=1 zeigt eine ruhige Erfolgszeile.
// Ohne bestätigte E-Mail gibt es keine Sitzung (403 email_unverified): dann ein ruhiger Hinweis mit
// „Mail erneut senden“ (POST /api/konto/bestaetigung-anfordern).
// Unbekannte E-Mail (404 no_account): Hinweis „noch kein Konto“ mit Knopf zur Registrierung, die E-Mail
// geht über sessionStorage mit (nicht über die Adresse).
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

// Schon angemeldet? Nicht weiterleiten (Surhay 05.12.): nur die E-Mail vorbefüllen. Fehler hier sind egal.
api('GET', '/api/konto/ich').then((daten) => {
  const mail = daten?.user?.email;
  if (!mail || email.value) return;
  email.value = mail;
  if (document.activeElement === document.body || document.activeElement === email) passwort.focus();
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

// Hinweis „Zu dieser E-Mail gibt es noch kein Konto.“
const keinKonto = document.getElementById('kein-konto');
let keinKontoMail = '';
const anlegen = document.getElementById('kein-konto-anlegen');
if (ziel !== '/konto/') anlegen.search = `?weiter=${encodeURIComponent(ziel)}`;
anlegen.addEventListener('click', () => {
  try { sessionStorage.setItem('konto:email', keinKontoMail); } catch { /* egal */ }
});
function zeigeKeinKonto(mail) {
  keinKontoMail = mail;
  unbestaetigt.hidden = true;
  keinKonto.hidden = false;
  anlegen.focus();
}

email.addEventListener('input', () => {
  if (!unbestaetigt.hidden && email.value.trim().toLowerCase() !== unbestaetigtMail.toLowerCase()) unbestaetigt.hidden = true;
  if (!keinKonto.hidden && email.value.trim().toLowerCase() !== keinKontoMail.toLowerCase()) keinKonto.hidden = true;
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
  felder: { invalid_email: email },
  pruefen() {
    const mailOk = siehtAusWieEmail(email.value.trim());
    // Jeder Fehler steht an seinem Feld, login_failed und Co. im Kasten oben
    markiere(email, !mailOk, 'Bitte gib eine gültige E-Mail-Adresse ein.');
    markiere(passwort, !passwort.value, 'Bitte gib dein Passwort ein.');
    return !mailOk || !passwort.value ? 'Bitte prüf die markierten Felder.' : '';
  },
  async senden() {
    const mail = email.value.trim();
    keinKonto.hidden = true;
    try {
      await api('POST', '/api/konto/anmelden', { email: mail, passwort: passwort.value });
    } catch (e) {
      // Passwort stimmt, aber die E-Mail ist noch nicht bestätigt: keine Fehlerbox, ruhiger Hinweis
      if (e && e.code === 'email_unverified') { zeigeUnbestaetigt(mail); return; }
      // Kein Konto zu dieser E-Mail: Hinweis mit „Konto anlegen“ statt Fehlerbox
      if (e && e.code === 'no_account') { zeigeKeinKonto(mail); return; }
      throw e;
    }
    location.assign(ziel);
  },
});
