// „Das war ich nicht“ (konto/email-zurueck.html, Link aus der Hinweis-Mail an die alte Adresse nach einer
// E-Mail-Änderung). Token aus #token=…, sofort aus der Adresse entfernen. Erst nach einem Klick an den Server
// (POST /api/konto/email-zuruecksetzen), damit Link-Vorschauen von Mailprogrammen nichts auslösen.
// Der Server setzt die alte Adresse zurück, meldet alle Geräte ab und liefert einen frischen Reset-Token:
// weiter geht es direkt zu „Neues Passwort festlegen“.
import { api } from './api.js';
import { tokenAusHash, beimAbsenden, zeigeAnsicht } from './formular.js';

const $ = (id) => document.getElementById(id);
const frage = $('ansicht-frage');

const token = tokenAusHash();

function zeigeFehler(text) {
  if (text) $('fehler-text').textContent = text;
  zeigeAnsicht(frage, $('ansicht-fehler'));
}

if (!token) {
  zeigeFehler('In diesem Link fehlt etwas. Öffne bitte den Link aus der E-Mail noch einmal.');
} else {
  beimAbsenden($('formular'), $('meldung'), {
    ladeText: 'Wird zurückgesetzt …',
    async senden() {
      let antwort;
      try {
        antwort = await api('POST', '/api/konto/email-zuruecksetzen', { token });
      } catch (e) {
        if (e?.code === 'invalid_token') { zeigeFehler('Der Link ist ungültig, abgelaufen oder wurde schon benutzt.'); return; }
        if (e?.code === 'email_taken') { zeigeFehler(e.message); return; }
        throw e;
      }
      $('alte-email').textContent = antwort?.email ?? '';
      if (/^[A-Za-z0-9_-]{16,200}$/.test(antwort?.resetToken ?? '')) {
        $('weiter').href = `/konto/passwort-neu.html#token=${antwort.resetToken}`;
      }
      zeigeAnsicht(frage, $('ansicht-erfolg'));
    },
  });
}
