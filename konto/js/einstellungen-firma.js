// Seite Einstellungen (konto/einstellungen.html): Reiter Firma, Rechnung und Konto.
// Firma und Rechnung bearbeiten dieselben Einstellungen wie früher das Seitenfenster der Gratis-App
// (GET /api/firma, PUT /api/firma/einstellungen). Angemeldet öffnet das Zahnrad der App diese Seite,
// damit es nur noch ein Einstellungsmenü gibt. Den Reiter Konto füllt einstellungen.js.
// Logik und Prüfung: einstellungen-firma-logik.js. Ausgabe ins DOM nur über textContent (strenge CSP).
import { api, ApiFehler } from './api.js';
import { ich } from './navigation.js';
import { bestaetige } from './bewegung.js';
import { vollstaendig } from './einrichtung-logik.js';
import { speichereEinstellungen } from './firma-speichern.js';
import { gliedereSteuernummer, beispielSteuernummer, markeNachGliedern } from '../../shared/steuernummer.js';
import { logoFeld } from './logo-feld.js';
import { erstelleFarbrad } from './farbrad.js';
import { istVorgabe, vorschauFarben, normalizeHex } from './farbrad-logik.js';
import {
  BEREICHE, FIRMA_TEXTFELDER, RECHNUNG_TEXTFELDER, LEGAL_FORMS, PRESET_COLORS, DEFAULT_COLOR,
  formularWerte, uebernimm, pruefeFirma, pruefeRechnung, nummerBeispiel, rechtsformFelder, zielAusAdresse, geaendert, lies,
  steuerfeldTexte,
} from './einstellungen-firma-logik.js';

const TEXTE = Object.freeze({
  pruefen: 'Bitte prüf die markierten Felder.',
  fehler: 'Speichern hat nicht geklappt. Versuch es bitte gleich noch einmal.',
  laden: 'Deine Einstellungen konnten nicht geladen werden. Lade die Seite bitte neu.',
  speichert: 'Speichert …',
});

const $ = (id) => document.getElementById(id);
const zustand = { settings: null, version: 0, nutzer: null, geladen: false };

// ---------- Reiter ----------
const reiter = [...document.querySelectorAll('.e-reiter-knopf')];
const darfSchreiben = () => document.documentElement.dataset.rolle !== 'accountant';

function zeigeBereich(name, { fokus = false } = {}) {
  if (!BEREICHE.includes(name)) name = 'firma';
  if (!darfSchreiben()) name = 'konto';
  for (const k of reiter) {
    const an = k.dataset.bereich === name;
    k.setAttribute('aria-selected', String(an));
    k.tabIndex = an ? 0 : -1;
    $(k.getAttribute('aria-controls')).hidden = !an;
    if (an && fokus) k.focus();
  }
}

for (const k of reiter) {
  k.addEventListener('click', () => {
    zeigeBereich(k.dataset.bereich);
    history.replaceState(null, '', `#${k.dataset.bereich}`);
  });
  // Pfeiltasten wie bei Reitern üblich (WAI-ARIA Tabs)
  k.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const sichtbar = reiter.filter((r) => r.offsetParent !== null);
    const i = sichtbar.indexOf(k);
    const ziel = e.key === 'Home' ? 0 : e.key === 'End' ? sichtbar.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + sichtbar.length) % sichtbar.length;
    sichtbar[ziel].click();
    sichtbar[ziel].focus();
  });
}

const start = zielAusAdresse(location.hash, location.search);
zeigeBereich(start.bereich);
if (location.hash === '#umzug-karte') $('umzug-karte').open = true;
addEventListener('hashchange', () => {
  zeigeBereich(zielAusAdresse(location.hash, '').bereich);
  if (location.hash === '#umzug-karte') $('umzug-karte').open = true;
});

// Steuerberater sehen nur den Reiter Konto (firmenwahl.js setzt die Rolle)
document.addEventListener('konto:firma', () => { if (!darfSchreiben()) zeigeBereich('konto'); });

