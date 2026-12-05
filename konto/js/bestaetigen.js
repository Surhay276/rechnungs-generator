// E-Mail bestätigen: Token aus #token=…, sofort aus der Adresse entfernen, dann an den Server schicken.
// Der Server legt keine Sitzung an: Nach dem Erfolg geht es zur Anmeldung (E-Mail vorbefüllt,
// ?bestaetigt=1, sicheres weiter aus dem Link). Nach kurzer Zeit automatisch, der Knopf bleibt.
import { api } from './api.js';
import { tokenAusHash, fehlerText, zeigeAnsicht, anmeldeAdresse } from './formular.js';

const laden = document.getElementById('ansicht-laden');
const erfolg = document.getElementById('ansicht-erfolg');
const fehler = document.getElementById('ansicht-fehler');
const fehlerTextEl = document.getElementById('fehler-text');

const AUTOMATISCH_MS = 2500;

// weiter vor dem Token lesen: tokenAusHash() entfernt das ganze Fragment aus der Adresse
const weiter = new URLSearchParams(location.hash.slice(1)).get('weiter') || '';
const token = tokenAusHash();

async function bestaetigen() {
  if (!token) {
    fehlerTextEl.textContent = 'In diesem Link fehlt etwas. Öffne bitte den Link aus der E-Mail noch einmal.';
    zeigeAnsicht(laden, fehler);
    return;
  }
  let antwort;
  try {
    antwort = await api('POST', '/api/konto/bestaetigen', { token });
  } catch (e) {
    fehlerTextEl.textContent = e.code === 'invalid_token'
      ? 'Der Link ist ungültig, abgelaufen oder wurde schon benutzt.'
      : fehlerText(e);
    zeigeAnsicht(laden, fehler);
    return;
  }
  // anmeldeAdresse prüft E-Mail und weiter (nur eigene Pfade)
  const ziel = anmeldeAdresse({ email: antwort?.email ?? '', weiter, bestaetigt: true });
  document.getElementById('erfolg-anmelden').href = ziel;
  zeigeAnsicht(laden, erfolg);
  setTimeout(() => location.replace(ziel), AUTOMATISCH_MS);
}

bestaetigen();
