// Cloud-Brücke, Phase F: Knöpfe im Editor der Gratis-App (nur angemeldet, nur über die Brücke).
//   „Als Angebot speichern“, „Als wiederkehrende Rechnung“, kleine Prüf-Ampel und Angebote im Editor.
// Die Gratis-App (web/) bleibt unverändert: Alles hier hängt sich nur an vorhandene Elemente
// (.topbar-actions, .topbar, data-field …) und nutzt deren Klassen (icon-btn, btn, modal, field, input, info-btn).
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { ApiFehler } from './api.js';
import { STORE_KEY, ID_MUSTER, inhaltsHash, istLeererEntwurf } from './sync-logik.js';
import {
  ROUTEN, mapAngebotDetail, mapAngebotsListe, versionAus, naechsteAngebotsnummer, alsAngebotDaten, heuteBerlin,
  INTERVALLE, MODI, PLATZHALTER_TIPP, serieZuBody, pruefeSerie, platzhalterVorschau, mapAmpel, ampelZuBody,
  AMPEL_TEXT, feldZiel, planHinweis, fehlerText,
} from './angebote-felder.js';
import {
  REGISTER_KEY, ladeRegister, leeresRegister, ohneAngebote, offenesAngebot, fuegeAngebotEin, angebotAenderungen,
  entferneAngebot, raeumeAngeboteAuf, merkeHochgeladen, liegtInCloud, serienVorschlag,
  NEU_KEY, SERIE_KEY, leseNeuHinweis, neuesAngebotAusEntwurf,
} from './angebote-editor.js';
import { setzeAngebotModus, ladeAngebotPdf } from './angebot-modus.js';

const AMPEL_PAUSE_MS = 1500;
const BLICK_MS = 700;

let register = leeresRegister();
let api = null;
let plusHinweisGezeigt = false;
let offeneMeldung = null; // Meldung, die nach dem Aufbau der Oberfläche erscheinen soll

// ---------- Register ----------
export const aktuellesRegister = () => register;
function speichereRegister() {
  try { localStorage.setItem(REGISTER_KEY, JSON.stringify(register)); } catch { /* beim nächsten Mal */ }
}

/** Register für diesen Nutzer aus dem Browser laden (vor dem ersten Abgleich). */
export function ladeAngebotsRegister(nutzer) {
  try { register = ladeRegister(localStorage.getItem(REGISTER_KEY), nutzer); } catch { register = leeresRegister(nutzer); }
  return register;
}

/**
 * Nach einem Wechsel des offenen Eintrags (z. B. ?kunde= nach ?neu=angebot): das Angebot, das nun nicht mehr
 * offen ist, gleich mit aufräumen, sonst bräuchte es ein zweites Neuladen.
 * @returns {{ store, geaendert: boolean }}
 */
export function raeumeAngeboteNach(store) {
  const auf = raeumeAngeboteAuf(store, register, null);
  register = auf.register;
  speichereRegister();
  return { store: auf.geaendert ? auf.store : store, geaendert: auf.geaendert };
}

/**
 * Konnte die Brücke ihren neuen Stand nicht laden (Schutz gegen Neuladen in einer Schleife), arbeitet die App
 * mit dem alten Stand weiter. Angebote, die nur im neuen Stand aufgeräumt waren, bleiben dann im Register,
 * damit sie nie als Rechnung hochgeladen werden.
 * @param {object} alterStand Speicherstand, mit dem die App läuft
 * @param {object} vorher Register vor dem Laden aus der Cloud
 */
export function behalteAngeboteFuer(alterStand, vorher) {
  const ids = new Set((alterStand?.invoices ?? []).map((i) => i?.id));
  let geaendert = false;
  for (const [id, g] of Object.entries(vorher?.angebote ?? {})) {
    if (ids.has(id) && !Object.hasOwn(register.angebote, id)) { register.angebote[id] = g; geaendert = true; }
  }
  if (geaendert) speichereRegister();
}

/** Speicherstand ohne Angebote: für den Abgleich der Rechnungen (cloud-bruecke.js). */
export const nurRechnungen = (store) => ohneAngebote(store, register);

// ---------- Angebote hochladen ----------
/**
 * Lädt geänderte Angebote aus dem Speicherstand nach /api/angebote hoch.
 * @returns {Promise<true|false|'gestoppt'>} true = alles erledigt, false = später nochmal, 'gestoppt' = abgemeldet
 */
export async function angeboteHochladen(store, apiFn = api) {
  let alles = true;
  for (const a of angebotAenderungen(store, register)) {
    const ergebnis = await ladeAngebotHoch(a, apiFn);
    if (ergebnis === 'gestoppt') { speichereRegister(); return 'gestoppt'; }
    alles = ergebnis && alles;
  }
  speichereRegister();
  return alles;
}

