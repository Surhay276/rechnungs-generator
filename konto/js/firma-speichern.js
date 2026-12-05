// Speichert die Einstellungen der aktiven Firma (PUT /api/firma/einstellungen) mit optimistischer Sperre.
// Gemeinsam für die Einrichtung (willkommen.js) und die Seite Einstellungen (einstellungen-firma.js),
// damit beide gleich mit Konflikten und der Gratis-App in diesem Browser umgehen.
import { api, ApiFehler } from './api.js';
import { gespeicherteWahl, einstellungenInGast, vollstaendig } from './einrichtung-logik.js';
import { merkeEinstellungen } from './gast-uebernahme.js';

/**
 * Speichert die Einstellungen, die aendern(basis) liefert. Bei 409 (anderswo geändert):
 * aktuellen Stand holen, die Eingaben darauf anwenden und einmal neu versuchen.
 * Danach bekommt die Gratis-App in diesem Browser denselben Stand (sonst schriebe die
 * Cloud-Brücke Altes zurück) und merkt sich, dass beide gleich sind.
 * @param {{ basis: object, version: number, nutzer: string|null, aendern: (basis: object) => object }} p
 * @returns {Promise<{ settings: object, version: number }>}
 */
export async function speichereEinstellungen({ basis, version, nutzer, aendern }) {
  for (let versuch = 0; ; versuch++) {
    const settings = aendern(basis);
    try {
      const res = await api('PUT', '/api/firma/einstellungen', { settings, version });
      const neu = res?.settingsVersion ?? version + 1;
      if (gespeicherteWahl(localStorage) !== 'nein' && einstellungenInGast(localStorage, settings)) {
        merkeEinstellungen(localStorage, nutzer, settings, neu);
      }
      return { settings, version: neu };
    } catch (err) {
      if (!(err instanceof ApiFehler) || err.status !== 409 || versuch > 0) throw err;
      let aktuell = err.daten?.aktuell;
      if (!aktuell) {
        const firma = await api('GET', '/api/firma');
        aktuell = { settings: firma?.settings, version: firma?.settingsVersion };
      }
      basis = vollstaendig(aktuell.settings);
      version = aktuell.version ?? version;
    }
  }
}