// ---------- Formulare ----------
const formulare = {
  firma: { form: $('form-firma'), felder: FIRMA_TEXTFELDER, schalter: ['kleinunternehmer'], pruefe: pruefeFirma },
  rechnung: { form: $('form-rechnung'), felder: RECHNUNG_TEXTFELDER, schalter: ['zugferd', 'addressLookup'], pruefe: pruefeRechnung },
};
const entwurf = { logo: null, farbe: null, kopf: null }; // Rechnung: Werte ohne eigenes Textfeld

const eingabe = (form, pfad) => form.querySelector(`[data-setting="${pfad}"]`);
const schalter = (form, pfad) => form.querySelector(`[data-schalter="${pfad}"]`);

/** Aktuelle Eingaben eines Formulars als Pfad → Wert. */
function leseFormular(name) {
  const { form, felder, schalter: sch } = formulare[name];
  const werte = {};
  for (const f of felder) werte[f] = eingabe(form, f).value;
  for (const s of sch) werte[s] = schalter(form, s).checked;
  if (name === 'rechnung') {
    werte['company.logo'] = entwurf.logo ?? '';
    werte['design.color'] = entwurf.farbe ?? DEFAULT_COLOR;
    werte['design.head'] = entwurf.kopf ?? 'filled';
  }
  return werte;
}

/** Gespeicherter Stand eines Formulars, im selben Format wie leseFormular. */
function gespeichert(name) {
  const { felder, schalter: sch } = formulare[name];
  const s = zustand.settings;
  const werte = formularWerte(s, felder);
  for (const p of sch) werte[p] = lies(vollMitStandard(), p) !== false;
  if (name === 'rechnung') {
    werte['company.logo'] = s?.company?.logo ?? '';
    werte['design.color'] = s?.design?.color ?? DEFAULT_COLOR;
    werte['design.head'] = s?.design?.head === 'light' ? 'light' : 'filled';
  }
  return werte;
}

const vollMitStandard = () => uebernimm(zustand.settings, {});

function fuelle(name) {
  const { form, felder, schalter: sch } = formulare[name];
  const werte = gespeichert(name);
  for (const f of felder) eingabe(form, f).value = werte[f] ?? '';
  for (const s of sch) schalter(form, s).checked = Boolean(werte[s]);
  if (name === 'firma') { zeigeRechtsform(); zeigeSteuer(); }
  if (name === 'rechnung') {
    entwurf.logo = werte['company.logo'];
    entwurf.farbe = werte['design.color'];
    entwurf.kopf = werte['design.head'];
    zeigeLogo();
    zeigeFarben();
    zeigeKopf();
    zeigeNummer();
  }
  markiere(name, []);
  aktualisiereKnoepfe(name);
}

// Die Leiste Verwerfen/Speichern steht hinter dem Formular (Knöpfe mit form="…"), damit sie am Handy
// fest über der Tab-Leiste liegen kann: im Formular hielte die Container-Abfrage sie in der Karte fest.
function fussVon(form) { return form.nextElementSibling; }

function aktualisiereKnoepfe(name) {
  const { form } = formulare[name];
  const anders = zustand.geladen && geaendert(leseFormular(name), gespeichert(name));
  fussVon(form).querySelector('[data-speichern]').disabled = !anders;
  fussVon(form).querySelector('[data-verwerfen]').hidden = !anders;
  form.classList.toggle('ist-geaendert', anders);
  if (name === 'rechnung') zeigeVorschau(); // Logo, Farbe und Kopf in der Mini-Vorschau
}

/** Fehler an den Feldern zeigen; erstes fehlerhaftes Feld bekommt den Fokus. */
function markiere(name, fehler, { fokus = false } = {}) {
  const { form } = formulare[name];
  const nachFeld = new Map(fehler.map((f) => [f.feld, f.text]));
  for (const box of form.querySelectorAll('[data-feld]')) {
    const text = nachFeld.get(box.dataset.feld) ?? '';
    const feld = box.querySelector('[data-setting]');
    feld?.setAttribute('aria-invalid', String(Boolean(text)));
    const hinweis = box.querySelector('.k-feld-hinweis');
    if (hinweis) hinweis.textContent = text;
  }
  if (fokus && fehler.length) {
    const erstes = form.querySelector('[aria-invalid="true"]');
    erstes?.focus();
    erstes?.scrollIntoView({ block: 'center' });
  }
}

