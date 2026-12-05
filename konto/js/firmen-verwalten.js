// Karte „Deine Firmen“ in Einstellungen > Konto: jede Firma einzeln bearbeiten, löschen (Inhaber)
// oder verlassen (Mitarbeit, Steuerberater). Daten kommen aus dem Lösch-Plan (GET /api/konto/loeschen),
// den einstellungen.js ohnehin lädt. Löschen: POST /api/konto/firmen/:id/loeschen mit Passwort.
// Bearbeiten: Firma aktiv setzen (falls nötig) und den Reiter „Firma“ öffnen.
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api } from './api.js';
import { ikon } from './ikonen.js';
import { firmenZeilen, firmaDialogText, fehlerText } from './einstellungen-logik.js';
import { einblendenFolge, bestaetige } from './bewegung.js';

const $ = (id) => document.getElementById(id);
const ZIEL_FIRMA = '/konto/einstellungen.html#firma';

let neuLaden = async () => {};
let aktuell = null;

function el(tag, klasse, text) {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text != null) e.textContent = text;
  return e;
}

function fehler(text) {
  const p = $('dlg-firma-fehler');
  p.textContent = text || '';
  p.hidden = !text;
}

async function bearbeiten(zeile, knopf) {
  if (zeile.aktiv) {
    // Gleiche Seite: Reiter wechseln (einstellungen-firma.js hört auf hashchange)
    location.hash = 'firma';
    scrollTo({ top: 0 });
    return;
  }
  knopf.disabled = true;
  knopf.setAttribute('aria-busy', 'true');
  try {
    await api('PUT', '/api/firmen/aktiv', { companyId: zeile.id });
    location.assign(ZIEL_FIRMA);
    location.reload();
  } catch (err) {
    knopf.disabled = false;
    knopf.removeAttribute('aria-busy');
    $('firmen-status').textContent = fehlerText(err);
  }
}

function oeffneDialog(zeile) {
  aktuell = zeile;
  const verlassen = zeile.aktion === 'verlassen';
  $('dlg-firma-titel').textContent = verlassen ? `${zeile.name} verlassen?` : `${zeile.name} löschen?`;
  $('dlg-firma-text').textContent = firmaDialogText(zeile);
  $('dlg-firma-knopf').textContent = verlassen ? 'Firma verlassen' : 'Firma löschen';
  $('dlg-firma-archiv').hidden = !zeile.archiv;
  $('firma-archiv-exportiert').checked = false;
  $('firma-passwort').value = '';
  fehler('');
  $('dlg-firma').showModal();
  $('firma-passwort').focus();
}

function zeile(z) {
  const li = el('li', 'ef-zeile');
  const links = el('div', 'ef-text');
  const kopf = el('div', 'ef-kopf');
  kopf.append(el('span', 'ef-name', z.name));
  if (z.aktiv) kopf.append(el('span', 'k-chip k-chip--aktiv', 'Aktiv'));
  links.append(kopf, el('span', 'e-unter', z.hinweis || z.rolleText));
  const aktionen = el('div', 'e-aktion ef-aktionen');
  if (z.bearbeiten) {
    const b = el('button', 'k-knopf k-knopf--zweit k-knopf--klein', 'Bearbeiten');
    b.type = 'button';
    b.setAttribute('aria-label', `${z.name} bearbeiten`);
    b.addEventListener('click', () => bearbeiten(z, b));
    aktionen.append(b);
  }
  if (z.aktion) {
    const verlassen = z.aktion === 'verlassen';
    const l = el('button', 'k-knopf k-knopf--zweit k-knopf--klein ef-gefahr');
    l.type = 'button';
    l.setAttribute('aria-label', `${z.name} ${verlassen ? 'verlassen' : 'löschen'}`);
    l.append(ikon(verlassen ? 'log-out' : 'trash', 'k-ikon'), el('span', null, verlassen ? 'Verlassen' : 'Löschen'));
    l.addEventListener('click', () => oeffneDialog(z));
    aktionen.append(l);
  }
  li.append(links, aktionen);
  return li;
}

/** Zeichnet die Karte neu. plan: Antwort von GET /api/konto/loeschen, aktivId: aktive Firma. */
export function zeigeFirmen(plan, aktivId) {
  const liste = $('firmen-liste');
  liste.replaceChildren(...firmenZeilen(plan, aktivId).map(zeile));
  einblendenFolge(liste);
}

/** Einmal beim Start: Dialog verdrahten. nachAenderung lädt Plan und Konto neu. */
export function richteFirmenEin({ nachAenderung }) {
  neuLaden = nachAenderung;
  const dlg = $('dlg-firma');
  for (const k of dlg.querySelectorAll('[data-schliessen]')) k.addEventListener('click', () => dlg.close());
  let aussen = false;
  dlg.addEventListener('pointerdown', (e) => { aussen = e.target === dlg; });
  dlg.addEventListener('click', (e) => { if (aussen && e.target === dlg) dlg.close(); aussen = false; });

  $('firma-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!aktuell) return;
    const passwort = $('firma-passwort').value;
    const archivExportiert = $('firma-archiv-exportiert').checked;
    if (!passwort) { fehler('Bitte gib dein Passwort ein.'); $('firma-passwort').focus(); return; }
    if (aktuell.archiv && !archivExportiert) { fehler('Bitte lade zuerst das Archiv herunter und bestätige das.'); return; }
    fehler('');
    const knopf = $('dlg-firma-knopf');
    knopf.disabled = true;
    knopf.setAttribute('aria-busy', 'true');
    try {
      const body = { passwort };
      if (aktuell.archiv) body.archivExportiert = true;
      await api('POST', `/api/konto/firmen/${encodeURIComponent(aktuell.id)}/loeschen`, body);
      const name = aktuell.name;
      const warAktiv = aktuell.aktiv;
      const verlassen = aktuell.aktion === 'verlassen';
      dlg.close();
      // Die aktive Firma ist weg: Seite mit der nächsten Firma neu laden
      if (warAktiv) { location.reload(); return; }
      await neuLaden();
      bestaetige($('firmen-status'), verlassen ? `${name} verlassen` : `${name} gelöscht`, { dauer: 4000 });
    } catch (err) {
      fehler(fehlerText(err));
      if (err.code === 'wrong_password') $('firma-passwort').select();
    } finally {
      knopf.disabled = false;
      knopf.removeAttribute('aria-busy');
    }
  });
}
