// Gemeinsames für die Ganzseiten „E-Mail ändern“ und „Passwort ändern“: Konto laden (Skelett bis dahin),
// Rücksprungziel aus ?zurueck=, Fehler am Feld anzeigen. Ausgabe ins DOM nur über textContent.
import { ich } from './navigation.js';
import { sicheresZiel, zeigeMeldung, leereMeldung } from './formular.js';
import { zeigeFehler as zeigeFehlerBox } from './zustaende.js';
import { einblenden } from './bewegung.js';
import { KONTO_PFADE } from './kontodaten-logik.js';
import './ikonen.js'; // setzt die Symbol-Platzhalter der Seite ein

const $ = (id) => document.getElementById(id);

/** Rücksprungziel aus ?zurueck= (nur eigene Pfade), sonst Einstellungen, Reiter Konto. */
export function zurueckZiel(suche = location.search) {
  const ziel = sicheresZiel(new URLSearchParams(suche).get('zurueck'), KONTO_PFADE.einstellungen);
  return ziel.startsWith(location.pathname) ? KONTO_PFADE.einstellungen : ziel;
}

export function zurAnmeldung() {
  location.replace(`/konto/anmelden.html?weiter=${encodeURIComponent(location.pathname)}`);
}

/**
 * Lädt das Konto (GET /api/konto/ich über ich()), setzt die Zurück-Links und zeigt danach das Formular.
 * @returns {Promise<object|null>} user oder null (Fehler oder nicht angemeldet)
 */
export async function ladeSeite() {
  const ziel = zurueckZiel();
  for (const id of ['zurueck', 'abbrechen', 'fertig']) if ($(id)) $(id).href = ziel;
  let daten;
  try {
    daten = await ich();
  } catch (err) {
    if (err.status === 401) { zurAnmeldung(); return null; }
    $('laden').hidden = true;
    $('inhalt').removeAttribute('aria-busy');
    zeigeFehlerBox($('fehler'), { text: 'Das hat nicht geklappt. Versuch es bitte gleich noch einmal.', nochmal: () => location.reload() });
    return null;
  }
  $('laden').hidden = true;
  $('inhalt').removeAttribute('aria-busy');
  $('ansicht-formular').hidden = false;
  einblenden($('ansicht-formular'));
  return daten?.user ?? {};
}

/** Fehlertext unter einem Feld (leer = weg) und aria-invalid passend setzen. */
export function feldFehler(feld, text) {
  const hinweis = $(`${feld.id}-fehler`);
  if (hinweis) hinweis.textContent = text ?? '';
  if (text) feld.setAttribute('aria-invalid', 'true');
  else feld.removeAttribute('aria-invalid');
}

/** Alle Feldfehler und die Meldung leeren. */
export function leereFehler(felder, meldung) {
  for (const f of felder) feldFehler(f, '');
  leereMeldung(meldung);
}

/**
 * Zeigt Prüf- oder API-Fehler: am Feld, falls zugeordnet, sonst als Meldung über dem Formular.
 * Der Fokus geht auf das erste fehlerhafte Feld.
 * @param {Array<{ feld: string|null, text: string }>} fehler
 * @param {Record<string, HTMLInputElement>} felder
 */
export function zeigeFehlerListe(fehler, felder, meldung) {
  let erstes = null;
  for (const { feld, text } of fehler) {
    const el = feld ? felder[feld] : null;
    if (el) { feldFehler(el, text); erstes ??= el; }
    else zeigeMeldung(meldung, text, 'fehler');
  }
  erstes?.focus();
}
