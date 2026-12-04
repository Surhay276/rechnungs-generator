// Neues Passwort: Token aus #token=…, sofort aus der Adresse entfernen, dann neues Passwort setzen.
import { api } from './api.js';
import {
  beimAbsenden, allePasswortUmschalter, markiere, passwortHinweis, tokenAusHash, zeigeAnsicht,
  PASSWORT_MIN, PASSWORT_MAX,
} from './formular.js';

const formAnsicht = document.getElementById('ansicht-formular');
const fehlerAnsicht = document.getElementById('ansicht-fehler');
const form = document.getElementById('formular');
const meldung = document.getElementById('meldung');
const passwort = document.getElementById('passwort');

const token = tokenAusHash();

if (!token) {
  zeigeAnsicht(formAnsicht, fehlerAnsicht);
} else {
  allePasswortUmschalter();
  passwortHinweis(passwort, document.getElementById('passwort-hinweis'));

  beimAbsenden(form, meldung, {
    ladeText: 'Wird gespeichert …',
    pruefen() {
      const laenge = [...passwort.value].length;
      const ok = laenge >= PASSWORT_MIN && laenge <= PASSWORT_MAX;
      markiere(passwort, !ok);
      if (laenge < PASSWORT_MIN) return `Dein Passwort braucht mindestens ${PASSWORT_MIN} Zeichen.`;
      if (laenge > PASSWORT_MAX) return `Dein Passwort darf höchstens ${PASSWORT_MAX} Zeichen haben.`;
      return '';
    },
    async senden() {
      try {
        await api('POST', '/api/konto/passwort-neu', { token, passwort: passwort.value });
      } catch (e) {
        // Abgelaufener oder benutzter Link: Formular hilft nicht mehr, neuen Link anbieten
        if (e.code === 'invalid_token') { zeigeAnsicht(formAnsicht, fehlerAnsicht); return; }
        throw e;
      }
      passwort.value = '';
      zeigeAnsicht(formAnsicht, document.getElementById('ansicht-erfolg'));
    },
  });
}
