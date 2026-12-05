// Seite „Tarif und Abo“ (konto/abo.html): aktueller Tarif, Monat oder Jahr, drei Karten Free / Plus / Pro,
// Bestellübersicht mit dem Knopf „zahlungspflichtig bestellen“ (Button-Lösung § 312j BGB), danach weiter zur
// Zahlung (URL aus POST /api/abo/checkout). Mit Abo: Status, nächste Zahlung, „Abo verwalten“ (Kundenportal)
// und „Deine Rechnungen“ mit PDF und XML. Logik und Texte: abo-logik.js. Ausgabe nur über textContent (CSP).
import { api } from './api.js';
import { ikon } from './ikonen.js';
import { baueNavigation, ich } from './navigation.js';
import { zeigeFehler, freundlicherFehler } from './zustaende.js';
import {
  PFADE, mapAbo, statusInfo, tarifKarten, bestellUebersicht, bestellung, sofortText, sicheresZiel, aboFehlerText,
  adresseLesen, weiterNachladen, NACHLADEN_MS, rechnungZeile, KNOPF_BESTELLEN, SEITE,
} from './abo-logik.js';

const $ = (id) => document.getElementById(id);
const adresse = adresseLesen(location.search);
const zustand = { stand: null, intervall: adresse.intervall ?? 'monat', plan: null, firma: '' };

function el(tag, eigenschaften = {}, kinder = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(eigenschaften)) {
    if (v == null || v === false) continue;
    if (k === 'text') e.textContent = v;
    else if (k === 'klasse') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kind of kinder) if (kind != null) e.append(kind);
  return e;
}

let meldungZeit;
function melde(text, dauer = 4200) {
  const m = $('meldung');
  m.textContent = text;
  m.hidden = false;
  m.classList.remove('ist-weg');
  clearTimeout(meldungZeit);
  meldungZeit = setTimeout(() => {
    m.classList.add('ist-weg');
    meldungZeit = setTimeout(() => { m.hidden = true; m.textContent = ''; }, 250);
  }, dauer);
}

function zeigeFehlerText(id, text) {
  const f = $(id);
  f.textContent = text;
  f.hidden = !text;
}

function zurAnmeldung() {
  location.replace(`/konto/anmelden.html?weiter=${encodeURIComponent(SEITE + location.search)}`);
}

function beschaeftigt(knopf, an) {
  knopf.disabled = an;
  if (an) knopf.setAttribute('aria-busy', 'true'); else knopf.removeAttribute('aria-busy');
}

// ---------- Übersicht ----------
function zeichneStatus() {
  const s = statusInfo(zustand.stand, { firma: zustand.firma });
  $('status-titel').textContent = s.titel;
  $('status-plan').textContent = s.name;
  $('status-zeilen').replaceChildren(...s.zeilen.map((z, i) => el('li', {
    klasse: s.warnung && i === s.zeilen.length - 1 ? 'ab-status-warnung' : null, text: z,
  })));
  $('status-aktion').hidden = !s.portal;
}

function karte(k) {
  const kopf = el('div', { klasse: 'ab-karte-kopf' }, [
    el('h2', { klasse: 'ab-karte-name', text: k.name }),
    k.beliebt ? el('span', { klasse: 'k-chip k-chip--marke k-chip--ohne-punkt', text: 'Beliebt' }) : null,
    k.chip ? el('span', { klasse: 'k-chip k-chip--rahmen k-chip--ohne-punkt', text: k.chip }) : null,
  ]);
  const preis = el('div', { klasse: 'ab-preis' }, [
    el('p', { klasse: 'ab-preis-zeile' }, [
      el('span', { klasse: 'ab-preis-haupt', text: k.preis.haupt }),
      k.preis.anker ? el('del', { klasse: 'ab-preis-anker', text: k.preis.anker }) : null,
    ]),
    el('p', { klasse: 'ab-preis-zeitraum', text: `${k.preis.zeitraum}, ${k.preis.steuer}` }),
    k.preis.gruender ? el('p', { klasse: 'ab-preis-gruender', text: 'Gründerpreis' }) : null,
  ]);
  let aktion = null;
  if (k.aktion) {
    const knopf = el('button', {
      type: 'button', klasse: `k-knopf k-knopf--block${k.beliebt ? '' : ' k-knopf--zweit'}`, disabled: k.aktion.aus,
      'data-plan': k.plan, 'data-art': k.aktion.art, text: k.aktion.text,
    });
    knopf.addEventListener('click', () => (k.aktion.art === 'portal' ? zumPortal(knopf) : zeigeBestellung(k.plan)));
    aktion = el('div', { klasse: 'ab-karte-aktion' }, [knopf, k.bald ? el('p', { klasse: 'k-klein ab-bald', text: 'Bald verfügbar' }) : null]);
  }
  const liste = el('ul', { klasse: 'ab-funktionen', role: 'list' }, k.funktionen.map((f) => el('li', {}, [ikon('check', 'k-ikon k-ikon--sm'), el('span', { text: f })])));
  return el('section', {
    klasse: `k-karte ab-karte${k.beliebt ? ' ab-karte--beliebt' : ''}${k.vorgewaehlt ? ' ist-gewaehlt' : ''}`,
    'aria-label': `Saldwell ${k.name}`, 'data-plan': k.plan,
  }, [kopf, el('p', { klasse: 'k-klein ab-karte-unter', text: k.unter }), preis, aktion, liste]);
}