// Steuernummer: Schrägstriche setzt das Programm beim Tippen (Gliederung nach Bundesland aus der PLZ)
{
  const steuer = document.getElementById('f-company-taxId');
  const plz = document.getElementById('f-company-zip');
  const platzhalter = () => { steuer.placeholder = beispielSteuernummer(plz.value); };
  steuer?.addEventListener('input', () => {
    const marke = steuer.selectionStart ?? steuer.value.length;
    const ziffernDavor = (steuer.value.slice(0, marke).match(/\d/g) ?? []).length;
    const neu = gliedereSteuernummer(steuer.value, plz.value);
    if (neu === steuer.value) return;
    steuer.value = neu;
    const pos = markeNachGliedern(neu, ziffernDavor);
    steuer.setSelectionRange(pos, pos);
  });
  plz?.addEventListener('input', platzhalter);
  if (steuer && plz) platzhalter();
}

for (const name of Object.keys(formulare)) {
  const { form, pruefe } = formulare[name];
  form.addEventListener('input', () => {
    if (name === 'rechnung') zeigeNummer();
    aktualisiereKnoepfe(name);
  });
  form.addEventListener('change', () => {
    if (name === 'firma') { zeigeRechtsform(); zeigeSteuer(); }
    aktualisiereKnoepfe(name);
  });
  // Nach dem Verlassen eines Feldes nur dessen Fehler aktualisieren (nicht beim ersten Tippen schimpfen)
  form.addEventListener('focusout', (e) => {
    const pfad = e.target?.dataset?.setting;
    if (!pfad || !zustand.geladen) return;
    const text = pruefe(uebernimm(zustand.settings, leseFormular(name))).find((f) => f.feld === pfad)?.text ?? '';
    const box = form.querySelector(`[data-feld="${pfad}"]`);
    if (!box) return;
    if (!text && box.querySelector('[aria-invalid="true"]') === null) return;
    e.target.setAttribute('aria-invalid', String(Boolean(text)));
    box.querySelector('.k-feld-hinweis').textContent = text;
  });
  fussVon(form).querySelector('[data-verwerfen]').addEventListener('click', () => fuelle(name));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    speichere(name);
  });
}

async function speichere(name) {
  const { form, pruefe } = formulare[name];
  const werte = leseFormular(name);
  const fehler = pruefe(uebernimm(zustand.settings, werte));
  markiere(name, fehler, { fokus: true });
  const status = $(`status-${name}`);
  if (fehler.length) { status.textContent = TEXTE.pruefen; return; }
  const knopf = fussVon(form).querySelector('[data-speichern]');
  knopf.disabled = true;
  knopf.setAttribute('aria-busy', 'true');
  status.textContent = TEXTE.speichert;
  try {
    const r = await speichereEinstellungen({
      basis: zustand.settings, version: zustand.version, nutzer: zustand.nutzer,
      aendern: (basis) => uebernimm(basis, werte),
    });
    zustand.settings = r.settings;
    zustand.version = r.version;
    status.textContent = '';
    fuelle(name);
    bestaetige(status, 'Gespeichert');
  } catch (err) {
    if (err instanceof ApiFehler && err.status === 401) { location.replace('/konto/anmelden.html?weiter=/konto/einstellungen.html'); return; }
    status.textContent = TEXTE.fehler;
    aktualisiereKnoepfe(name);
  } finally {
    knopf.removeAttribute('aria-busy');
  }
}

// ---------- Firma: Rechtsform ----------
const rechtsform = eingabe(formulare.firma.form, 'company.legalForm');
rechtsform.append(new Option('Bitte wählen', ''), ...Object.entries(LEGAL_FORMS).map(([wert, f]) => new Option(f.label, wert)));

function zeigeRechtsform() {
  const { register, officers, officersLabel } = rechtsformFelder(rechtsform.value);
  for (const box of formulare.firma.form.querySelectorAll('.e-register')) box.hidden = !register;
  const vertretung = formulare.firma.form.querySelector('.e-vertretung');
  vertretung.hidden = !officers;
  vertretung.querySelector('.k-label').textContent = officersLabel;
}