async function ladeAngebotHoch(a, apiFn, zweiterVersuch = false) {
  const body = a.version != null ? { data: a.data, version: a.version } : { data: a.data };
  try {
    const res = await apiFn('PUT', ROUTEN.angebot(a.id), body);
    register = merkeHochgeladen(register, a.id, versionAus(res), a.hash);
    return true;
  } catch (err) {
    if (!(err instanceof ApiFehler)) throw err;
    if (err.status === 401 || err.status === 403) return 'gestoppt';
    if (!zweiterVersuch && err.status === 404 && a.version != null) return ladeAngebotHoch({ ...a, version: null }, apiFn, true);
    if (!zweiterVersuch && err.status === 409) {
      // Hier im Editor wird gerade bearbeitet: dieser Stand gewinnt
      let version = err.daten?.aktuell?.version ?? err.daten?.version;
      if (version == null) version = mapAngebotDetail(await apiFn('GET', ROUTEN.angebot(a.id)).catch(() => null)).version;
      if (version != null) return ladeAngebotHoch({ ...a, version }, apiFn, true);
    }
    if (err.status === 402) {
      register = merkeHochgeladen(register, a.id, null, a.hash);
      if (!plusHinweisGezeigt) { plusHinweisGezeigt = true; zeigeMeldung(planHinweis(err).text, plusLink(err)); }
      return true;
    }
    if (err.status === 0 || err.status === 429 || err.status >= 500) return false;
    register = merkeHochgeladen(register, a.id, null, a.hash); // abgelehnt: nicht im Takt wiederholen
    return true;
  }
}

// ---------- Direkte Wege (/?neu=angebot, /?neu=serie) ----------
function sitzung() {
  try { return globalThis.sessionStorage ?? null; } catch { return null; }
}
/** Hinweis von web/js/start.js genau einmal nehmen, aber nur für den passenden Weg. */
export function nimmNeuHinweis(weg) {
  const ss = sitzung();
  if (!ss) return null;
  const text = ss.getItem(NEU_KEY);
  if (text == null) return null;
  const h = leseNeuHinweis(text);
  if (!h) { ss.removeItem(NEU_KEY); return null; } // veraltet oder kaputt
  if (h.weg !== weg) return null;
  ss.removeItem(NEU_KEY);
  return h;
}

/** Nächste freie Angebotsnummer; bei 402 (Tarif) geht der Fehler weiter, sonst Nummer ab 001. */
async function naechsteNummer(apiFn) {
  const vorhandene = await apiFn('GET', ROUTEN.angebote).then(mapAngebotsListe).catch((err) => {
    if (err instanceof ApiFehler && err.status === 402) throw err;
    return [];
  });
  return naechsteAngebotsnummer(vorhandene.map((a) => a.nummer), heuteBerlin().slice(0, 4));
}

// ---------- Beim Laden des Editors (aus ladeAusCloud) ----------
/**
 * Öffnet ?angebot=<id> im Editor und räumt Angebote auf, die nicht mehr offen sind.
 * neu = { weg: 'angebot', id } (nimmNeuHinweis): der frische Entwurf wird zum neuen Angebot.
 * @returns {Promise<{ store, geaendert: boolean }>}
 */
