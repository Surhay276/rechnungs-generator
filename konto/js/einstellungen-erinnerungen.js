// Reiter „Erinnerungen“ der Seite Einstellungen: Zahlungserinnerungen (Plus) und Mahnungen (Pro).
// Stand früher als Karte auf der Seite Rechnungen; dort steht jetzt nur noch eine kurze Zeile mit Link.
// Erinnerungen: ein Schalter und ein Rhythmus statt drei Zahlenfelder (eigene Werte bleiben möglich).
// Mahnungen: ein Schalter, Stufen und Gebühren eingeklappt. Gespeichert wird zentral für die ganze
// Seite (einstellungen-sammeln.js), zusammen mit den anderen Reitern.
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api } from './api.js';
import { registriere, aktualisiere as aktualisiereLeiste, meldeStatus } from './einstellungen-sammeln.js';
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
import { markiere, feldfehlerLoeschenBeimTippen } from './formular.js';

const $ = (id) => document.getElementById(id);
const form = $('form-erinnerungen');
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

const istGeaendert = () => gespeicherterStand !== null && stand() !== gespeicherterStand;

function aktualisiereKnoepfe() {
  form.classList.toggle('ist-geaendert', istGeaendert());
  aktualisiereLeiste();
}

function fuelleAlles() {
  if (zustand.er && zustand.erlaubtEr) fuelleErinnerungen(zustand.er);
  if (zustand.me && zustand.erlaubtMe) fuelleMahnungen(zustand.me);
  for (const f of form.querySelectorAll('[aria-invalid]')) markiere(f, false);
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
feldfehlerLoeschenBeimTippen(form);

/** Eingaben prüfen und die Aufträge (PUT) bauen: { auftraege } oder { fehler, feld }. */
function auftraege() {
  const liste = [];
  if (zustand.erlaubtEr) {
    const er = leseErinnerungen();
    if (er.fehler) return er;
    liste.push(['er', R_PFADE.einstellungen, erinnerungenKoerper(er.werte)]);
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
    if (me.fehler) { $('me-mehr').open = true; return { fehler: me.fehler, feld: $(`me-${me.feld}`) }; }
    liste.push(['me', M_PFADE.einstellungen, mahnungenKoerper(me.werte)]);
  }
  return { auftraege: liste };
}

// ---------- Zentral speichern (einstellungen-sammeln.js) ----------
registriere({
  geaendert: () => (istGeaendert() ? ['erinnerungen'] : []),
  pruefe() {
    for (const f of form.querySelectorAll('[aria-invalid]')) markiere(f, false);
    const r = auftraege();
    if (!r.fehler) return null;
    // Text direkt unter dem Feld (Untitled UI), die Leiste unten bittet nur ums Prüfen (wie Firma und Konto)
    if (r.feld) { markiere(r.feld, true, r.fehler); return { bereich: 'erinnerungen', feld: r.feld }; }
    return { bereich: 'erinnerungen', feld: null, text: r.fehler };
  },
  async speichere() {
    const r = auftraege();
    if (r.fehler) throw new Error(r.fehler);
    for (const [art, pfad, koerper] of r.auftraege) {
      const antwort = await api('PUT', pfad, koerper);
      if (art === 'er') zustand.er = antwort?.erinnerungen ? mapErinnerungen(antwort) : { ...zustand.er, ...koerper.erinnerungen };
      else zustand.me = antwort ? mapMahnungen(antwort) : { ...zustand.me, ...koerper.mahnungen };
    }
    fuelleAlles();
  },
  verwerfe: fuelleAlles,
  fehlerText,
});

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
  if (andererFehler) meldeStatus('Die Einstellungen konnten nicht geladen werden. Lade die Seite bitte neu.');
  fuelleAlles();
}

tippsAktivieren();
lade();
