// Konto anlegen: E-Mail, Passwort (mind. 10 Zeichen) mit Stärke-Anzeige, Passwort wiederholen,
// Zustimmung zu AGB und Datenschutz (Pflicht). ?weiter= geht über den Bestätigungslink mit.
// Der Firmenname kommt aus der Gratis-App (falls vorhanden), sonst fragt ihn die Einrichtung.
import { api } from './api.js';
import {
  beimAbsenden, allePasswortUmschalter, markiere, siehtAusWieEmail, zeigeAnsicht, sicheresZiel,
  wiederholungBinden, anmeldeAdresse, erneutSendenKnopf, PASSWORT_MIN, PASSWORT_MAX,
} from './formular.js';
import { bindeStaerke, passwortZuBekannt, TEXT_ZU_BEKANNT } from './passwort-staerke.js';
import { aktuelleSprache } from './sprache.js';
import { zaehleGastDaten, gastEinstellungen } from './einrichtung-logik.js';

const form = document.getElementById('formular');
const meldung = document.getElementById('meldung');
const email = document.getElementById('email');
const passwort = document.getElementById('passwort');
const passwort2 = document.getElementById('passwort2');
const zustimmung = document.getElementById('zustimmung');
const vorhanden = document.getElementById('email-vorhanden');

const params = new URLSearchParams(location.search);
const weiter = sicheresZiel(params.get('weiter'), '');
const vorgabe = (params.get('email') || '').trim();
if (vorgabe && siehtAusWieEmail(vorgabe)) email.value = vorgabe;

// Weiterleitungsziel auch beim Wechsel zur Anmeldung behalten
document.getElementById('link-anmelden').href = anmeldeAdresse({ weiter });

// Gastdaten der Gratis-App in diesem Browser: ruhiger Hinweis, Firmenname geht ohne eigenes Feld mit
let gastFirma = '';
function gastVorbelegen() {
  let gast;
  try { gast = zaehleGastDaten(localStorage); } catch { return; }
  gastFirma = String(gastEinstellungen(localStorage)?.company?.name ?? '').trim().slice(0, 200);
  document.getElementById('gast-hinweis').hidden = !(gast.rechnungen || gast.kunden);
}

/** Hinweis „Mit dieser E-Mail gibt es schon ein Konto.“ direkt am Feld, mit Weg zur Anmeldung. */
function zeigeVorhanden(mail) {
  document.getElementById('vorhanden-anmelden').href = anmeldeAdresse({ email: mail, weiter });
  document.getElementById('vorhanden-vergessen').href = anmeldeAdresse({ email: mail, seite: '/konto/passwort-vergessen.html' });
  vorhanden.hidden = false;
  email.setAttribute('aria-describedby', 'email-vorhanden');
  document.getElementById('vorhanden-anmelden').focus();
}
function versteckeVorhanden() {
  if (vorhanden.hidden) return;
  vorhanden.hidden = true;
  email.removeAttribute('aria-describedby');
}

gastVorbelegen();
allePasswortUmschalter();

// Erfolgsansicht: Bestätigungsmail an die eben registrierte Adresse erneut senden
let registriertMail = '';
erneutSendenKnopf(document.getElementById('erfolg-erneut'), document.getElementById('erfolg-status'), () => {
  const body = { email: registriertMail };
  if (weiter) body.weiter = weiter;
  return api('POST', '/api/konto/bestaetigung-anfordern', body);
});
const staerke = bindeStaerke(passwort, document.getElementById('passwort-staerke'), { email: () => email.value });
const gleich = wiederholungBinden(passwort, passwort2, document.getElementById('passwort2-hinweis'));
email.addEventListener('input', () => { markiere(email, false); versteckeVorhanden(); staerke(); });
zustimmung.addEventListener('change', () => markiere(zustimmung, false));

beimAbsenden(form, meldung, {
  ladeText: 'Konto wird angelegt …',
  pruefen() {
    const mail = email.value.trim();
    const laenge = [...passwort.value].length;
    const mailOk = siehtAusWieEmail(mail);
    const pwOk = laenge >= PASSWORT_MIN && laenge <= PASSWORT_MAX;
    const gleichOk = gleich();
    markiere(email, !mailOk);
    markiere(passwort, !pwOk);
    markiere(zustimmung, !zustimmung.checked);
    if (!mailOk) return 'Bitte gib eine gültige E-Mail-Adresse ein.';
    if (laenge < PASSWORT_MIN) return `Dein Passwort braucht mindestens ${PASSWORT_MIN} Zeichen.`;
    if (laenge > PASSWORT_MAX) return `Dein Passwort darf höchstens ${PASSWORT_MAX} Zeichen haben.`;
    if (passwortZuBekannt(passwort.value)) { markiere(passwort, true); return TEXT_ZU_BEKANNT; }
    if (!gleichOk) return 'Die Passwörter stimmen nicht überein.';
    if (!zustimmung.checked) return 'Bitte akzeptiere die AGB.';
    return '';
  },
  async senden() {
    const mail = email.value.trim();
    const body = { email: mail, passwort: passwort.value, zustimmung: true, locale: aktuelleSprache() };
    if (gastFirma) body.firma = gastFirma;
    if (weiter) body.weiter = weiter;
    try {
      await api('POST', '/api/konto/registrieren', body);
    } catch (e) {
      // Konto gibt es schon: keine Fehlerbox, sondern freundlich zur Anmeldung leiten
      if (e && e.code === 'email_taken') { zeigeVorhanden(mail); return; }
      throw e;
    }
    registriertMail = mail;
    document.getElementById('erfolg-email').textContent = mail;
    document.getElementById('erfolg-anmelden').href = anmeldeAdresse({ email: mail, weiter });
    passwort.value = '';
    passwort2.value = '';
    document.getElementById('links-unten').hidden = true;
    zeigeAnsicht(document.getElementById('ansicht-formular'), document.getElementById('ansicht-erfolg'));
  },
});