export async function angeboteVorbereiten(store, { api: apiFn, nutzer, angebot = null, neu = null, bekannt = () => false }) {
  api = apiFn;
  if (register.nutzer !== nutzer) ladeAngebotsRegister(nutzer);
  let s = store;
  let geaendert = false;
  // Ungespeicherte Änderungen zuerst nach oben, sonst gingen sie beim Aufräumen verloren
  if (angebotAenderungen(s, register).length) await angeboteHochladen(s, apiFn).catch(() => false);

  const gewuenscht = angebot && ID_MUSTER.test(angebot) ? angebot : null;
  if (gewuenscht) {
    try {
      const detail = mapAngebotDetail(await apiFn('GET', ROUTEN.angebot(gewuenscht)), gewuenscht);
      if (!detail.data) throw new ApiFehler('Ohne Daten', 422, 'invalid');
      const lokal = s.invoices.find((i) => i.id === gewuenscht);
      const lokalOffen = lokal && register.angebote[gewuenscht] && inhaltsHash(lokal) !== register.angebote[gewuenscht].h;
      if (lokalOffen) {
        s = { ...s, currentId: gewuenscht }; // noch nicht hochgeladene Änderungen hier behalten
      } else {
        ({ store: s, register } = fuegeAngebotEin(s, { ...detail, clientId: gewuenscht }, register));
      }
      geaendert = true;
    } catch (err) {
      offeneMeldung = err instanceof ApiFehler && err.status === 402
        ? { text: planHinweis(err).text, link: plusLink(err) }
        : { text: 'Das Angebot konnte gerade nicht geöffnet werden.', link: { href: ROUTEN.seiteAngebote, text: 'Zu den Angeboten' } };
    }
  }
  let behalten = gewuenscht;
  if (!gewuenscht && neu?.weg === 'angebot') {
    try {
      const nummer = await naechsteNummer(apiFn);
      const id = globalThis.crypto?.randomUUID?.() ?? `an-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      const r = neuesAngebotAusEntwurf(s, register, { entwurfId: neu.id, id, nummer, bekannt: bekannt(neu.id) });
      if (r) { ({ store: s, register } = r); geaendert = true; behalten = id; }
    } catch (err) {
      offeneMeldung = err instanceof ApiFehler && err.status === 402
        ? { text: planHinweis(err).text, link: plusLink(err) }
        : { text: 'Das neue Angebot konnte gerade nicht angelegt werden.', link: { href: ROUTEN.seiteAngebote, text: 'Zu den Angeboten' } };
    }
  }
  const auf = raeumeAngeboteAuf(s, register, behalten);
  register = auf.register;
  if (auf.geaendert) { s = auf.store; geaendert = true; }
  speichereRegister();
  return { store: s, geaendert };
}

// ---------- DOM-Helfer ----------
const SVG_NS = 'http://www.w3.org/2000/svg';
function el(tag, eigenschaften = {}, kinder = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(eigenschaften)) {
    if (v == null || v === false) continue;
    if (k === 'text') e.textContent = v;
    else if (k === 'klasse') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kind of kinder) if (kind != null && kind !== false) e.append(kind);
  return e;
}
/** Symbol aus dem Sprite der App (#i-…) oder aus eigenen Pfaden. */
function ikon(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  if (Array.isArray(name)) {
    svg.setAttribute('viewBox', '0 0 24 24');
    for (const d of name) {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      svg.append(p);
    }
  } else {
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', `#i-${name}`);
    svg.append(use);
  }
  return svg;
}
const PFAD = {
  mehr: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
  angebot: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z', 'M14 2v6h6', 'M9 13h6', 'M9 17h4'],
  serie: ['M21 12a9 9 0 1 1-3-6.7L21 8', 'M21 3v5h-5'],
  uebersicht: ['M3 3h7v7H3Z', 'M14 3h7v7h-7Z', 'M14 14h7v7h-7Z', 'M3 14h7v7H3Z'],
  liste: ['M8 6h13', 'M8 12h13', 'M8 18h13', 'M3 6h.01', 'M3 12h.01', 'M3 18h.01'],
};
/** „i“-Knopf wie in der App: die Sprechblase zeigt web/js/ui.js (.info-btn[data-tip]). */
const infoKnopf = (thema, tipp) => el('button', { type: 'button', klasse: 'info-btn', 'aria-label': `Info: ${thema}`, 'data-tip': tipp }, [ikon('info')]);

const plusLink = (err) => {
  const p = planHinweis(err);
  return p ? { href: p.url, text: `${p.plan} ansehen`, neu: true } : null;
};

// ---------- Kurze Meldung ----------
let meldungEl = null;
let meldungTimer;
function zeigeMeldung(text, link = null, dauer = 7000) {
  if (!meldungEl) {
    meldungEl = el('div', { klasse: 'sw-meldung', role: 'status', 'aria-live': 'polite' });
    document.body.append(meldungEl);
  }
  meldungEl.replaceChildren(
    el('span', { text }),
    link ? el('a', { href: link.href, target: link.neu ? '_blank' : null, rel: link.neu ? 'noopener' : null, text: link.text }) : null,
  );
  meldungEl.classList.remove('ist-sichtbar');
  void meldungEl.offsetWidth;
  meldungEl.classList.add('ist-sichtbar');
  clearTimeout(meldungTimer);
  meldungTimer = setTimeout(() => meldungEl.classList.remove('ist-sichtbar'), dauer);
}

// ---------- Speicherstand lesen ----------
let leseStoreFn = null;
function aktuelleRechnung() {
  const { store } = leseStoreFn();
  if (!store) return { store: null, inv: null };
  return { store, inv: store.invoices.find((i) => i.id === store.currentId) ?? null };
}

// ---------- Schwebende Fenster (Menü, Ampel) ----------
let offen = null; // { knopf, fenster }
function schliesseFenster(fokusZurueck = false) {
  if (!offen) return;
  offen.fenster.hidden = true;
  offen.knopf.setAttribute('aria-expanded', 'false');
  const { knopf } = offen;
  offen = null;
  if (fokusZurueck) knopf.focus();
}
function platziere(knopf, fenster) {
  const r = knopf.getBoundingClientRect();
  const breite = fenster.offsetWidth;
  const links = Math.min(Math.max(8, r.right - breite), innerWidth - breite - 8);
  fenster.style.left = `${links}px`;
  fenster.style.top = `${r.bottom + 6}px`;
}
function oeffneFenster(knopf, fenster, fokus = null) {
  if (offen?.fenster === fenster) { schliesseFenster(); return; }
  schliesseFenster();
  fenster.hidden = false;
  knopf.setAttribute('aria-expanded', 'true');
  platziere(knopf, fenster);
  offen = { knopf, fenster };
  (fokus ?? fenster.querySelector('a, button'))?.focus();
}
function beobachteFenster() {
  document.addEventListener('pointerdown', (e) => {
    if (offen && !offen.fenster.contains(e.target) && !offen.knopf.contains(e.target)) schliesseFenster();
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && offen) { e.preventDefault(); schliesseFenster(true); } });
  addEventListener('resize', () => schliesseFenster());
}

/** Pfeiltasten in einer Liste von Knöpfen/Links. */
function pfeilTasten(fenster) {
  fenster.addEventListener('keydown', (e) => {
    const punkte = [...fenster.querySelectorAll('[role="menuitem"], .sw-ampel-punkt')].filter((p) => !p.hidden && !p.closest('[hidden]'));
    const i = punkte.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); punkte[(i + 1) % punkte.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); punkte[(i - 1 + punkte.length) % punkte.length]?.focus(); }
    else if (e.key === 'Tab') schliesseFenster();
  });
}

