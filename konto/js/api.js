// Kleiner Wrapper um fetch für die Server-API (gleicher Ursprung, Sitzung per HttpOnly-Cookie).
// Antworten sind JSON; Fehler kommen als { error, status, code, ...extra } und werden zu ApiFehler.

export class ApiFehler extends Error {
  /**
   * @param {string} message Meldung vom Server (oder eigene)
   * @param {number} status HTTP-Status, 0 bei Netzwerkfehler
   * @param {string} code Fehlercode, z. B. 'login_failed', 'network'
   * @param {object|null} daten ganzer Antwortkörper (z. B. { aktuell } bei conflict)
   */
  constructor(message, status, code, daten = null) {
    super(message);
    this.name = 'ApiFehler';
    this.status = status;
    this.code = code;
    this.daten = daten;
  }
}

/**
 * Ruft die API auf und liefert den JSON-Körper (oder null bei leerer Antwort).
 * @param {string} methode 'GET', 'POST', 'PUT', 'DELETE' …
 * @param {string} pfad z. B. '/api/konto/ich'
 * @param {unknown} [body] wird als JSON gesendet; bei csv:true als Text (text/csv)
 * @param {{ csv?: boolean }} [optionen]
 */
export async function api(methode, pfad, body, { csv = false } = {}) {
  const headers = { Accept: 'application/json' };
  const init = { method: methode, credentials: 'same-origin', headers, cache: 'no-store' };
  if (body !== undefined) {
    if (csv) {
      headers['Content-Type'] = 'text/csv; charset=utf-8';
      init.body = body;
    } else {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
  }

  let antwort;
  try {
    antwort = await fetch(pfad, init);
  } catch {
    throw new ApiFehler('Keine Verbindung zum Server.', 0, 'network');
  }

  let daten = null;
  const text = await antwort.text().catch(() => '');
  if (text) {
    try { daten = JSON.parse(text); } catch { daten = null; }
  }

  if (!antwort.ok) {
    const code = (daten && typeof daten.code === 'string' && daten.code) || `http_${antwort.status}`;
    const meldung = (daten && typeof daten.error === 'string' && daten.error) || `Fehler ${antwort.status}`;
    throw new ApiFehler(meldung, antwort.status, code, daten);
  }
  return daten;
}
