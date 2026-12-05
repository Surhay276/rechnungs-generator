// Neues Passwort: Token aus #token=…, sofort aus der Adresse entfernen, dann neues Passwort setzen.
// Mit Stärke-Anzeige und Feld „Neues Passwort wiederholen“. Link abgelaufen oder benutzt: gleich hier einen
// neuen anfordern (POST /api/konto/passwort-vergessen, Antwort immer gleich), statt zurück an den Anfang.
import { api } from './api.js';
import {
  beimAbsenden, allePasswortUmschalter, markiere, tokenAusHash, zeigeAnsicht, wiederholungBinden, siehtAusWieEmail,
  PASSWORT_MIN, PASSWORT_MAX,
} from './formular.js';
import { bindeStaerke, passwortZuBekannt, TEXT_ZU_BEKANNT } from './passwort-staerke.js';

const formAnsicht = document.getElementById('ansicht-formular');
const fehlerAnsicht = document.getElementById('ansicht-fehler');
const form = document.getElementById('formular');
const meldung = document.getElementById('meldung');
const passwort = document.getElementById('passwort');
const passwort2 = document.getElementById('passwort2');

const token = tokenAusHash();

// ---------- Neuen Link anfordern (Fehleransicht) ----------
const email = document.getElementById('email');
email.addEventListener('input', () => markiere(email, false));
beimAbsenden(document.getElementById('formular-neu'), document.getElementById('meldung-neu'), {
  ladeText: 'Wird geschickt …',
  pruefen() {
    const ok = siehtAusWieEmail(email.value.trim());
    markiere(email, !ok);
    return ok ? '' : 'Bitte gib eine gültige E-Mail-Adresse ein.';
  },
  async senden() {
    await api('POST', '/api/konto/passwort-vergessen', { email: email.value.trim() });
    document.getElementById('neu-status').textContent = 'Wenn es ein Konto zu dieser Adresse gibt, ist der Link schon unterwegs. Er gilt eine Stunde.';
  },
});

if (!token) {
  zeigeAnsicht(formAnsicht, fehlerAnsicht);
} else {
  allePasswortUmschalter();
  bindeStaerke(passwort, document.getElementById('passwort-staerke'));
  const gleich = wiederholungBinden(passwort, passwort2, document.getElementById('passwort2-hinweis'));

  beimAbsenden(form, meldung, {
    ladeText: 'Wird gespeichert …',
    pruefen() {
      const laenge = [...passwort.value].length;
      const ok = laenge >= PASSWORT_MIN && laenge <= PASSWORT_MAX;
      const gleichOk = gleich();
      markiere(passwort, !ok);
      if (laenge < PASSWORT_MIN) return `Dein Passwort braucht mindestens ${PASSWORT_MIN} Zeichen.`;
      if (laenge > PASSWORT_MAX) return `Dein Passwort darf höchstens ${PASSWORT_MAX} Zeichen haben.`;
      if (passwortZuBekannt(passwort.value)) { markiere(passwort, true); return TEXT_ZU_BEKANNT; }
      if (!gleichOk) return 'Die Passwörter stimmen nicht überein.';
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
      passwort2.value = '';
      zeigeAnsicht(formAnsicht, document.getElementById('ansicht-erfolg'));
    },
  });
}