// ---------- Menü „Mehr“ ----------
let menueAngebot = null;
let menueSerie = null;
function baueMenue() {
  const knopf = el('button', {
    type: 'button', klasse: 'icon-btn sw-mehr', id: 'sw-mehr', title: 'Mehr: Übersicht, Angebote und Serien',
    'aria-label': 'Mehr: Übersicht, Angebote und wiederkehrende Rechnungen',
    'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': 'sw-mehr-menue',
  }, [ikon(PFAD.mehr)]);
  const punkt = (text, pfad, attr = {}) => el(attr.href ? 'a' : 'button', {
    klasse: 'sw-menue-punkt', role: 'menuitem', tabindex: '-1', type: attr.href ? null : 'button', ...attr,
  }, [ikon(pfad), el('span', { text })]);
  menueAngebot = punkt('Als Angebot speichern', PFAD.angebot);
  menueSerie = punkt('Als wiederkehrende Rechnung', PFAD.serie);
  // Erster Punkt: zurück zur Übersicht im Konto (aus dem Editor sonst kaum zu finden)
  const fenster = el('div', { klasse: 'sw-fenster sw-menue', id: 'sw-mehr-menue', role: 'menu', 'aria-label': 'Mehr', hidden: true }, [
    punkt('Zur Übersicht', PFAD.uebersicht, { href: ROUTEN.seiteUebersicht }),
    el('div', { klasse: 'sw-trenner', role: 'separator' }),
    menueAngebot,
    menueSerie,
    el('div', { klasse: 'sw-trenner', role: 'separator' }),
    punkt('Zu den Angeboten', PFAD.liste, { href: ROUTEN.seiteAngebote }),
    punkt('Wiederkehrende Rechnungen', PFAD.liste, { href: ROUTEN.seiteSerien }),
  ]);
  menueAngebot.addEventListener('click', () => { schliesseFenster(); alsAngebotSpeichern(); });
  menueSerie.addEventListener('click', () => { schliesseFenster(); oeffneSerienDialog(); });
  knopf.addEventListener('click', () => oeffneFenster(knopf, fenster, fenster.querySelector('[role="menuitem"]:not([hidden])')));
  pfeilTasten(fenster);
  document.body.append(fenster);
  return knopf;
}