function zeichneKarten() {
  const karten = tarifKarten(zustand.stand, zustand.intervall, { vorgewaehlt: adresse.plan });
  $('karten').replaceChildren(...karten.map(karte));
}

function zeichneRechnungen() {
  const liste = zustand.stand.darfVerwalten ? zustand.stand.rechnungen : [];
  $('rechnungen-karte').hidden = liste.length === 0;
  $('rechnungen').replaceChildren(...liste.map((r) => {
    const z = rechnungZeile(r);
    return el('li', { klasse: 'ab-rechnung' }, [
      el('span', { klasse: 'ab-rechnung-text' }, [
        el('span', { klasse: 'ab-rechnung-nummer', text: z.titel }),
        el('span', { klasse: 'k-klein', text: z.unter }),
      ]),
      el('span', { klasse: 'ab-rechnung-betrag', text: z.betrag }),
      el('span', { klasse: 'ab-rechnung-dateien' }, [
        el('a', { klasse: 'k-knopf k-knopf--zweit k-knopf--klein', href: z.pdf, download: true, 'aria-label': `${z.titel} als PDF laden` }, [ikon('download', 'k-ikon k-ikon--sm'), el('span', { text: 'PDF' })]),
        el('a', { klasse: 'k-knopf k-knopf--geist k-knopf--klein', href: z.xml, download: true, 'aria-label': `${z.titel} als XML laden`, text: 'XML' }),
      ]),
    ]);
  }));
}

function zeichne() {
  zeichneStatus();
  for (const r of document.querySelectorAll('input[name="intervall"]')) r.checked = r.value === zustand.intervall;
  zeichneKarten();
  zeichneRechnungen();
}

// ---------- Portal ----------
async function zumPortal(knopf) {
  const fehlerId = knopf.id === 'portal' ? 'status-fehler' : 'karten-fehler';
  zeigeFehlerText(fehlerId, '');
  beschaeftigt(knopf, true);
  try {
    const antwort = await api('POST', PFADE.portal, {});
    const ziel = sicheresZiel(antwort?.url);
    if (!ziel) throw new Error('ohne Ziel');
    location.assign(ziel);
  } catch (err) {
    beschaeftigt(knopf, false);
    if (err?.status === 401) { zurAnmeldung(); return; }
    zeigeFehlerText(fehlerId, aboFehlerText(err));
  }
}

// ---------- Bestellübersicht ----------
function kaeufer() {
  return document.querySelector('input[name="kaeufer"]:checked')?.value ?? '';
}

function zeichneUebersicht() {
  const jahr = zustand.intervall === 'jahr';
  $('ueberweisung-zeile').hidden = !jahr;
  if (!jahr) $('ueberweisung').checked = false;
  const u = bestellUebersicht(zustand.stand, zustand.plan, zustand.intervall, { ueberweisung: $('ueberweisung').checked });
  $('uebersicht').replaceChildren(...u.zeilen.map((z) => el('div', { klasse: 'ab-uebersicht-zeile' }, [
    el('dt', { text: z.name }), el('dd', { text: z.wert }),
  ])));
  $('sofort-text').textContent = sofortText(zustand.plan);
  // Sofort-Beginn betrifft nur Verbraucher (Widerrufsrecht); nie vorangekreuzt
  const privat = kaeufer() === 'verbraucher';
  $('sofort-zeile').hidden = !privat;
  if (!privat) $('sofort').checked = false;
}

function zeigeBestellung(plan, { verlauf = true } = {}) {
  zustand.plan = plan;
  zeigeFehlerText('bestellen-fehler', '');
  for (const r of document.querySelectorAll('input[name="kaeufer"]')) r.removeAttribute('aria-invalid');
  $('agb').removeAttribute('aria-invalid');
  zeichneUebersicht();
  $('seite').hidden = true;
  $('bestellen').hidden = false;
  if (verlauf) history.pushState({ bestellen: plan }, '', `${SEITE}?plan=${plan}&intervall=${zustand.intervall}#bestellen`);
  scrollTo({ top: 0 });
  $('bestellen-titel').focus({ preventScroll: true });
}

function zeigeUebersicht() {
  $('bestellen').hidden = true;
  $('seite').hidden = false;
  zustand.plan = null;
}

