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
beimAbsenden(document.getElementById('formular-neu'), document.getElementById('meldung-neu'), {
  ladeText: 'Wird geschickt …',
  felder: { invalid_email: email },
  pruefen() {
    const ok = siehtAusWieEmail(email.value.trim());
    markiere(email, !ok, 'Bitte gib eine gültige E-Mail-Adresse ein.');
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
    felder: { weak_password: passwort, common_password: passwort },
    pruefen() {
      const laenge = [...passwort.value].length;
      const ok = laenge >= PASSWORT_MIN && laenge <= PASSWORT_MAX;
      const gleichOk = gleich();
      const zuBekannt = ok && passwortZuBekannt(passwort.value);
      // Jeder Fehler steht an seinem Feld (Untitled UI), wiederholungBinden markiert passwort2 selbst
      markiere(passwort, !ok || zuBekannt, laenge > PASSWORT_MAX
        ? `Dein Passwort darf höchstens ${PASSWORT_MAX} Zeichen haben.`
        : zuBekannt ? TEXT_ZU_BEKANNT : `Dein Passwort braucht mindestens ${PASSWORT_MIN} Zeichen.`);
      return !ok || zuBekannt || !gleichOk ? 'Bitte prüf die markierten Felder.' : '';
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
