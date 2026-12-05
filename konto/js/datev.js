// Konto-Seite „DATEV-Daten“ (konto/datev.html): Berater- und Mandantennummer, selten Geändertes unter
// „Weitere Optionen“. Früher ein Pop-up auf export.html, jetzt eine eigene Seite wie alle Formulare:
// Kopf mit Zurück zum Export, Formular in einer Spalte, Speichern unten (am Handy fest über der Tab-Leiste).
// Gleiche API und Prüfung wie vorher (export-logik.js). Ausgabe ins DOM nur über textContent (strenge CSP).
// Rolle accountant: alles sichtbar, Berater- und Mandantennummer darf er selbst eintragen (PUT /api/datev/nummern),
// alle anderen Felder bleiben gesperrt.
import { api } from './api.js';
import { fehlerArt, fehlerText, nurLesen } from './rechnungen-logik.js';
import {
  PFADE, SEITEN, EXPORT_NACH_SPEICHERN, mapEinstellungen, einstellungenKoerper, nummernKoerper, pruefeNummern, nurZiffern, feldAusAdresse,
} from './export-logik.js';
import { tippsAktivieren } from './rechnungen-tipp.js';
import { baueNavigation } from './navigation.js';
import { zeigeFehler, freundlicherFehler, nurLesenHinweisAutomatisch } from './zustaende.js';

const $ = (id) => document.getElementById(id);
const NUMMERN = ['beraternummer', 'mandantennummer'];
const zustand = { einstellungen: null, nurLesen: false };

function zurAnmeldung() {
  location.replace(`/konto/anmelden.html?weiter=${SEITEN.datev}`);
}

/** Die Seite gehört zum Bereich „Export“: dort in der Navigation markieren (Seitenleiste, Blatt, Tab „Mehr“). */
function exportAlsAktiv() {
  const teile = baueNavigation();
  for (const a of teile.nav.querySelectorAll('a[data-bereich="export"]')) a.setAttribute('aria-current', 'page');
  teile.mehr?.classList.add('ist-aktiv');
  if (teile.fab) teile.fab.hidden = true;
}

function fuelleFormular(e) {
  $('beraternummer').value = e.beraternummer;
  $('mandantennummer').value = e.mandantennummer;
  for (const r of document.querySelectorAll('input[name="kontenrahmen"]')) r.checked = r.value === e.kontenrahmen;
  for (const r of document.querySelectorAll('input[name="debitoren"]')) r.checked = r.value === e.debitoren;
  $('zahlungen').checked = e.zahlungen;
  // Weitere Optionen nur offen, wenn dort schon etwas anders als üblich steht
  $('ein-form').querySelector('.x-mehr').open = e.kontenrahmen !== 'SKR03' || e.debitoren !== 'sammelkonto' || e.zahlungen;
}

async function speichern(ev) {
  ev.preventDefault();
  const f = $('ein-fehler');
  f.hidden = true;
  const werte = {
    beraternummer: $('beraternummer').value,
    mandantennummer: $('mandantennummer').value,
    kontenrahmen: document.querySelector('input[name="kontenrahmen"]:checked')?.value,
    debitoren: document.querySelector('input[name="debitoren"]:checked')?.value,
    zahlungen: $('zahlungen').checked,
  };
  const fehler = pruefeNummern(werte);
  for (const id of NUMMERN) $(id).setAttribute('aria-invalid', fehler[id] ? 'true' : 'false');
  const erster = Object.keys(fehler)[0];
  if (erster) {
    f.textContent = fehler[erster];
    f.hidden = false;
    $(erster).focus();
    return;
  }
  const knopf = $('ein-knopf');
  knopf.disabled = true;
  knopf.setAttribute('aria-busy', 'true');
  $('ein-status').textContent = '';
  try {
    // Steuerberater: nur die zwei Nummern (eigene Route), sonst alle Einstellungen
    if (zustand.nurLesen) await api('PUT', PFADE.nummern, nummernKoerper(werte));
    else await api('PUT', PFADE.einstellungen, einstellungenKoerper(zustand.einstellungen?.roh, werte));
    // Zurück zum Export, dort erscheint „Gespeichert.“ (replace: Zurück im Browser führt nicht ins Formular)
    location.replace(EXPORT_NACH_SPEICHERN);
  } catch (err) {
    knopf.disabled = false;
    knopf.removeAttribute('aria-busy');
    const a = fehlerArt(err);
    if (a === 'abgemeldet') { zurAnmeldung(); return; }
    f.textContent = a === 'plan' && err?.message ? err.message : freundlicherFehler(err, fehlerText(err));
    f.hidden = false;
  }
}

for (const id of NUMMERN) {
  $(id).addEventListener('input', () => {
    const sauber = nurZiffern($(id).value).replace(/\D/g, '');
    if (sauber !== $(id).value) $(id).value = sauber;
    $(id).removeAttribute('aria-invalid');
    $('ein-status').textContent = '';
  });
}
$('ein-form').addEventListener('submit', speichern);

async function start() {
  exportAlsAktiv();
  tippsAktivieren();
  let ich;
  try {
    ich = await api('GET', PFADE.ich);
  } catch (err) {
    if (fehlerArt(err) === 'abgemeldet') { zurAnmeldung(); return; }
    $('laden').hidden = true;
    $('inhalt').removeAttribute('aria-busy');
    zeigeFehler($('fehler'), { text: freundlicherFehler(err, 'Dein Konto konnte gerade nicht geladen werden.'), nochmal: () => location.reload() });
    return;
  }
  if (!ich?.user) { zurAnmeldung(); return; }
  $('email').textContent = ich.user.email ?? '';
  zustand.nurLesen = nurLesen(ich) || document.documentElement.dataset.rolle === 'accountant';
  nurLesenHinweisAutomatisch();

  let e;
  try {
    e = mapEinstellungen(await api('GET', PFADE.einstellungen));
  } catch (err) {
    const a = fehlerArt(err);
    if (a === 'abgemeldet') { zurAnmeldung(); return; }
    $('laden').hidden = true;
    $('inhalt').removeAttribute('aria-busy');
    // Ohne Pro: die Export-Seite zeigt den Hinweis auf Saldwell Pro
    if (a === 'plan') { location.replace(SEITEN.export); return; }
    zeigeFehler($('fehler'), { text: freundlicherFehler(err, 'Die DATEV-Daten konnten gerade nicht geladen werden.'), nochmal: () => location.reload() });
    return;
  }
  zustand.einstellungen = e;
  fuelleFormular(e);
  // Steuerberater: nur die Nummern sind offen, der Rest bleibt gesperrt
  for (const feld of $('ein-form').querySelectorAll('input')) feld.disabled = zustand.nurLesen && !NUMMERN.includes(feld.id);
  $('ein-lesen').hidden = !zustand.nurLesen;
  $('ein-unter').hidden = zustand.nurLesen;
  $('laden').hidden = true;
  $('ein-form').hidden = false;
  $('inhalt').removeAttribute('aria-busy');

  // Vom Export geschickt, weil eine Nummer fehlt: dieses Feld markieren und in den Fokus
  const feld = feldAusAdresse(location.search);
  if (feld && !$(feld).value.trim()) {
    $(feld).setAttribute('aria-invalid', 'true');
    $(feld).focus();
  }
}

start();