// Steuer: Kleinunternehmer brauchen nur die Steuernummer, die USt-IdNr. ist dann optional.
// Pflicht bleibt eins von beiden (Fehlermeldung kommt aus shared/validate.js, ebenfalls nach Steuerstatus).
function zeigeSteuer() {
  const klein = schalter(formulare.firma.form, 'kleinunternehmer').checked;
  const texte = steuerfeldTexte(klein);
  $('f-steuer-unter').textContent = texte.hinweis;
  $('f-company-vatId-optional').hidden = !klein;
}

// ---------- Rechnung: Logo (Upload-Zone, Prüfung und Verkleinern in logo-feld.js) ----------
const logo = logoFeld({
  beiAenderung: (wert) => {
    entwurf.logo = wert;
    aktualisiereKnoepfe('rechnung');
  },
});
function zeigeLogo() {
  logo.zeige(entwurf.logo);
}

// ---------- Rechnung: Farbe und Tabellenkopf ----------
// Acht Vorgaben in einer Reihe, als letzter Kreis „Eigene Farbe“: klappt das Farbrad (farbrad.js) mit
// Helligkeit und Hex-Feld auf. Jede Änderung wirkt sofort, „Verwerfen“ im Formular macht sie rückgängig.
// Die Mini-Vorschau (Desktop rechts mitlaufend, am Handy unter dem Tabellenkopf) zeigt Farbe, Kopf und Logo.
const farben = $('farben');
const hexEingabe = $('hex-eingabe');

function setzeFarbe(hex, { vonRad = false } = {}) {
  entwurf.farbe = hex;
  if (!vonRad) farbrad.setze(hex);
  zeigeFarben();
  aktualisiereKnoepfe('rechnung');
}

function farbKreis(klasse, name) {
  const k = document.createElement('button');
  k.type = 'button';
  k.className = klasse;
  k.setAttribute('aria-label', name);
  k.title = name;
  return k;
}

for (const { hex, name } of PRESET_COLORS) {
  const k = farbKreis('e-farbe', name);
  k.dataset.farbe = hex;
  k.style.setProperty('--farbe', hex);
  k.addEventListener('click', () => {
    farbrad.schliessen(false, { still: true });
    setzeFarbe(hex);
  });
  farben.append(k);
}

const eigen = farbKreis('e-farbe fr-eigen', 'Eigene Farbe');
eigen.setAttribute('aria-expanded', 'false');
eigen.setAttribute('aria-controls', 'farbrad');
farben.append(eigen);

const farbrad = erstelleFarbrad({
  zusatz: document.querySelector('#form-rechnung .fr-hex'),
  aendern: (hex) => setzeFarbe(hex, { vonRad: true }),
  fertig: ({ still }) => {
    eigen.setAttribute('aria-expanded', 'false');
    if (!still) eigen.focus({ preventScroll: true });
  },
});
$('farbrad-platz').append(farbrad.element);
eigen.addEventListener('click', () => {
  if (farbrad.offen()) { farbrad.schliessen(false, { still: true }); return; }
  eigen.setAttribute('aria-expanded', 'true');
  farbrad.oeffnen(entwurf.farbe ?? DEFAULT_COLOR);
});

hexEingabe.addEventListener('input', () => {
  const hex = normalizeHex(hexEingabe.value);
  hexEingabe.setAttribute('aria-invalid', String(!hex && hexEingabe.value.trim().length >= 4));
  if (hex) setzeFarbe(hex);
});
hexEingabe.addEventListener('blur', () => zeigeFarben());
// Enter im Hex-Feld soll nicht gleich das ganze Formular speichern
hexEingabe.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });

