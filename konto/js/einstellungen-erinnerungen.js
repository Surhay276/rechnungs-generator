// Reiter „Erinnerungen“ der Seite Einstellungen: Zahlungserinnerungen (Plus) und Mahnungen (Pro).
// Stand früher als Karte auf der Seite Rechnungen; dort steht jetzt nur noch eine kurze Zeile mit Link.
// Erinnerungen: ein Schalter und ein Rhythmus statt drei Zahlenfelder (eigene Werte bleiben möglich).
// Mahnungen: ein Schalter, Stufen und Gebühren eingeklappt. Gespeichert wird mit einem Knopf.
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api } from './api.js';
import { bestaetige } from './bewegung.js';
import { tippsAktivieren } from './rechnungen-tipp.js';
import {
  PFADE as R_PFADE, mapEinstellungen as mapErinnerungen, einstellungenKoerper as erinnerungenKoerper,
  EINSTELLUNG_GRENZEN, fehlerArt, upgradeUrl, fehlerText,
} from './rechnungen-logik.js';
import {
  PFADE as M_PFADE, mapEinstellungen as mapMahnungen, einstellungenKoerper as mahnungenKoerper,
  pruefeEinstellungen as pruefeMahnungen, gebuehrAlsEingabe, einstellungenKurz,
} from './mahnung-logik.js';
import { RHYTHMEN, rhythmusVon, rhythmusWerte, eigenerText } from './erinnerungen-logik.js';

const $ = (id) => document.getElementById(id);
const form = $('form-erinnerungen');
const status = $('status-erinnerungen');
const zustand = { er: null, me: null, erlaubtEr: false, erlaubtMe: false };

const ER_FELDER = { 'er-erste': 'tageNachFaelligkeit', 'er-abstand': 'abstandTage', 'er-max': 'maxAnzahl' };
const ME_FELDER = ['me-aktiv', 'me-zinsen', 'me-pauschale', 'me-kopie', 'me-ziel', ...[1, 2, 3].flatMap((i) => [`me-tage-${i}`, `me-gebuehr-${i}`])];

// ---------- Rhythmus ----------
const rhythmus = $('er-rhythmus');
rhythmus.append(...RHYTHMEN.map((r) => new Option(r.text, r.id)), new Option('Eigener Rhythmus', 'eigen'));

function zeigeErinnerungen() {
  const an = $('er-aktiv').checked;
  $('er-rhythmus-feld').hidden = !an;
  $('er-kopie-zeile').hidden = !an;
  $('er-eigen').hidden = !an || rhythmus.value !== 'eigen';
}

function zeigeMahnungen() {
  $('me-mehr').hidden = !$('me-aktiv').checked;
}

// ---------- Formular füllen und lesen ----------
function fuelleErinnerungen(e) {
  $('er-aktiv').checked = e.aktiv;
  for (const [id, k] of Object.entries(ER_FELDER)) $(id).value = String(e[k]);
  rhythmus.value = rhythmusVon(e);
  // Eigener Rhythmus aus früheren Einstellungen: als Satz im Menü, damit man sieht, was gilt
  rhythmus.querySelector('option[value="eigen"]').textContent = rhythmus.value === 'eigen' ? eigenerText(e) : 'Eigener Rhythmus';
  $('er-kopie').checked = e.kopieAnMich;
  zeigeErinnerungen();
}

function fuelleMahnungen(e) {
  $('me-aktiv').checked = e.aktiv;
  e.stufen.forEach((s, i) => {
    $(`me-tage-${i + 1}`).value = String(s.tage);
    $(`me-gebuehr-${i + 1}`).value = gebuehrAlsEingabe(s.gebuehrCents);
  });
  $('me-zinsen').checked = e.zinsen;
  $('me-pauschale').checked = e.pauschale;
  $('me-kopie').checked = e.kopieAnMich;
  $('me-ziel').value = String(e.zahlungszielTage);
  $('me-kurz').textContent = e.aktiv ? einstellungenKurz(e).replace(/^An: /, '') : '';
  zeigeMahnungen();
}

/** Formularstand als vergleichbarer Text (für „Speichern“ nur bei Änderungen). */
function stand() {
  const werte = [$('er-aktiv').checked, rhythmus.value, $('er-kopie').checked, ...Object.keys(ER_FELDER).map((id) => $(id).value)];
  for (const id of ME_FELDER) werte.push($(id).type === 'checkbox' ? $(id).checked : $(id).value);
  return JSON.stringify(werte);
}
let gespeicherterStand = null;

// Die Leiste Verwerfen/Speichern steht hinter dem Formular (Knöpfe mit form="…"), damit sie am Handy
// fest über der Tab-Leiste liegen kann: im Formular hielte die Container-Abfrage sie in der Karte fest.
function fussVon(form) { return form.nextElementSibling; }

function aktualisiereKnoepfe() {
  const anders = gespeicherterStand !== null && stand() !== gespeicherterStand;
  fussVon(form).querySelector('[data-speichern]').disabled = !anders;
  fussVon(form).querySelector('[data-verwerfen]').hidden = !anders;
  form.classList.toggle('ist-geaendert', anders);
}

function fuelleAlles() {
  if (zustand.er && zustand.erlaubtEr) fuelleErinnerungen(zustand.er);
  if (zustand.me && zustand.erlaubtMe) fuelleMahnungen(zustand.me);
  for (const f of form.querySelectorAll('[aria-invalid]')) f.removeAttribute('aria-invalid');
  gespeicherterStand = stand();
  aktualisiereKnoepfe();
}

