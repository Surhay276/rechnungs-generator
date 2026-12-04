// Anmelden: E-Mail + Passwort, danach weiter zu ?weiter= (nur eigene Pfade) oder zur Übersicht.
import { api } from './api.js';
import { beimAbsenden, allePasswortUmschalter, markiere, siehtAusWieEmail, sicheresZiel } from './formular.js';

const form = document.getElementById('formular');
const meldung = document.getElementById('meldung');
const email = document.getElementById('email');
const passwort = document.getElementById('passwort');
const ziel = sicheresZiel(new URLSearchParams(location.search).get('weiter'));

allePasswortUmschalter();

// Weiterleitungsziel auch beim Wechsel zur Registrierung behalten
if (ziel !== '/konto/') {
  const link = document.getElementById('link-registrieren');
  if (link) link.search = `?weiter=${encodeURIComponent(ziel)}`;
}

// Schon angemeldet? Dann gleich weiter (Fehler hier sind egal: dann eben anmelden).
api('GET', '/api/konto/ich').then(() => location.replace(ziel), () => {});

for (const feld of [email, passwort]) feld.addEventListener('input', () => markiere(feld, false));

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
    await api('POST', '/api/konto/anmelden', { email: email.value.trim(), passwort: passwort.value });
    location.assign(ziel);
  },
});
