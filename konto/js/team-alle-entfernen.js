// Konto löschen ist blockiert, solange in eigenen Firmen noch andere Personen arbeiten (Löschplan modus
// 'blockiert', server/datenschutz/daten.js). Hier geht das in einem Schritt mit Rückfrage: alle Personen
// außer dir entfernen und offene Einladungen zurückziehen (POST /api/team/alle-entfernen, server/team/index.js).
// Danach lädt die Seite neu, der Löschplan ist dann frei. Ausgabe ins DOM nur über textContent (strenge CSP).
import { api } from './api.js';
import { zurAnmeldung } from './anmelde-weg.js';
import { blockierteFirmen, alleEntfernenText } from './team-logik.js';

const $ = (id) => document.getElementById(id);
const knopf = $('alle-entfernen-knopf');
const dlg = $('dlg-alle-entfernen');
let firmen = [];

function fehler(text) {
  $('alle-fehler').textContent = text ?? '';
  $('alle-fehler').hidden = !text;
}

async function oeffne() {
  fehler('');
  knopf.disabled = true;
  try {
    firmen = blockierteFirmen(await api('GET', '/api/konto/loeschen'));
  } catch (err) {
    knopf.disabled = false;
    if (err?.status === 401) { zurAnmeldung(); return; }
    return;
  }
  knopf.disabled = false;
  if (!firmen.length) { location.reload(); return; }
  $('alle-text').textContent = alleEntfernenText(firmen);
  $('alle-liste').replaceChildren(...firmen.map((f) => {
    const li = document.createElement('li');
    li.textContent = `${f.name}: ${f.mitglieder === 1 ? '1 Person' : `${f.mitglieder} Personen`}`;
    return li;
  }));
  if (!dlg.open) dlg.showModal();
  $('alle-knopf').focus();
}

async function bestaetige(e) {
  e.preventDefault();
  const los = $('alle-knopf');
  los.disabled = true;
  los.setAttribute('aria-busy', 'true');
  fehler('');
  try {
    await api('POST', '/api/team/alle-entfernen', { firmen: firmen.map((f) => f.id) });
    location.reload();
  } catch (err) {
    if (err?.status === 401) { zurAnmeldung(); return; }
    fehler(err?.status && err.status < 500 && err.message ? err.message : 'Das hat nicht geklappt. Versuch es gleich noch einmal.');
    los.disabled = false;
    los.removeAttribute('aria-busy');
  }
}

if (knopf && dlg) {
  knopf.addEventListener('click', oeffne);
  $('alle-form').addEventListener('submit', bestaetige);
  for (const k of dlg.querySelectorAll('[data-schliessen]')) k.addEventListener('click', () => dlg.close());
}