/** Erinnerungen aus dem Formular: { werte } oder { fehler, feld }. */
function leseErinnerungen() {
  const werte = { aktiv: $('er-aktiv').checked, kopieAnMich: $('er-kopie').checked };
  const vorgabe = rhythmusWerte(rhythmus.value);
  if (vorgabe) return { werte: { ...werte, ...vorgabe } };
  for (const [id, k] of Object.entries(ER_FELDER)) {
    const g = EINSTELLUNG_GRENZEN[k];
    const roh = $(id).value.trim();
    const n = /^\d+$/.test(roh) ? Number(roh) : NaN;
    if (!(n >= g.min && n <= g.max)) return { fehler: `Bitte eine Zahl von ${g.min} bis ${g.max}.`, feld: $(id) };
    werte[k] = n;
  }
  return { werte };
}

// ---------- Ereignisse ----------
$('er-aktiv').addEventListener('change', zeigeErinnerungen);
rhythmus.addEventListener('change', () => {
  const vorgabe = rhythmusWerte(rhythmus.value);
  if (vorgabe) for (const [id, k] of Object.entries(ER_FELDER)) $(id).value = String(vorgabe[k]);
  zeigeErinnerungen();
});
$('me-aktiv').addEventListener('change', zeigeMahnungen);
form.addEventListener('input', aktualisiereKnoepfe);
form.addEventListener('change', aktualisiereKnoepfe);
fussVon(form).querySelector('[data-verwerfen]').addEventListener('click', fuelleAlles);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  for (const f of form.querySelectorAll('[aria-invalid]')) f.removeAttribute('aria-invalid');
  const auftraege = [];
  if (zustand.erlaubtEr) {
    const er = leseErinnerungen();
    if (er.fehler) return melde(er.fehler, er.feld);
    auftraege.push(['er', R_PFADE.einstellungen, erinnerungenKoerper(er.werte)]);
  }
  if (zustand.erlaubtMe) {
    const me = pruefeMahnungen({
      aktiv: $('me-aktiv').checked,
      stufen: [1, 2, 3].map((i) => ({ tage: $(`me-tage-${i}`).value, gebuehr: $(`me-gebuehr-${i}`).value })),
      zinsen: $('me-zinsen').checked,
      pauschale: $('me-pauschale').checked,
      zahlungsziel: $('me-ziel').value,
      kopieAnMich: $('me-kopie').checked,
      sprache: zustand.me?.sprache ?? 'de',
    });
    if (me.fehler) { $('me-mehr').open = true; return melde(me.fehler, $(`me-${me.feld}`)); }
    auftraege.push(['me', M_PFADE.einstellungen, mahnungenKoerper(me.werte)]);
  }
  const knopf = fussVon(form).querySelector('[data-speichern]');
  knopf.disabled = true;
  knopf.setAttribute('aria-busy', 'true');
  status.textContent = 'Speichert …';
  try {
    for (const [art, pfad, koerper] of auftraege) {
      const antwort = await api('PUT', pfad, koerper);
      if (art === 'er') zustand.er = antwort?.erinnerungen ? mapErinnerungen(antwort) : { ...zustand.er, ...koerper.erinnerungen };
      else zustand.me = antwort ? mapMahnungen(antwort) : { ...zustand.me, ...koerper.mahnungen };
    }
    status.textContent = '';
    fuelleAlles();
    bestaetige(status, 'Gespeichert');
  } catch (err) {
    if (fehlerArt(err) === 'abgemeldet') { zurAnmeldung(); return; }
    status.textContent = fehlerText(err);
    aktualisiereKnoepfe();
  } finally {
    knopf.removeAttribute('aria-busy');
  }
});

function melde(text, feld) {
  status.textContent = text;
  feld?.setAttribute('aria-invalid', 'true');
  feld?.focus();
}

function zurAnmeldung() {
  location.replace('/konto/anmelden.html?weiter=/konto/einstellungen.html%23erinnerungen');
}

function zeigePlan(praefix, err) {
  $(`${praefix}-plan`).hidden = false;
  if (err?.daten) $(`${praefix}-plan-link`).href = upgradeUrl(err.daten);
  $(`${praefix}-schalter-zeile`).hidden = true;
}

// ---------- Start ----------
async function lade() {
  const [er, me] = await Promise.allSettled([api('GET', R_PFADE.einstellungen), api('GET', M_PFADE.einstellungen)]);
  for (const r of [er, me]) if (r.status === 'rejected' && fehlerArt(r.reason) === 'abgemeldet') return; // einstellungen.js leitet um

  if (er.status === 'fulfilled') {
    zustand.er = mapErinnerungen(er.value);
    zustand.erlaubtEr = zustand.er.funktionen.erinnerungen;
  }
  if (!zustand.erlaubtEr) zeigePlan('er', er.reason);

  if (me.status === 'fulfilled') {
    zustand.me = mapMahnungen(me.value);
    zustand.erlaubtMe = zustand.me.erlaubt;
  }
  if (!zustand.erlaubtMe) { zeigePlan('me', me.reason); $('me-mehr').hidden = true; }

  const andererFehler = [er, me].find((r) => r.status === 'rejected' && fehlerArt(r.reason) !== 'plan');
  if (andererFehler) status.textContent = 'Die Einstellungen konnten nicht geladen werden. Lade die Seite bitte neu.';
  fuelleAlles();
}

tippsAktivieren();
lade();