async function bestellen(ev) {
  ev.preventDefault();
  zeigeFehlerText('bestellen-fehler', '');
  const ergebnis = bestellung({
    plan: zustand.plan, intervall: zustand.intervall, kaeufer: kaeufer(), agb: $('agb').checked, sofort: $('sofort').checked,
    ueberweisung: $('ueberweisung').checked,
  });
  for (const r of document.querySelectorAll('input[name="kaeufer"]')) r.setAttribute('aria-invalid', ergebnis.fehler?.kaeufer ? 'true' : 'false');
  $('agb').setAttribute('aria-invalid', ergebnis.fehler?.agb ? 'true' : 'false');
  if (ergebnis.fehler) {
    const [feld, text] = Object.entries(ergebnis.fehler)[0];
    zeigeFehlerText('bestellen-fehler', text);
    (feld === 'agb' ? $('agb') : document.querySelector('input[name="kaeufer"]'))?.focus();
    return;
  }
  const knopf = $('bestellen-knopf');
  beschaeftigt(knopf, true);
  try {
    const antwort = await api('POST', PFADE.checkout, ergebnis.koerper);
    const ziel = sicheresZiel(antwort?.url);
    if (!ziel) throw new Error('ohne Ziel');
    location.assign(ziel);
  } catch (err) {
    beschaeftigt(knopf, false);
    if (err?.status === 401) { zurAnmeldung(); return; }
    zeigeFehlerText('bestellen-fehler', aboFehlerText(err));
    // Schon ein Abo (anderer Tab): Stand neu holen, damit „Abo verwalten“ erscheint
    if (err?.code === 'already_subscribed') laden().catch(() => {});
  }
}

// ---------- Laden ----------
async function laden() {
  zustand.stand = mapAbo(await api('GET', PFADE.abo));
  zeichne();
  return zustand.stand;
}

const warte = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Zurück von der Zahlung: der Webhook kann ein paar Sekunden brauchen, also kurz mehrmals nachladen. */
async function nachZahlung() {
  melde('Danke. Dein Abo wird eingerichtet.');
  for (let versuch = 0; weiterNachladen(zustand.stand, versuch); versuch += 1) {
    await warte(NACHLADEN_MS);
    try { await laden(); } catch { /* nächster Versuch */ }
  }
  melde(zustand.stand.abo ? 'Dein Abo ist aktiv.' : 'Das dauert etwas länger. Lade die Seite gleich neu.', 6000);
}

function verdrahte() {
  for (const r of document.querySelectorAll('input[name="intervall"]')) {
    r.addEventListener('change', () => { if (r.checked) { zustand.intervall = r.value; zeichneKarten(); } });
  }
  for (const r of document.querySelectorAll('input[name="kaeufer"]')) {
    r.addEventListener('change', () => { zeichneUebersicht(); r.removeAttribute('aria-invalid'); });
  }
  $('agb').addEventListener('change', () => $('agb').removeAttribute('aria-invalid'));
  $('ueberweisung').addEventListener('change', () => zeichneUebersicht());
  $('bestellen').addEventListener('submit', bestellen);
  $('zurueck').addEventListener('click', () => { if (history.state?.bestellen) history.back(); else zeigeUebersicht(); });
  $('portal').addEventListener('click', () => zumPortal($('portal')));
  addEventListener('popstate', (e) => {
    if (e.state?.bestellen && zustand.stand) zeigeBestellung(e.state.bestellen, { verlauf: false });
    else zeigeUebersicht();
  });
  // Der Knopftext ist gesetzlich vorgegeben; sicherstellen, dass er genau so dasteht
  $('bestellen-knopf').textContent = KNOPF_BESTELLEN;
}

async function start() {
  baueNavigation();
  verdrahte();
  try {
    const konto = await ich();
    if (!konto?.user) { zurAnmeldung(); return; }
    $('email').textContent = konto.user.email ?? '';
    zustand.firma = konto.company?.name ?? '';
    await laden();
  } catch (err) {
    if (err?.status === 401) { zurAnmeldung(); return; }
    $('laden').hidden = true;
    $('inhalt').removeAttribute('aria-busy');
    zeigeFehler($('fehler'), { text: freundlicherFehler(err, 'Dein Tarif konnte gerade nicht geladen werden.'), nochmal: () => location.reload() });
    return;
  }
  $('laden').hidden = true;
  $('seite').hidden = false;
  $('inhalt').removeAttribute('aria-busy');

  // Status aus der Adresse nur einmal zeigen
  if (adresse.status) history.replaceState(null, '', SEITE);
  if (adresse.status === 'abbruch') melde('Bestellung abgebrochen. Es wurde nichts berechnet.');
  if (adresse.status === 'erfolg') { nachZahlung(); return; }
  // Aus einem Upgrade-Link: den Tarif zeigen (nicht gleich bestellen)
  if (adresse.plan) document.querySelector(`.ab-karte[data-plan="${adresse.plan}"]`)?.scrollIntoView({ block: 'nearest' });
}

start();
