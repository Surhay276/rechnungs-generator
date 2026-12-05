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
import { mailAnbieter } from './mail-anbieter.js';
import { merkeAus, gemerkt } from './merker.js';

const form = document.getElementById('formular');
const meldung = document.getElementById('meldung');
const email = document.getElementById('email');
const passwort = document.getElementById('passwort');
const passwort2 = document.getElementById('passwort2');
const zustimmung = document.getElementById('zustimmung');
const datenschutz = document.getElementById('datenschutz');
const vorhanden = document.getElementById('email-vorhanden');

const params = new URLSearchParams(location.search);
const weiter = sicheresZiel(params.get('weiter'), '');
// Website-Merker ?plan=plus|pro und ?von=umzug (merker.js): gehen auch über den Bestätigungslink mit
merkeAus(params);
// E-Mail vorbefüllen: aus ?email= oder von der Anmeldeseite („Konto anlegen“, über sessionStorage)
let mailVonAnmeldung = '';
try { mailVonAnmeldung = sessionStorage.getItem('konto:email') || ''; sessionStorage.removeItem('konto:email'); } catch { /* egal */ }
const vorgabe = (params.get('email') || mailVonAnmeldung).trim();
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
const TEXT_SCHON_REGISTRIERT = 'Du hast dich mit dieser Adresse schon registriert. Wir haben dir den Link noch einmal geschickt.';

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

// Erfolgsansicht: Bestätigungsmail an die eben registrierte Adresse erneut senden (mit sichtbarem Countdown)
let registriertMail = '';
erneutSendenKnopf(document.getElementById('erfolg-erneut'), document.getElementById('erfolg-status'), () => {
  const body = { email: registriertMail };
  if (weiter) body.weiter = weiter;
  return api('POST', '/api/konto/bestaetigung-anfordern', body);
}, {
  statusText: 'Neue Mail ist unterwegs.',
  countdown: (zeit) => `Erneut senden in ${zeit}`,
  ansage: document.getElementById('erfolg-ansage'),
});

/**
 * Postfach-Ansicht nach der Registrierung: Knopf zum passenden Mail-Anbieter (Gmail, Outlook, GMX …).
 * Ohne bekannten Anbieter ist „Zur Anmeldung“ der Hauptknopf, sonst ein ruhiger Textlink ganz unten.
 */
function zeigePostfach(mail, { schonRegistriert = false } = {}) {
  const anbieter = mailAnbieter(mail);
  const knopf = document.getElementById('erfolg-anbieter');
  const anmelden = anmeldeAdresse({ email: mail, weiter });
  document.getElementById('erfolg-email').textContent = mail;
  document.getElementById('erfolg-anmelden').href = anmelden;
  document.getElementById('erfolg-zurueck').href = anmelden;
  if (anbieter) {
    knopf.href = anbieter.url;
    document.getElementById('erfolg-anbieter-text').textContent = `${anbieter.name} öffnen`;
  } else {
    knopf.removeAttribute('href');
  }
  knopf.hidden = !anbieter;
  document.getElementById('erfolg-anmelden').hidden = Boolean(anbieter);
  document.getElementById('erfolg-zurueck').hidden = !anbieter;
  document.getElementById('erfolg-status').textContent = schonRegistriert ? TEXT_SCHON_REGISTRIERT : '';
  document.getElementById('links-unten').hidden = true;
  zeigeAnsicht(document.getElementById('ansicht-formular'), document.getElementById('ansicht-erfolg'));
}

// „Falsche Adresse? Ändern“: zurück zum Formular, E-Mail vorbefüllt und fokussiert, Passwörter leer
document.getElementById('erfolg-aendern').addEventListener('click', () => {
  email.value = registriertMail;
  passwort.value = '';
  passwort2.value = '';
  staerke();
  document.getElementById('links-unten').hidden = false;
  zeigeAnsicht(document.getElementById('ansicht-erfolg'), document.getElementById('ansicht-formular'));
  email.focus();
  email.select();
});

const staerke = bindeStaerke(passwort, document.getElementById('passwort-staerke'), { email: () => email.value });
const gleich = wiederholungBinden(passwort, passwort2, document.getElementById('passwort2-hinweis'));
email.addEventListener('input', () => { markiere(email, false); versteckeVorhanden(); staerke(); });
zustimmung.addEventListener('change', () => markiere(zustimmung, false));
datenschutz.addEventListener('change', () => markiere(datenschutz, false));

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
    markiere(datenschutz, !datenschutz.checked);
    if (!mailOk) return 'Bitte gib eine gültige E-Mail-Adresse ein.';
    if (laenge < PASSWORT_MIN) return `Dein Passwort braucht mindestens ${PASSWORT_MIN} Zeichen.`;
    if (laenge > PASSWORT_MAX) return `Dein Passwort darf höchstens ${PASSWORT_MAX} Zeichen haben.`;
    if (passwortZuBekannt(passwort.value)) { markiere(passwort, true); return TEXT_ZU_BEKANNT; }
    if (!gleichOk) return 'Die Passwörter stimmen nicht überein.';
    if (!zustimmung.checked) return 'Bitte akzeptiere die AGB.';
    if (!datenschutz.checked) return 'Bitte bestätige, dass du die Datenschutzerklärung gelesen hast.';
    return '';
  },
  async senden() {
    const mail = email.value.trim();
    const body = { email: mail, passwort: passwort.value, zustimmung: true, datenschutz: true, locale: aktuelleSprache() };
    if (gastFirma) body.firma = gastFirma;
    if (weiter) body.weiter = weiter;
    const { plan, von } = gemerkt();
    if (plan) body.plan = plan;
    if (von) body.von = von;
    try {
      await api('POST', '/api/konto/registrieren', body);
    } catch (e) {
      // Konto gibt es schon: keine Fehlerbox, sondern freundlich zur Anmeldung leiten
      if (e && e.code === 'email_taken') { zeigeVorhanden(mail); return; }
      // Konto da, aber noch nicht bestätigt: Der Server hat den Link neu geschickt
      if (e && e.code === 'email_pending') { nachRegistrierung(mail, { schonRegistriert: true }); return; }
      throw e;
    }
    nachRegistrierung(mail);
  },
});

function nachRegistrierung(mail, opts) {
  registriertMail = mail;
  passwort.value = '';
  passwort2.value = '';
  staerke();
  zeigePostfach(mail, opts);
}
