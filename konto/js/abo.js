// Seite „Tarif und Abo“ (konto/abo.html), Aufbau nach dem Billing-Muster von Untitled UI: aktueller Tarif, Monat oder Jahr, drei Karten Free, Plus, Pro,
// Bestellübersicht mit dem Knopf „zahlungspflichtig bestellen“ (Button-Lösung § 312j BGB), danach weiter zur
// Zahlung (URL aus POST /api/abo/checkout). Mit Abo: Status, nächste Zahlung, „Abo verwalten“ (Kundenportal)
// und „Deine Rechnungen“ mit PDF und XML. Logik und Texte: abo-logik.js. Ausgabe nur über textContent (CSP).
import { api } from './api.js';
import { ikon } from './ikonen.js';
import { baueNavigation, ich } from './navigation.js';
import { zeigeFehler, freundlicherFehler } from './zustaende.js';
import { markiere } from './formular.js';
import {
  PFADE, mapAbo, planKarte, zahlungKarte, tarifKarten, bestellUebersicht, bestellung, sofortText, sicheresZiel, aboFehlerText,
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
  const p = planKarte(zustand.stand, { firma: zustand.firma });
  $('plan-name').textContent = p.name;
  $('plan-chip').textContent = p.chip ?? '';
  $('plan-chip').hidden = !p.chip;
  $('plan-preis').textContent = p.preis;
  $('plan-zeitraum').textContent = p.zeitraum;
  // Mitarbeiter sehen den Preis des Inhabers nicht; „0 €“ wäre dort irreführend
  $('plan-preis').parentElement.hidden = !zustand.stand.darfVerwalten || !p.preis;
  $('plan-unter').textContent = p.titel === 'Dein Tarif' || p.titel === 'Testphase' ? p.unter : p.titel;
  $('plan-hinweis').textContent = p.hinweis ?? '';
  $('plan-hinweis').hidden = !p.hinweis;
  $('plan-hinweis').classList.toggle('ab-status-warnung', p.warnung);
  const f = p.fortschritt;
  $('plan-fortschritt').hidden = !f;
  if (f) {
    $('plan-fortschritt-text').textContent = f.text;
    $('plan-fortschritt-zahl').textContent = `Tag ${f.wert} von ${f.max}`;
    const balken = $('plan-balken');
    balken.setAttribute('aria-valuemin', '0');
    balken.setAttribute('aria-valuemax', String(f.max));
    balken.setAttribute('aria-valuenow', String(f.wert));
    // Breite über eine CSS-Variable (CSSOM, kein style-Attribut im HTML)
    $('plan-balken-wert').style.setProperty('--wert', String(f.wert / f.max));
  }

  // Ohne Abo zeigt die Karte Zahlung nichts Eigenes (keine Zahlungsart, kein Portal): dann ganz weglassen.
  // Den Link „Tarif wählen“ gibt es nicht mehr, die Tarifkarten stehen direkt darunter.
  const z = zahlungKarte(zustand.stand);
  const zeigen = Boolean(z && (z.portal || z.zeilen.length > 0));
  $('zahlung-karte').hidden = !zeigen;
  if (!zeigen) return;
  $('zahlung-zeilen').replaceChildren(...z.zeilen.map((zeile) => el('div', { klasse: 'ab-zahlung-zeile' }, [
    el('dt', { text: zeile.name }), el('dd', { text: zeile.wert }),
  ])));
  $('zahlung-zeilen').hidden = z.zeilen.length === 0;
  // Der Erklärsatz zum Kundenportal steckt schon im Knopf „Abo verwalten“; Text nur bei einer Warnung
  $('zahlung-text').textContent = z.warnung ? z.text : '';
  $('zahlung-text').hidden = !z.warnung;
  $('zahlung-text').classList.toggle('ab-status-warnung', z.warnung);
  $('status-aktion').hidden = !z.portal;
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
    const storno = z.status === 'Storno';
    return el('tr', {}, [
      el('th', { scope: 'row', klasse: 'ab-zelle-rechnung' }, [
        el('span', { klasse: 'k-featured k-featured--sm k-featured--neutral', 'aria-hidden': 'true' }, [ikon('file-text', 'k-ikon')]),
        el('span', { klasse: 'ab-rechnung-text' }, [
          el('span', { klasse: 'ab-rechnung-nummer', text: z.titel }),
          el('span', { klasse: 'k-klein ab-rechnung-unter', text: z.unter }),
        ]),
      ]),
      el('td', { klasse: 'ab-spalte-datum', text: z.datum }),
      el('td', { klasse: 'ab-spalte-status' }, [el('span', { klasse: `k-chip ${storno ? 'k-chip--keiner' : 'k-chip--bezahlt'}`, text: z.status })]),
      el('td', { klasse: 'ab-spalte-betrag', text: z.betrag }),
      el('td', { klasse: 'ab-zelle-dateien' }, [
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
/** Käufer-Auswahl als Gruppe markieren: Text unter der Gruppe, alle Radios aria-invalid. */
function markiereKaeufer(text) {
  for (const r of document.querySelectorAll('input[name="kaeufer"]')) markiere(r, Boolean(text));
  markiere($('kaeufer'), Boolean(text), text);
}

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
  markiereKaeufer('');
  markiere($('agb'), false);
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
  // Jeder Fehler steht an seiner Gruppe bzw. seinem Haken (Untitled UI), der Kasten bleibt für Server-Fehler
  markiereKaeufer(ergebnis.fehler?.kaeufer ?? '');
  markiere($('agb'), Boolean(ergebnis.fehler?.agb), ergebnis.fehler?.agb);
  if (ergebnis.fehler) {
    const [feld] = Object.keys(ergebnis.fehler);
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
    r.addEventListener('change', () => { zeichneUebersicht(); markiereKaeufer(''); });
  }
  $('agb').addEventListener('change', () => markiere($('agb'), false));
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
