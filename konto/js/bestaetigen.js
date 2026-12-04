// E-Mail bestätigen: Token aus #token=…, sofort aus der Adresse entfernen, dann an den Server schicken.
import { api } from './api.js';
import { tokenAusHash, fehlerText, zeigeAnsicht } from './formular.js';

const laden = document.getElementById('ansicht-laden');
const erfolg = document.getElementById('ansicht-erfolg');
const fehler = document.getElementById('ansicht-fehler');
const fehlerTextEl = document.getElementById('fehler-text');

const token = tokenAusHash();

async function bestaetigen() {
  if (!token) {
    fehlerTextEl.textContent = 'In diesem Link fehlt etwas. Öffne bitte den Link aus der E-Mail noch einmal.';
    zeigeAnsicht(laden, fehler);
    return;
  }
  try {
    await api('POST', '/api/konto/bestaetigen', { token });
    zeigeAnsicht(laden, erfolg);
  } catch (e) {
    fehlerTextEl.textContent = e.code === 'invalid_token'
      ? 'Der Link ist ungültig, abgelaufen oder wurde schon benutzt.'
      : fehlerText(e);
    zeigeAnsicht(laden, fehler);
  }
}

bestaetigen();
