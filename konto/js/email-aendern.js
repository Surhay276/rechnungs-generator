// Ganzseite „E-Mail ändern“ (konto/email-aendern.html): neue Adresse und aktuelles Passwort.
// POST /api/konto/email schickt einen Link an die neue Adresse; erst dessen Klick tauscht die E-Mail
// (konto/email-bestaetigen.html). Fehler stehen am passenden Feld.
import { api } from './api.js';
import { beimAbsenden, allePasswortUmschalter, zeigeAnsicht } from './formular.js';
import { KONTO_PFADE, pruefeEmailAenderung, emailFehler } from './kontodaten-logik.js';
import { ladeSeite, zurAnmeldung, feldFehler, leereFehler, zeigeFehlerListe } from './kontodaten-seite.js';

const $ = (id) => document.getElementById(id);
const form = $('formular');
const meldung = $('meldung');
const felder = { email: $('email-neu'), passwort: $('passwort') };
let aktuell = '';

for (const f of Object.values(felder)) f.addEventListener('input', () => feldFehler(f, ''));
allePasswortUmschalter();

// Eigene Prüfung vor dem Absenden; beimAbsenden zeigt dann nur noch allgemeine Fehler oben
form.addEventListener('submit', (e) => {
  leereFehler(Object.values(felder), meldung);
  const fehler = pruefeEmailAenderung({ email: felder.email.value, passwort: felder.passwort.value, aktuell });
  if (fehler.length) {
    e.stopImmediatePropagation();
    e.preventDefault();
    zeigeFehlerListe(fehler, felder, meldung);
  }
});

beimAbsenden(form, meldung, {
  ladeText: 'Wird gesendet …',
  async senden() {
    const email = felder.email.value.trim();
    let antwort;
    try {
      antwort = await api('POST', KONTO_PFADE.email, { email, passwort: felder.passwort.value });
    } catch (err) {
      if (err.status === 401 && err.code === 'auth_required') { zurAnmeldung(); return; }
      const f = emailFehler(err);
      if (f.feld) {
        // erst nach dem Entsperren (finally in beimAbsenden), sonst geht der Fokus ins Leere
        setTimeout(() => zeigeFehlerListe([f], felder, meldung));
        if (f.feld === 'passwort') felder.passwort.value = '';
        return;
      }
      throw err;
    }
    felder.passwort.value = '';
    $('erfolg-email').textContent = antwort?.emailAusstehend || email;
    zeigeAnsicht($('ansicht-formular'), $('ansicht-erfolg'));
  },
});

ladeSeite().then((user) => {
  if (!user) return;
  aktuell = user.email ?? '';
  $('aktuelle-email').textContent = aktuell;
  felder.email.focus();
});
