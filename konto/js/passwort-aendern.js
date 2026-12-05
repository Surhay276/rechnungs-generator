// Ganzseite „Passwort ändern“ (konto/passwort-aendern.html): aktuelles Passwort, neues mit Stärke-Anzeige
// und Wiederholung. POST /api/konto/passwort meldet alle anderen Geräte ab; diese Sitzung bleibt.
import { api } from './api.js';
import { beimAbsenden, allePasswortUmschalter, zeigeMeldung } from './formular.js';
import { bindeStaerke } from './passwort-staerke.js';
import { pruefePasswortAenderung, passwortFehler, KONTO_PFADE } from './kontodaten-logik.js';
import { ladeSeite, zurAnmeldung, zurueckZiel, feldFehler, leereFehler, zeigeFehlerListe } from './kontodaten-seite.js';

const $ = (id) => document.getElementById(id);
const form = $('formular');
const meldung = $('meldung');
const felder = { aktuell: $('aktuell'), neu: $('neu'), wiederholen: $('wiederholen') };
let email = '';

for (const f of Object.values(felder)) f.addEventListener('input', () => feldFehler(f, ''));
// Wiederholung passt wieder: Fehler unter dem zweiten Feld weg, sobald beide gleich sind
felder.neu.addEventListener('input', () => {
  if (felder.wiederholen.value === felder.neu.value) feldFehler(felder.wiederholen, '');
});
allePasswortUmschalter();
bindeStaerke(felder.neu, $('neu-staerke'), { email: () => email });

form.addEventListener('submit', (e) => {
  leereFehler(Object.values(felder), meldung);
  const fehler = pruefePasswortAenderung({
    aktuell: felder.aktuell.value, neu: felder.neu.value, wiederholen: felder.wiederholen.value,
  });
  if (fehler.length) {
    e.stopImmediatePropagation();
    e.preventDefault();
    zeigeFehlerListe(fehler, felder, meldung);
  }
});

beimAbsenden(form, meldung, {
  ladeText: 'Wird gespeichert …',
  async senden() {
    try {
      await api('POST', KONTO_PFADE.passwort, { aktuell: felder.aktuell.value, neu: felder.neu.value });
    } catch (err) {
      if (err.status === 401 && err.code === 'auth_required') { zurAnmeldung(); return; }
      const f = passwortFehler(err);
      if (f.feld) {
        setTimeout(() => zeigeFehlerListe([f], felder, meldung)); // nach dem Entsperren
        if (f.feld === 'aktuell') felder.aktuell.value = '';
        return;
      }
      throw err;
    }
    for (const f of Object.values(felder)) f.value = '';
    // Meldung kurz zeigen, dann zurück (Formular bleibt gesperrt, damit niemand doppelt sendet)
    zeigeMeldung(meldung, 'Passwort geändert. Andere Geräte sind abgemeldet.', 'erfolg');
    setTimeout(() => { for (const el of form.elements) el.disabled = true; }); // nach dem Entsperren
    setTimeout(() => location.assign(zurueckZiel()), 1800);
  },
});

ladeSeite().then((user) => {
  if (!user) return;
  email = user.email ?? '';
  $('benutzer').value = email;
  felder.aktuell.focus();
});
