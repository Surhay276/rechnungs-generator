// Neue E-Mail bestätigen (konto/email-bestaetigen.html, Link aus der Mail an die neue Adresse):
// Token aus #token=…, sofort aus der Adresse entfernen, dann an den Server schicken. Ohne Anmeldung.
import { api } from './api.js';
import { tokenAusHash, fehlerText, zeigeAnsicht } from './formular.js';
import { KONTO_PFADE, bestaetigenFehlerText } from './kontodaten-logik.js';

const $ = (id) => document.getElementById(id);
const laden = $('ansicht-laden');

const token = tokenAusHash();

async function bestaetigen() {
  if (!token) {
    $('fehler-text').textContent = 'In diesem Link fehlt etwas. Öffne bitte den Link aus der E-Mail noch einmal.';
    zeigeAnsicht(laden, $('ansicht-fehler'));
    return;
  }
  try {
    const antwort = await api('POST', KONTO_PFADE.emailBestaetigen, { token });
    $('neue-email').textContent = antwort?.email ?? '';
    // Ohne Sitzung (z. B. Link auf dem Handy) leiten die Einstellungen selbst zur Anmeldung weiter
    zeigeAnsicht(laden, $('ansicht-erfolg'));
  } catch (e) {
    $('fehler-text').textContent = bestaetigenFehlerText(e) || fehlerText(e);
    zeigeAnsicht(laden, $('ansicht-fehler'));
  }
}

bestaetigen();