function zeigeFarben() {
  const farbe = entwurf.farbe ?? DEFAULT_COLOR;
  const vorgabe = istVorgabe(farbe);
  for (const k of farben.querySelectorAll('.e-farbe[data-farbe]')) k.setAttribute('aria-pressed', String(k.dataset.farbe === farbe));
  // Eigene Farbe (auch aus der Gratis-App) erscheint als Punkt im Farbrad-Kreis
  eigen.setAttribute('aria-pressed', String(!vorgabe));
  eigen.style.setProperty('--farbe', vorgabe ? 'transparent' : farbe);
  if (document.activeElement !== hexEingabe) {
    hexEingabe.value = farbe;
    hexEingabe.setAttribute('aria-invalid', 'false');
  }
  $('hex-punkt').style.setProperty('--farbe', farbe);
  zeigeVorschau();
}

for (const r of document.querySelectorAll('[data-kopf]')) {
  r.addEventListener('change', () => {
    if (r.checked) entwurf.kopf = r.value;
    zeigeVorschau();
    aktualisiereKnoepfe('rechnung');
  });
}
function zeigeKopf() {
  for (const r of document.querySelectorAll('[data-kopf]')) r.checked = r.value === entwurf.kopf;
  zeigeVorschau();
}

/** Mini-Vorschau: Farben als CSS-Variablen, Logo als Bild (nur wenn vorhanden). */
function zeigeVorschau() {
  const blatt = document.getElementById('design-vorschau');
  if (!blatt) return;
  for (const [name, wert] of Object.entries(vorschauFarben(entwurf.farbe, entwurf.kopf))) blatt.style.setProperty(name, wert);
  const platz = document.getElementById('design-vorschau-logo');
  const bild = platz.querySelector('img');
  if (!entwurf.logo) platz.replaceChildren();
  else if (bild?.getAttribute('src') !== entwurf.logo) {
    const img = document.createElement('img');
    img.alt = '';
    img.src = entwurf.logo;
    platz.replaceChildren(img);
  }
}

// ---------- Rechnung: Nummern ----------
const stellen = eingabe(formulare.rechnung.form, 'numberFormat.digits');
stellen.append(...[3, 4, 5, 6].map((n) => new Option(String(n), String(n))));

function zeigeNummer() {
  const f = formulare.rechnung.form;
  const beispiel = nummerBeispiel(eingabe(f, 'numberFormat.pattern').value, stellen.value);
  $('nummer-vorschau').textContent = beispiel || '-';
}

// ---------- Firma: nur der Inhaber ändert die Firmendaten ----------
// Mitarbeiter sehen Name, Anschrift, Steuernummer und Bank nur lesend (der Server lehnt Änderungen ab),
// dazu der Hinweis #firma-nur-inhaber aus einstellungen.html.
function zeigeFirmaNurLesen() {
  const { form } = formulare.firma;
  const nurLesen = document.documentElement.dataset.rolle === 'member';
  for (const feld of form.elements) feld.disabled = nurLesen;
  fussVon(form).hidden = nurLesen;
  $('firma-nur-inhaber').hidden = !nurLesen;
}
zeigeFirmaNurLesen();
document.addEventListener('konto:firma', zeigeFirmaNurLesen);

// ---------- Start ----------
async function lade() {
  try {
    const [konto, firma] = await Promise.all([ich(), api('GET', '/api/firma')]);
    zustand.nutzer = konto?.user?.id ?? null;
    zustand.settings = vollstaendig(firma?.settings);
    zustand.version = firma?.settingsVersion ?? 0;
  } catch (err) {
    if (err instanceof ApiFehler && err.status === 401) return; // einstellungen.js leitet zur Anmeldung
    for (const name of Object.keys(formulare)) $(`status-${name}`).textContent = TEXTE.laden;
    return;
  }
  zustand.geladen = true;
  fuelle('firma');
  fuelle('rechnung');
  if (start.feld) {
    const f = document.querySelector(`[data-setting="${start.feld}"], [data-schalter="${start.feld}"]`);
    f?.scrollIntoView({ block: 'center' });
    f?.focus({ preventScroll: true });
  }
}

// Vor dem Verlassen mit ungespeicherten Änderungen nachfragen (Browser-eigener Dialog)
addEventListener('beforeunload', (e) => {
  if (!zustand.geladen) return;
  if (Object.keys(formulare).some((n) => geaendert(leseFormular(n), gespeichert(n)))) e.preventDefault();
});

lade();