// ---------- Als Angebot speichern ----------
let speichertAngebot = false;
async function alsAngebotSpeichern() {
  if (speichertAngebot) return;
  const { inv } = aktuelleRechnung();
  if (!inv || istLeererEntwurf(inv)) {
    zeigeMeldung('Trag zuerst einen Kunden und eine Leistung ein.');
    return;
  }
  speichertAngebot = true;
  zeigeMeldung('Angebot wird gespeichert …', null, 20000);
  try {
    const nummer = await naechsteNummer(api);
    const id = globalThis.crypto?.randomUUID?.() ?? `an-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    await api('PUT', ROUTEN.angebot(id), { data: alsAngebotDaten(inv, { id, nummer }) });
    zeigeMeldung(`Angebot ${nummer} gespeichert.`, { href: ROUTEN.seiteAngebote, text: 'Zu den Angeboten' }, 9000);
  } catch (err) {
    const plan = err instanceof ApiFehler ? planHinweis(err) : null;
    if (plan) zeigeMeldung(plan.text, plusLink(err), 10000);
    else zeigeMeldung(fehlerText(err instanceof ApiFehler ? err : null, 'Das Angebot konnte gerade nicht gespeichert werden.'));
  } finally {
    speichertAngebot = false;
  }
}

// ---------- Als wiederkehrende Rechnung ----------
let serienDialog = null;
const sf = {}; // Felder des Dialogs
function baueSerienDialog() {
  const feld = (name, label, eingabe, hinweis = '') => {
    const id = `sw-serie-${name}`;
    eingabe.id = id;
    eingabe.name = name;
    eingabe.classList.add('input');
    const hinweisEl = el('span', { klasse: 'field-hint sw-hinweis', id: `${id}-hinweis`, text: hinweis });
    eingabe.setAttribute('aria-describedby', hinweisEl.id);
    sf[name] = { eingabe, hinweis: hinweisEl, standard: hinweis };
    return el('div', { klasse: 'field' }, [el('label', { klasse: 'field-label', for: id, text: label }), eingabe, hinweisEl]);
  };
  const intervall = el('select', {}, Object.entries(INTERVALLE).map(([w, t]) => el('option', { value: w, text: t })));
  const modi = el('fieldset', { klasse: 'sw-modi' }, [
    el('legend', { klasse: 'field-label', text: 'Was passiert am Termin?' }),
    ...Object.entries(MODI).map(([w, m]) => el('div', { klasse: 'sw-modus' }, [
      el('label', { klasse: 'sw-modus-wahl' }, [el('input', { type: 'radio', name: 'sw-modus', value: w }), el('span', { text: m.text })]),
      infoKnopf(m.text, m.tipp),
    ])),
  ]);
  const empfaengerFeld = feld('empfaenger', 'Empfänger', el('input', { type: 'email', inputmode: 'email', autocomplete: 'email' }));
  const platzhalter = el('p', { klasse: 'field-hint sw-platzhalter' }, [infoKnopf('Platzhalter', PLATZHALTER_TIPP), el('span', { id: 'sw-serie-vorschau' })]);
  const meldung = el('p', { klasse: 'field-error sw-dialog-meldung', role: 'alert' });
  const abbrechen = el('button', { type: 'button', klasse: 'btn btn-secondary', text: 'Abbrechen' });
  const los = el('button', { type: 'submit', klasse: 'btn btn-primary', text: 'Serie anlegen' });
  const form = el('form', { klasse: 'modal-body sw-serie-form', novalidate: true }, [
    el('h2', { id: 'sw-serie-titel', text: 'Als wiederkehrende Rechnung' }),
    el('p', { id: 'sw-serie-text', text: 'Saldwell legt diese Rechnung regelmäßig neu an, mit neuer Nummer und neuem Datum.' }),
    feld('name', 'Name', el('input', { type: 'text', maxlength: '120', autocomplete: 'off' })),
    el('div', { klasse: 'sw-zwei' }, [
      feld('intervall', 'Wie oft', intervall),
      feld('naechstesDatum', 'Erste Rechnung am', el('input', { type: 'date' })),
    ]),
    modi,
    empfaengerFeld,
    platzhalter,
    meldung,
    el('div', { klasse: 'modal-actions' }, [abbrechen, los]),
  ]);
  sf.modi = modi;
  sf.empfaengerFeld = empfaengerFeld;
  sf.meldung = meldung;
  sf.los = los;
  serienDialog = el('dialog', { klasse: 'modal sw-serie', id: 'sw-serie', 'aria-labelledby': 'sw-serie-titel', 'aria-describedby': 'sw-serie-text' }, [form]);
  abbrechen.addEventListener('click', () => serienDialog.close());
  serienDialog.addEventListener('click', (e) => { if (e.target === serienDialog) serienDialog.close(); });
  const neuZeichnen = () => {
    const w = serienWerte();
    empfaengerFeld.hidden = w.modus !== 'senden';
    document.getElementById('sw-serie-vorschau').textContent = platzhalterVorschau(w.naechstesDatum, w.intervall) || 'Platzhalter: {monat}, {jahr}, {zeitraum}.';
  };
  form.addEventListener('input', neuZeichnen);
  form.addEventListener('change', neuZeichnen);
  form.addEventListener('submit', (e) => { e.preventDefault(); serieAnlegen(); });
  sf.neuZeichnen = neuZeichnen;
  document.body.append(serienDialog);
}

function serienWerte() {
  return {
    name: sf.name.eingabe.value,
    intervall: sf.intervall.eingabe.value,
    naechstesDatum: sf.naechstesDatum.eingabe.value,
    endDatum: '',
    modus: sf.modi.querySelector('input:checked')?.value ?? 'entwurf',
    empfaenger: sf.empfaenger.eingabe.value,
  };
}

function oeffneSerienDialog() {
  const { inv } = aktuelleRechnung();
  if (!inv || istLeererEntwurf(inv)) { zeigeMeldung('Trag zuerst einen Kunden und eine Leistung ein.'); return; }
  if (!serienDialog) baueSerienDialog();
  const heute = heuteBerlin();
  const v = serienVorschlag(inv, heute);
  sf.name.eingabe.value = v.name;
  sf.intervall.eingabe.value = v.intervall;
  sf.naechstesDatum.eingabe.value = v.naechstesDatum;
  sf.naechstesDatum.eingabe.min = heute;
  sf.empfaenger.eingabe.value = v.empfaenger;
  for (const r of sf.modi.querySelectorAll('input')) r.checked = r.value === v.modus;
  for (const k of ['name', 'naechstesDatum', 'empfaenger']) {
    sf[k].eingabe.removeAttribute('aria-invalid');
    sf[k].hinweis.textContent = sf[k].standard;
    sf[k].hinweis.classList.remove('ist-fehler');
  }
  sf.meldung.textContent = '';
  sf.neuZeichnen();
  try { serienDialog.showModal(); } catch { serienDialog.setAttribute('open', ''); }
  sf.name.eingabe.focus();
}

async function serieAnlegen() {
  const w = serienWerte();
  const fehler = pruefeSerie(w, heuteBerlin());
  for (const k of ['name', 'naechstesDatum', 'empfaenger']) {
    const m = fehler[k];
    if (m) sf[k].eingabe.setAttribute('aria-invalid', 'true'); else sf[k].eingabe.removeAttribute('aria-invalid');
    sf[k].hinweis.textContent = m ?? sf[k].standard;
    sf[k].hinweis.classList.toggle('ist-fehler', Boolean(m));
  }
  const erstes = ['name', 'naechstesDatum', 'empfaenger'].find((k) => fehler[k]);
  if (erstes) { sf[erstes].eingabe.focus(); return; }
  const { inv } = aktuelleRechnung();
  if (!inv) return;
  // Liegt die Rechnung unverändert in der Cloud, reicht der Verweis; sonst die Daten selbst
  const quelle = liegtInCloud(inv, gemerktFn?.()) ? { vonRechnung: inv.id } : { data: alsAngebotDaten(inv, { id: inv.id, nummer: '' }) };
  sf.los.disabled = true;
  sf.los.setAttribute('aria-busy', 'true');
  sf.meldung.textContent = '';
  try {
    await api('POST', ROUTEN.serien, serieZuBody(w, { quelle }));
    serienDialog.close();
    if (serienEntwurf() === inv.id) beendeSerienModus();
    zeigeMeldung('Serie angelegt.', { href: ROUTEN.seiteSerien, text: 'Ansehen' }, 9000);
  } catch (err) {
    const plan = err instanceof ApiFehler ? planHinweis(err) : null;
    if (plan) { serienDialog.close(); zeigeMeldung(plan.text, plusLink(err), 10000); }
    else sf.meldung.textContent = fehlerText(err instanceof ApiFehler ? err : null, 'Die Serie konnte gerade nicht angelegt werden.');
  } finally {
    sf.los.disabled = false;
    sf.los.removeAttribute('aria-busy');
  }
}

// ---------- Prüf-Ampel ----------
let ampelKnopf = null;
let ampelText = null;
let ampelFenster = null;
let ampelTimer;
let ampelHash = null;
let ampelLaeuft = 0;
let ampelAus = false;
let ampelAngebot = false; // offenes Angebot im Editor: Beschriftungen sagen „Angebot“
let ampelStand = null; // [stufe, ergebnis] der letzten Anzeige
const ampelDoku = () => (ampelAngebot ? 'des Angebots' : 'der Rechnung');

function baueAmpel() {
  ampelText = el('span', { klasse: 'sw-ampel-text', text: 'Prüfung' });
  ampelKnopf = el('button', {
    type: 'button', klasse: 'icon-btn sw-ampel', id: 'sw-ampel', 'data-stufe': 'laeuft',
    'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'sw-ampel-fenster', title: `Prüfung ${ampelDoku()}`,
  }, [el('span', { klasse: 'sw-ampel-punkt', 'aria-hidden': 'true' }), ampelText]);
  ampelKnopf.setAttribute('aria-label', `Prüfung ${ampelDoku()}: wird geprüft`);
  ampelFenster = el('div', { klasse: 'sw-fenster sw-ampel-fenster', id: 'sw-ampel-fenster', role: 'dialog', 'aria-labelledby': 'sw-ampel-titel', hidden: true });
  pfeilTasten(ampelFenster);
  ampelKnopf.addEventListener('click', () => oeffneFenster(ampelKnopf, ampelFenster, ampelFenster.querySelector('.sw-ampel-punkt-knopf, .sw-ampel-schliessen')));
  document.body.append(ampelFenster);
  return ampelKnopf;
}

function zeigeAmpel(stufe, ergebnis = null) {
  ampelStand = [stufe, ergebnis];
  const anzahl = ergebnis?.punkte.length ?? 0;
  const kurz = stufe === 'rot' ? (anzahl === 1 ? '1 Pflichtangabe' : `${anzahl} Punkte`)
    : stufe === 'gelb' ? (anzahl === 1 ? '1 Hinweis' : `${anzahl} Hinweise`)
      : stufe === 'gruen' ? 'Alles gut' : stufe === 'laeuft' ? 'Prüfung' : 'Prüfung';
  ampelKnopf.dataset.stufe = stufe;
  ampelText.textContent = kurz;
  const lang = ergebnis?.titel || AMPEL_TEXT[stufe] || 'wird geprüft';
  ampelKnopf.setAttribute('aria-label', `Prüfung ${ampelDoku()}: ${lang}`);
  ampelKnopf.title = `Prüfung: ${lang}`;

  const schliessen = el('button', { type: 'button', klasse: 'icon-btn sw-ampel-schliessen', 'aria-label': 'Schließen', title: 'Schließen' }, [ikon('x')]);
  schliessen.addEventListener('click', () => schliesseFenster(true));
  const kopf = el('div', { klasse: 'sw-ampel-kopf' }, [
    el('span', { klasse: 'sw-ampel-punkt', 'data-stufe': stufe, 'aria-hidden': 'true' }),
    el('h2', { id: 'sw-ampel-titel', text: lang }),
    schliessen,
  ]);
  let inhalt;
  if (stufe === 'leer') inhalt = el('p', { klasse: 'sw-ampel-leer', text: `Sobald Kunde und Leistungen drin sind, prüft Saldwell ${ampelAngebot ? 'das Angebot' : 'die Rechnung'} hier mit.` });
  else if (stufe === 'fehler') inhalt = el('p', { klasse: 'sw-ampel-leer', text: ampelAus ? 'Die Prüfung kommt bald.' : 'Gerade nicht erreichbar. Saldwell versucht es gleich noch einmal.' });
  else if (stufe === 'laeuft') inhalt = el('p', { klasse: 'sw-ampel-leer', text: 'Einen Moment …' });
  else if (!anzahl) inhalt = el('p', { klasse: 'sw-ampel-leer', text: ampelAngebot ? 'Alle Pflichtangaben sind da.' : 'Alle Pflichtangaben sind da. Die E-Rechnung passt.' });
  else {
    inhalt = el('ul', { klasse: 'sw-ampel-liste' }, ergebnis.punkte.map((p) => {
      const ziel = feldZiel(p.feld);
      const kinder = [
        el('span', { klasse: 'sw-ampel-punkt', 'data-stufe': p.stufe, 'aria-hidden': 'true' }),
        el('span', { klasse: 'sw-ampel-punkt-text' }, [
          el('strong', { text: p.titel }),
          p.erklaerung ? el('span', { text: p.erklaerung }) : null,
          p.regel ? el('small', { text: p.regel }) : null,
        ]),
      ];
      if (!ziel) return el('li', {}, [el('div', { klasse: 'sw-ampel-punkt-knopf' }, kinder)]);
      const k = el('button', { type: 'button', klasse: 'sw-ampel-punkt-knopf', title: 'Zum Feld springen' }, kinder);
      k.addEventListener('click', () => { schliesseFenster(); springeZuFeld(ziel); });
      return el('li', {}, [k]);
    }));
  }
  ampelFenster.replaceChildren(kopf, inhalt);
  if (offen?.fenster === ampelFenster) platziere(ampelKnopf, ampelFenster);
}

async function pruefeJetzt() {
  const { inv } = aktuelleRechnung();
  if (!inv || istLeererEntwurf(inv)) { zeigeAmpel('leer'); return; }
  const nr = ++ampelLaeuft;
  try {
    const ergebnis = mapAmpel(await api('POST', ROUTEN.ampel, ampelZuBody(inv)));
    if (nr !== ampelLaeuft) return; // inzwischen neuer Stand
    zeigeAmpel(ergebnis.stufe, ergebnis);
  } catch (err) {
    if (nr !== ampelLaeuft) return;
    if (err instanceof ApiFehler && (err.status === 401 || err.status === 403)) { ampelKnopf.hidden = true; return; }
    if (err instanceof ApiFehler && err.status === 404) ampelAus = true; // Route fehlt noch
    ampelHash = null; // beim nächsten Blick erneut versuchen
    zeigeAmpel('fehler');
  }
}

function planeAmpel(hash) {
  if (hash === ampelHash || ampelAus) return;
  ampelHash = hash;
  clearTimeout(ampelTimer);
  ampelTimer = setTimeout(pruefeJetzt, AMPEL_PAUSE_MS);
}

// ---------- Zum Feld springen ----------
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
async function springeZuFeld(ziel) {
  let eingabe = null;
  if (ziel.art === 'einstellungen') {
    document.getElementById('open-settings')?.click();
    await warte(320);
    eingabe = document.querySelector(`[data-setting="${CSS.escape(ziel.pfad)}"]`);
  } else {
    if (document.querySelector('.layout')?.dataset.view === 'preview') document.querySelector('.tab[data-view="edit"]')?.click();
    if (ziel.art === 'position') {
      document.querySelector('.step[data-step="2"]')?.click();
      await warte(30);
      const karte = document.querySelector(`.item[data-index="${ziel.index}"]`);
      if (karte?.classList.contains('is-collapsed')) { karte.querySelector('.item-toggle')?.click(); await warte(30); }
      const frisch = document.querySelector(`.item[data-index="${ziel.index}"]`);
      eingabe = frisch?.querySelector(`[data-key="${CSS.escape(ziel.schluessel)}"]`) ?? frisch?.querySelector('[data-key="description"]');
    } else {
      eingabe = ziel.art === 'anker' ? document.querySelector(ziel.selektor) : document.querySelector(`[data-field="${CSS.escape(ziel.pfad)}"]`);
      const schritt = eingabe?.closest('.step-panel')?.dataset.panel;
      if (schritt) { document.querySelector(`.step[data-step="${CSS.escape(schritt)}"]`)?.click(); await warte(30); }
    }
  }
  if (!eingabe) return;
  eingabe.closest('details')?.setAttribute('open', '');
  const ruhig = matchMedia('(prefers-reduced-motion: reduce)').matches;
  eingabe.scrollIntoView({ behavior: ruhig ? 'auto' : 'smooth', block: 'center' });
  eingabe.focus({ preventScroll: true });
  eingabe.classList.add('sw-gesucht');
  setTimeout(() => eingabe.classList.remove('sw-gesucht'), 1600);
}

// ---------- Angebot im Editor ----------
let modusLeiste = null;
let pdfLaeuft = false;
async function angebotAlsPdf(id) {
  if (pdfLaeuft) return;
  pdfLaeuft = true;
  zeigeMeldung('Angebot als PDF wird erstellt …', null, 20000);
  try {
    const ok = await ladeAngebotPdf({
      id,
      url: ROUTEN.angebotPdf(id),
      // Erst den aktuellen Stand hochladen: das PDF entsteht auf dem Server
      speichern: async () => { const { store } = leseStoreFn(); return Boolean(store) && (await angeboteHochladen(store, api)) === true; },
      meldung: (text) => zeigeMeldung(text),
    });
    if (ok) meldungEl?.classList.remove('ist-sichtbar'); // die App meldet „gespeichert“ selbst
  } finally {
    pdfLaeuft = false;
  }
}

/** Angebots-Modus an oder aus: Ampel und Ordner-Knopf der App sagen dann „Angebot“ bzw. „Dokumente“. */
function beschrifteFuerAngebot(an) {
  if (ampelAngebot !== an) {
    ampelAngebot = an;
    const offen = ampelKnopf?.getAttribute('aria-expanded') === 'true';
    if (ampelStand && !offen) zeigeAmpel(...ampelStand);
    else if (ampelKnopf) ampelKnopf.setAttribute('aria-label', `Prüfung ${ampelDoku()}: ${ampelText?.textContent ?? ''}`);
  }
  beschrifteArchiv(an);
}

// Ordner-Knopf der App (web/index.html): nur im Angebots-Modus andere Beschriftung, danach wieder wie vorher
const ARCHIV_ANGEBOT = Object.freeze({ title: 'Dokumente', 'aria-label': 'Dokumente anzeigen' });
let archivVorher = null;
function beschrifteArchiv(an) {
  const knopf = document.getElementById('open-archive');
  if (!knopf) return;
  if (an) {
    if (!archivVorher) archivVorher = Object.fromEntries(Object.keys(ARCHIV_ANGEBOT).map((k) => [k, knopf.getAttribute(k)]));
    for (const [k, v] of Object.entries(ARCHIV_ANGEBOT)) if (knopf.getAttribute(k) !== v) knopf.setAttribute(k, v);
  } else if (archivVorher) {
    for (const [k, v] of Object.entries(archivVorher)) { if (v == null) knopf.removeAttribute(k); else knopf.setAttribute(k, v); }
    archivVorher = null;
  }
}

function zeigeAngebotModus(id, inv) {
  document.documentElement.classList.toggle('sw-angebot-offen', Boolean(id));
  beschrifteFuerAngebot(Boolean(id));
  setzeAngebotModus(id || null, { pdf: () => angebotAlsPdf(id) });
  if (menueAngebot) menueAngebot.hidden = Boolean(id);
  if (menueSerie) menueSerie.hidden = Boolean(id);
  if (!id) { if (modusLeiste) modusLeiste.hidden = true; return; }
  if (!modusLeiste) {
    const fertig = el('button', { type: 'button', klasse: 'btn btn-secondary btn-sm sw-leiste-fertig', text: 'Fertig' });
    fertig.addEventListener('click', () => angebotSchliessen(fertig));
    modusLeiste = el('div', { klasse: 'sw-leiste no-print', role: 'status' }, [
      el('span', { klasse: 'sw-leiste-zeichen', 'aria-hidden': 'true' }, [ikon(PFAD.angebot)]),
      el('p', { klasse: 'sw-leiste-text' }, [
        el('strong', { text: 'Du bearbeitest ein Angebot' }),
        el('span', { klasse: 'sw-leiste-nummer' }),
        el('span', { klasse: 'sw-leiste-erklaerung', text: 'Änderungen landen automatisch in deinen Angeboten.' }),
      ]),
      fertig,
    ]);
    const kopf = document.querySelector('.topbar');
    if (kopf) kopf.after(modusLeiste); else document.body.prepend(modusLeiste);
  }
  modusLeiste.querySelector('.sw-leiste-nummer').textContent = inv?.number ? ` ${inv.number}` : '';
  modusLeiste.hidden = false;
}

// ---------- Neue Serie im Editor (/?neu=serie) ----------
// Ein frischer Entwurf, darüber eine Leiste: erst die Rechnung schreiben, dann „Serie anlegen“.
let serienLeiste = null;
function serienEntwurf() {
  try { return sitzung()?.getItem(SERIE_KEY) ?? null; } catch { return null; }
}
function beendeSerienModus() {
  try { sitzung()?.removeItem(SERIE_KEY); } catch { /* egal */ }
  if (serienLeiste) serienLeiste.hidden = true;
}
function zeigeSerienModus(an) {
  if (!an) { if (serienLeiste) serienLeiste.hidden = true; return; }
  if (!serienLeiste) {
    const los = el('button', { type: 'button', klasse: 'btn btn-primary btn-sm sw-leiste-fertig', text: 'Serie anlegen' });
    los.addEventListener('click', oeffneSerienDialog);
    serienLeiste = el('div', { klasse: 'sw-leiste sw-leiste--serie no-print', role: 'status' }, [
      el('span', { klasse: 'sw-leiste-zeichen', 'aria-hidden': 'true' }, [ikon(PFAD.serie)]),
      el('p', { klasse: 'sw-leiste-text' }, [
        el('strong', { text: 'Neue wiederkehrende Rechnung' }),
        el('span', { klasse: 'sw-leiste-erklaerung', text: 'Schreib die erste Rechnung wie gewohnt. Danach legst du fest, wie oft sie kommt.' }),
      ]),
      los,
    ]);
    const kopf = document.querySelector('.topbar');
    if (kopf) kopf.after(serienLeiste); else document.body.prepend(serienLeiste);
  }
  serienLeiste.hidden = false;
}

let gemerktFn = null;
async function angebotSchliessen(knopf) {
  knopf.disabled = true;
  knopf.setAttribute('aria-busy', 'true');
  try {
    const { store } = leseStoreFn();
    const id = offenesAngebot(store, register);
    if (!store || !id) { location.assign(ROUTEN.seiteAngebote); return; }
    const ergebnis = await angeboteHochladen(store, api);
    if (ergebnis !== true) { zeigeMeldung('Noch nicht gespeichert. Prüf deine Verbindung und tipp gleich noch einmal auf Fertig.'); return; }
    const neu = entferneAngebot(store, register, id);
    register = neu.register;
    speichereRegister();
    const text = JSON.stringify(neu.store);
    try { localStorage.setItem(STORE_KEY, text); } catch { /* beim nächsten Laden aufräumen */ }
    // Die App speichert beim Verlassen ihren Stand: danach gilt der Stand ohne Angebot
    addEventListener('pagehide', () => { try { localStorage.setItem(STORE_KEY, text); } catch { /* egal */ } }, { once: true });
    location.assign(ROUTEN.seiteAngebote);
  } finally {
    knopf.disabled = false;
    knopf.removeAttribute('aria-busy');
  }
}

// ---------- Start ----------
/**
 * Baut die Knöpfe in den Editor ein und beobachtet den Speicherstand (Ampel, Angebots-Modus).
 * @param {{ api, leseStore: () => {text, store}, gemerkt: () => object }} opts
 */
export function startePlus({ api: apiFn, leseStore, gemerkt }) {
  api = apiFn;
  leseStoreFn = leseStore;
  gemerktFn = gemerkt;
  const leiste = document.querySelector('.topbar-actions');
  if (!leiste || document.getElementById('sw-mehr')) return;
  leiste.prepend(baueAmpel(), baueMenue());
  beobachteFenster();

  // /?neu=serie: den frischen Entwurf als Vorlage der neuen Serie merken (übersteht ein Neuladen)
  const neueSerie = nimmNeuHinweis('serie');
  if (neueSerie) { try { sitzung()?.setItem(SERIE_KEY, neueSerie.id); } catch { /* dann ohne Leiste */ } }

  let letzterText = null;
  const blick = () => {
    const { text, store } = leseStoreFn();
    if (!store || text === letzterText) return;
    letzterText = text;
    const inv = store.invoices.find((i) => i.id === store.currentId) ?? null;
    const angebotOffen = offenesAngebot(store, register);
    zeigeAngebotModus(angebotOffen, inv);
    zeigeSerienModus(!angebotOffen && inv && inv.id === serienEntwurf() && inv.status === 'entwurf');
    planeAmpel(inv ? `${inv.id}:${inhaltsHash(inv)}` : null);
  };
  zeigeAmpel('laeuft');
  blick();
  setInterval(blick, BLICK_MS);
  if (offeneMeldung) { zeigeMeldung(offeneMeldung.text, offeneMeldung.link, 10000); offeneMeldung = null; }
}

// Nur für Tests: Zustand setzen bzw. lesen, ohne DOM
export const _test = {
  setzeRegister: (r) => { register = r; },
  setzeApi: (f) => { api = f; },
};
