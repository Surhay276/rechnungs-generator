// Cloud-Brücke: läuft im Editor der Gratis-App, aber nur, wenn der Server sie ausliefert
// (server/konto-seiten.js fügt die Skriptzeile in die Antwort ein, web/ bleibt unverändert).
// Angemeldet: gleicht den Speicherstand der App (localStorage 'rechnungen:v3') mit der Cloud ab.
// Nicht (mehr) angemeldet: weiter zur Anmeldung, danach zurück an dieselbe Stelle. Ohne Konto gibt es die App nicht.
// Phase F (bruecke-plus.js): Prüf-Ampel, „Als Angebot speichern“, „Als wiederkehrende Rechnung“ und
// Angebote im Editor (?angebot=<id>); Angebote gehen an /api/angebote, nie an /api/rechnungen.
// Kundenseite: ?kunde=<id> legt eine neue Rechnung für diesen Kunden an (oder füllt einen leeren Entwurf).
// Rechnungsliste: ?storno=<id> öffnet die Rechnung und startet den Storno der App (bruecke-abschluss.js).
// Angebote: ?rechnung=<id>&aus=angebot zeigt nach „Zur Rechnung machen“ einen kurzen Hinweis.
// Abschluss (bruecke-abschluss.js): Vorprüfung und Ampel vor dem Abschluss, „Mit Saldwell senden“ danach.
// Übernahme der Gastdaten (konto/willkommen.html, localStorage 'saldwell:cloud:uebernahme'):
//   'ja' oder nicht gesetzt: wie bisher, der Stand im Browser wird abgeglichen und hochgeladen.
//   'nein': die Einrichtung hat den Gaststand vor dieser Wahl schon beiseitegelegt
//   (merkeWahl in einrichtung-logik.js, Schlüssel 'saldwell:gast:abgelegt'). Die App startet leer,
//   die Brücke lädt nur das Konto und findet nichts Altes zum Hochladen. Hier ist dafür nichts nötig.
import { api, ApiFehler } from './api.js';
import { originaleHochladen } from './originale-upload.js';
import {
  ladeAngebotsRegister, aktuellesRegister, angeboteVorbereiten, angeboteHochladen, nurRechnungen, startePlus, nimmNeuHinweis,
  raeumeAngeboteNach, behalteAngeboteFuer, zeigeMeldung,
} from './bruecke-plus.js';
import { starteAbschluss, merkeAuftrag } from './bruecke-abschluss.js';
import { ablehnungHinweis } from './abschluss-logik.js';
import { angebotAenderungen, angebotIds, offenesAngebot } from './angebote-editor.js';
import { STORE_KEY, ID_MUSTER, brauchtDetails, mischeCloud, ermittleAenderungen, istLeererEntwurf } from './sync-logik.js';
import {
  leseStore as leseStoreAus, leseGemerkt, schreibeGemerkt, fehlerArt, sendeEinstellungen, sendeKunde, sendeRechnung, merkeGrenze,
} from './cloud-upload.js';
import { rechnungFuerKunde } from './kunden-logik.js';
import { zurAnmeldung as zurAnmeldungWeg } from './anmelde-weg.js';
// Tarife mit ihrer Monatsgrenze (eine Quelle, wie server/daten/grenze.js) für die Hinweise
import { TARIFE, NAECHSTER, ABO_URL, sichereUpgradeUrl } from './tarife.js';

const NEU_GELADEN_KEY = 'saldwell:cloud:neu-geladen';
const PREISE_URL = ABO_URL;
const TAKT_MS = 3000;
// Nach 429 (zu viele Schreibzugriffe) so lange nichts senden
const DROSSEL_PAUSE_MS = 30000;
const KONTAKT = 'kontakt@saldwell.com';

let gemerkt = null;
let letzterText = null;
let laeuft = false;
let gestoppt = false;
// Warum der Abgleich steht: 'abgemeldet' (401), 'nurLesen' (403 read_only) oder 'gesperrt' (andere 403)
let stopGrund = null;
let konflikt = false;
let pauseBis = 0;
// Seit dem letzten Abgleich ist eine Rechnung in der Cloud abgeschlossen worden (Originale gleich hochladen)
let neuAbgeschlossen = false;
// Abgelehnte Abschlüsse, zu denen in dieser Sitzung schon ein Hinweis kam
const ablehnungGezeigt = new Set();

// ---------- kleine DOM-Hilfen (nur textContent, keine Inline-Handler) ----------
function el(tag, eigenschaften = {}, kinder = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(eigenschaften)) {
    if (k === 'text') e.textContent = v;
    else if (k === 'klasse') e.className = v;
    else e.setAttribute(k, v);
  }
  for (const kind of kinder) if (kind) e.append(kind);
  return e;
}

function ladeStil() {
  if (document.querySelector('link[data-saldwell-bruecke]')) return;
  const link = el('link', { rel: 'stylesheet', href: '/konto/css/bruecke.css?v=6', 'data-saldwell-bruecke': '' });
  document.head.append(link);
}

// ---------- Konto-Knopf in der Kopfzeile der App ----------
// Sitzt in .topbar-actions neben Ordner, Zahnrad und Mond (gleiche Klasse icon-btn wie die App),
// damit er nie Formular oder Betragsleiste überdeckt. Nur ohne Kopfzeile schwebt er unten rechts.
const SVG_NS = 'http://www.w3.org/2000/svg';
const IKON = {
  wolke: ['M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z'],
  neu: ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5'], // Lucide rotate-cw
};
function ikon(pfade) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of pfade) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

/** Hängt den Knopf vorne in die Aktionen der Kopfzeile (bruecke-plus setzt Ampel und Menü davor). */
function setzeInKopf(knopf) {
  const leiste = document.querySelector('.topbar-actions');
  const alt = document.getElementById('sw-konto');
  if (alt) alt.replaceWith(knopf);
  else if (leiste) leiste.prepend(knopf);
  else { knopf.classList.add('sw-konto--schwebend'); document.body.append(knopf); }
}

// Wichtige Zustände einmal für Screenreader ansagen (nicht bei jedem Abgleich)
let ansage = null;
let letzteAnsage = '';
function sageAn(text) {
  if (!ansage) {
    ansage = el('span', { klasse: 'sw-nur-sr', role: 'status', 'aria-live': 'polite' });
    document.body.append(ansage);
  }
  if (text === letzteAnsage) return;
  letzteAnsage = text;
  ansage.textContent = text;
}

const TEXTE = {
  laedt: 'Cloud: verbindet…',
  gespeichert: 'Cloud: gespeichert',
  speichert: 'Cloud: speichert…',
  offline: 'Cloud: offline',
  konflikt: 'Cloud: neuere Fassung da',
  bestaetigen: 'Cloud: E-Mail bestätigen',
  lokal: 'Cloud: nur im Browser',
  nurLesen: 'Cloud: nur lesen',
  wartet: 'Cloud: speichert gleich',
};
const ANSAGEN = new Set(['offline', 'konflikt', 'bestaetigen', 'lokal', 'nurLesen']);

let letzterZustand = null;
let menueText = null;
function zeigeAbzeichen(zustand) {
  const text = TEXTE[zustand] ?? TEXTE.gespeichert;
  if (menueText) menueText.textContent = text;
  if (zustand === letzterZustand && document.getElementById('sw-konto')) return;
  letzterZustand = zustand;
  let knopf;
  if (zustand === 'konflikt') {
    knopf = el('button', { type: 'button', klasse: 'icon-btn sw-konto', id: 'sw-konto', 'aria-label': `${text}. Neu laden`, title: `${text}. Tippen zum Neuladen` }, [ikon(IKON.neu)]);
    knopf.addEventListener('click', () => location.reload());
  } else {
    // Auch „E-Mail bestätigen“ führt zur Übersicht: dort gibt es „erneut senden“ (bestaetigen.html braucht ein Token)
    const zusatz = zustand === 'nurLesen' ? 'Als Steuerberater kannst du hier nur lesen' : 'Zur Konto-Übersicht';
    knopf = el('a', { klasse: 'icon-btn sw-konto', id: 'sw-konto', href: '/konto/', 'aria-label': `${text}. ${zusatz}`, title: `${text}. ${zusatz}` }, [ikon(IKON.wolke)]);
  }
  knopf.dataset.zustand = zustand;
  knopf.append(el('span', { klasse: 'sw-konto-punkt', 'aria-hidden': 'true' }));
  setzeInKopf(knopf);
  if (ANSAGEN.has(zustand)) sageAn(text);
}

/**
 * Sitzung fehlt oder ist abgelaufen: zur Anmeldung und danach zurück an dieselbe Stelle (Pfad, Parameter, Anker).
 * Der Stand bleibt im Browser und wird nach der Anmeldung abgeglichen.
 */
function zurAnmeldung() {
  gestoppt = true;
  zurAnmeldungWeg(location);
}

/**
 * Prüft, ob ein Fehler den Abgleich stoppt (abgemeldet, nur lesen, gesperrt), und merkt den Grund.
 * @returns {boolean} true = gestoppt, der Aufrufer gibt false zurück
 */
function stopptAbgleich(err) {
  const art = fehlerArt(err);
  if (art !== 'abgemeldet' && art !== 'nurLesen' && art !== 'gesperrt') return false;
  gestoppt = true;
  // abgemeldet hat Vorrang: dann hilft nur die Anmeldung
  if (stopGrund !== 'abgemeldet') stopGrund = art;
  return true;
}

/** Abzeichen, wenn der Abgleich steht: Anmeldung, „nur lesen“ oder „nur im Browser“. */
function zeigeStopp() {
  if (stopGrund === 'abgemeldet') zurAnmeldung();
  else if (stopGrund === 'nurLesen') zeigeAbzeichen('nurLesen');
  else zeigeAbzeichen('lokal');
}

/** Im Menü „Mehr“ (bruecke-plus) oben: Cloud-Stand und Weg zur Konto-Übersicht. Auf dem Handy der einzige Ort. */
function menueKonto() {
  const menue = document.getElementById('sw-mehr-menue');
  if (!menue || menue.querySelector('.sw-menue-konto')) return;
  menueText = el('span', { klasse: 'sw-menue-konto-stand', text: TEXTE[letzterZustand] ?? TEXTE.gespeichert });
  const punkt = el('a', { klasse: 'sw-menue-punkt sw-menue-konto', role: 'menuitem', tabindex: '-1', href: '/konto/' }, [
    ikon(IKON.wolke),
    el('span', { klasse: 'sw-menue-konto-text' }, [el('span', { text: 'Konto-Übersicht' }), menueText]),
  ]);
  menue.prepend(punkt, el('div', { klasse: 'sw-trenner', role: 'separator' }));
}

let dialog = null;
function zeigeDialog(titel, text, aktion) {
  if (!dialog) {
    dialog = el('dialog', { klasse: 'sw-cloud-dialog', 'aria-labelledby': 'sw-cloud-dialog-titel' });
    document.body.append(dialog);
  }
  const ok = el('button', { type: 'button', klasse: 'sw-cloud-dialog-ok', text: 'Alles klar' });
  ok.addEventListener('click', () => dialog.close());
  dialog.replaceChildren(
    el('h2', { id: 'sw-cloud-dialog-titel', text: titel }),
    el('p', { text }),
    el('div', { klasse: 'sw-cloud-dialog-knoepfe' }, [ok, aktion]),
  );
  if (!dialog.open) {
    try { dialog.showModal(); } catch { dialog.setAttribute('open', ''); }
  }
}

/** Monatsgrenze erreicht (free_limit bei Free, plan_limit bei Plus und Pro): Hinweis je Tarif. */
function zeigeGrenzeHinweis(daten, code) {
  const plan = TARIFE[daten?.plan] ? daten.plan : (code === 'plan_limit' ? 'plus' : 'free');
  const grenze = Number.isInteger(daten?.grenze) ? daten.grenze : TARIFE[plan].grenze;
  const url = sichereUpgradeUrl(daten?.upgradeUrl, PREISE_URL);
  const anfang = `Du hast diesen Monat ${grenze} Rechnungen in der Cloud erstellt. Die Rechnung ist in deinem Browser gespeichert.`;
  const naechster = NAECHSTER[plan];
  if (naechster) {
    const n = TARIFE[naechster];
    zeigeDialog('Rechnung im Browser gespeichert',
      `${anfang} Mit ${n.name} speicherst du bis zu ${n.grenze} Rechnungen im Monat in der Cloud.`,
      el('a', { klasse: 'sw-cloud-dialog-plus', href: url, target: '_blank', rel: 'noopener', text: `${n.name} ansehen` }));
  } else {
    zeigeDialog('Rechnung im Browser gespeichert',
      `${anfang} Wenn du mehr brauchst, schreib uns an ${KONTAKT}.`,
      el('a', { klasse: 'sw-cloud-dialog-plus', href: `mailto:${KONTAKT}`, text: 'E-Mail schreiben' }));
  }
}

/** Zu viele offene Entwürfe in der Cloud: neuer Entwurf bleibt im Browser. */
function zeigeEntwurfHinweis(daten) {
  const grenze = Number.isInteger(daten?.grenze) ? daten.grenze : null;
  const zahl = grenze === null ? 'sehr viele' : String(grenze);
  zeigeDialog('Rechnung im Browser gespeichert',
    `In der Cloud liegen schon ${zahl} offene Entwürfe. Diese Rechnung bleibt in deinem Browser gespeichert. Schließe oder lösche ein paar Entwürfe, dann landet sie beim nächsten Öffnen des Editors in der Cloud.`,
    null);
}

/**
 * Vorübergehender Fehler (offline, Serverfehler, 429 gedrosselt): später erneut versuchen.
 * Bei 429 pausiert der Abgleich eine Weile, damit nicht weiter im Takt gesendet wird.
 */
function voruebergehend(err) {
  if (err.status === 429) {
    pauseBis = Date.now() + DROSSEL_PAUSE_MS;
    return true;
  }
  return fehlerArt(err) === 'voruebergehend';
}

const pausiert = () => Date.now() < pauseBis;

// ---------- Speicher ----------
const leseStore = () => leseStoreAus(localStorage);

// Speicher voll: beim nächsten Mal neu abgleichen
const merke = () => { schreibeGemerkt(localStorage, gemerkt); };

/** Wartet, bis die App ihren Stand geschrieben hat (beim ersten Besuch erst nach dem Start). */
async function warteAufStore() {
  const ende = Date.now() + 4000;
  // Die App speichert 250 ms nach dem Start; etwas mehr abwarten, damit nichts überschrieben wird
  await new Promise((r) => setTimeout(r, 500));
  while (Date.now() < ende) {
    if (leseStore().store) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return Boolean(leseStore().store);
}

/** Steht noch ein Auftrag aus der Adresse (?rechnung=, ?angebot=, ?kunde=, ?neu=) in der URL? */
const AUFTRAEGE = ['rechnung', 'angebot', 'kunde', 'neu', 'storno', 'aus'];
const auftragInAdresse = () => AUFTRAEGE.some((p) => new URL(location.href).searchParams.has(p));

/**
 * Schutz gegen Neuladen in einer Schleife: höchstens zweimal in 30 Sekunden.
 * Ausnahme: ein ausdrücklicher Auftrag aus der Adresse (z. B. ?kunde= kurz nach ?neu=angebot im selben Tab).
 * Der Parameter ist dann schon aus der URL entfernt, das Neuladen kommt also genau einmal und kann keine
 * Schleife bilden. Ohne diese Ausnahme ginge der Auftrag still verloren.
 * @param {{ auftrag?: boolean }} [opts] auftrag: die Änderung stammt aus der Adresse
 */
function darfNeuLaden({ auftrag = false } = {}) {
  const einmalig = auftrag && !auftragInAdresse();
  try {
    const jetzt = Date.now();
    const liste = (JSON.parse(sessionStorage.getItem(NEU_GELADEN_KEY)) ?? []).filter((t) => jetzt - t < 30000);
    if (liste.length >= 2 && !einmalig) return false;
    liste.push(jetzt);
    sessionStorage.setItem(NEU_GELADEN_KEY, JSON.stringify(liste));
    return true;
  } catch {
    return einmalig;
  }
}

/**
 * Adresse des Editors für Angemeldete: nie ganz ohne Query. Der Server leitet / ohne Query bei gültiger
 * Sitzung in die Übersicht um (server/konto-seiten.js); ein Neuladen (auch durch die Brücke selbst)
 * soll aber im Editor bleiben. Darum steht dann ?editor in der Adresse.
 */
function editorAdresse(url) {
  url.searchParams.delete('editor');
  const rest = url.searchParams.toString();
  return `${url.pathname}${rest ? `?${rest}` : '?editor'}${url.hash}`;
}

/** Setzt ?editor, wenn die Adresse gerade keine Query hat (nach start.js, das ?neu= schon entfernt). */
function markiereEditor() {
  if (location.search) return;
  try { history.replaceState(history.state, '', editorAdresse(new URL(location.href))); } catch { /* egal */ }
}

function entferneParameter() {
  const url = new URL(location.href);
  if (!AUFTRAEGE.some((p) => url.searchParams.has(p))) return;
  url.searchParams.delete('rechnung');
  url.searchParams.delete('angebot');
  url.searchParams.delete('kunde');
  url.searchParams.delete('neu'); // räumt start.js schon ab; sicher ist sicher vor einem Neuladen
  url.searchParams.delete('storno');
  url.searchParams.delete('aus');
  history.replaceState(history.state, '', editorAdresse(url));
}

// ---------- Laden aus der Cloud ----------
async function ladeAusCloud(nutzer) {
  const { store } = leseStore();
  if (!store) return false;
  const [liste, kunden, firma] = await Promise.all([
    api('GET', '/api/rechnungen'), api('GET', '/api/kunden'), api('GET', '/api/firma'),
  ]);
  const zeilen = Array.isArray(liste?.rechnungen) ? liste.rechnungen : [];
  const ids = brauchtDetails(store, zeilen, gemerkt);
  const details = await Promise.all(ids.map((id) => api('GET', `/api/rechnungen/${encodeURIComponent(id)}`).catch(() => null)));
  const alleGeladen = details.every(Boolean);
  const ergebnis = mischeCloud(store, {
    rechnungen: details.filter(Boolean),
    liste: alleGeladen ? zeilen : undefined, // Löschungen nur bei vollständigem Stand
    kunden: Array.isArray(kunden?.kunden) ? kunden.kunden : undefined,
    firma,
  }, gemerkt);
  gemerkt = ergebnis.gemerkt;
  let { geaendert } = ergebnis;
  let neu = ergebnis.store;

  const registerVorher = structuredClone(aktuellesRegister());
  // ?angebot=<id>: Angebot zum Bearbeiten in den Editor legen; nicht mehr offene Angebote aufräumen
  // /?neu=angebot (web/js/start.js hat schon einen frischen Entwurf angelegt): daraus wird das neue Angebot
  const angebotWunsch = new URL(location.href).searchParams.get('angebot');
  const neuesAngebot = nimmNeuHinweis('angebot');
  const plus = await angeboteVorbereiten(neu, {
    api, nutzer, angebot: angebotWunsch, neu: neuesAngebot, bekannt: (id) => Boolean(gemerkt?.rechnungen?.[id]),
  });
  if (plus.geaendert) { neu = plus.store; geaendert = true; }

  // ?rechnung=<id>: diese Rechnung im Editor öffnen; ?storno=<id>: öffnen und danach den Storno starten
  const adresse = new URL(location.href).searchParams;
  const stornoId = adresse.get('storno');
  const gewuenscht = adresse.get('rechnung') ?? (stornoId && ID_MUSTER.test(stornoId) ? stornoId : null);
  if (gewuenscht && stornoId === gewuenscht) merkeAuftrag({ art: 'storno', id: gewuenscht });
  else if (gewuenscht && adresse.get('aus') === 'angebot') merkeAuftrag({ art: 'ausAngebot', id: gewuenscht });
  if (gewuenscht) {
    if (neu.invoices.some((i) => i.id === gewuenscht) && neu.currentId !== gewuenscht) {
      neu.currentId = gewuenscht;
      geaendert = true;
      const auf = raeumeAngeboteNach(neu); // ein eben noch offenes Angebot gleich mit aufräumen
      if (auf.geaendert) neu = auf.store;
    }
  }
  // ?kunde=<id> (Kundenseite „Rechnung schreiben“): neue Rechnung für diesen Kunden anlegen
  const kundeId = new URL(location.href).searchParams.get('kunde');
  if (kundeId && !gewuenscht) {
    const mitKunde = await rechnungFuerKundeAnlegen(neu, kundeId);
    if (mitKunde) {
      neu = mitKunde;
      geaendert = true;
      // Ein eben noch offenes Angebot (z. B. von ?neu=angebot) ist jetzt nicht mehr offen: gleich aufräumen
      const auf = raeumeAngeboteNach(neu);
      if (auf.geaendert) neu = auf.store;
    }
  }
  // Ein Auftrag aus der Adresse darf auch kurz nach einem anderen Neuladen noch neu laden (darfNeuLaden)
  const auftrag = Boolean(angebotWunsch || neuesAngebot || gewuenscht || kundeId);
  entferneParameter();
  merke();

  if (geaendert && darfNeuLaden({ auftrag })) {
    const text = JSON.stringify(neu);
    try {
      localStorage.setItem(STORE_KEY, text);
    } catch {
      behalteAngeboteFuer(store, registerVorher);
      return false; // Speicher voll: lieber nichts ändern
    }
    // Falls die App beim Verlassen noch speichert, gewinnt der gemischte Stand
    addEventListener('pagehide', () => { try { localStorage.setItem(STORE_KEY, text); } catch { /* egal */ } }, { once: true });
    location.reload();
    return true;
  }
  // Nicht neu geladen: die App läuft mit dem alten Stand weiter, dessen Angebote bleiben Angebote
  if (geaendert) behalteAngeboteFuer(store, registerVorher);
  return false;
}

/**
 * Neue Rechnung wie „Neue Rechnung“ im Editor (newInvoice aus web/js/store.js), Kunde wie aus der Auswahl.
 * store.js wird mit der Versionsnummer der Seite geladen: dieselbe Modul-Instanz wie in der App.
 */
async function rechnungFuerKundeAnlegen(store, kundeId) {
  const version = document.querySelector('meta[name="app-version"]')?.content;
  if (!version || !/^\d+$/.test(version)) return null;
  try {
    const { newInvoice, emptyCustomer } = await import(`/js/store.js?v=${version}`);
    // Angebote (auch ein frisch angelegtes, noch leeres) bleiben Angebote
    return rechnungFuerKunde(store, kundeId, {
      neueRechnung: newInvoice, leererKunde: emptyCustomer, istLeer: istLeererEntwurf, angebote: angebotIds(aktuellesRegister()),
    });
  } catch {
    return null; // Editor ohne passenden Store: einfach normal öffnen
  }
}

// ---------- Hochladen ----------
async function ladeRechnungHoch(r, zweiterVersuch = false) {
  try {
    const vorher = gemerkt.rechnungen[r.id]?.status;
    await sendeRechnung(api, gemerkt, r);
    // Eben abgeschlossen: Originale gleich danach hochladen, nicht erst im 30-Sekunden-Takt
    if (r.data.status === 'erstellt' && vorher !== 'erstellt') neuAbgeschlossen = true;
    return true;
  } catch (err) {
    if (!(err instanceof ApiFehler)) throw err;
    const alt = gemerkt.rechnungen[r.id] ?? { v: null };
    if (err.status === 404 && r.version != null && !zweiterVersuch) {
      // In der Cloud gelöscht, im Browser noch da: neu anlegen
      return ladeRechnungHoch({ ...r, version: null }, true);
    }
    if (err.status === 409 && err.code === 'locked') {
      gemerkt.rechnungen[r.id] = { ...alt, h: r.hash, status: 'erstellt' };
      return true;
    }
    if (err.status === 409 && err.code === 'conflict') {
      let aktuell = err.daten?.aktuell;
      if (!aktuell) aktuell = await api('GET', `/api/rechnungen/${encodeURIComponent(r.id)}`).catch(() => null);
      if (!aktuell) return false;
      const cloudNeuer = Number(aktuell.data?.updatedAt ?? 0) > Number(r.data.updatedAt ?? 0);
      if (cloudNeuer || zweiterVersuch) {
        // Cloud gewinnt: nicht überschreiben. Alte Version behalten, damit das Neuladen die Cloud-Fassung holt.
        gemerkt.rechnungen[r.id] = { ...alt, h: r.hash };
        konflikt = true;
        return true;
      }
      return ladeRechnungHoch({ ...r, version: aktuell.version }, true);
    }
    if (err.status === 402 && (err.code === 'free_limit' || err.code === 'plan_limit' || err.code === 'draft_limit')) {
      // Rechnung bleibt im Browser; beim nächsten Seitenaufruf neuer Versuch (siehe start)
      if (merkeGrenze(gemerkt, r)) {
        if (err.code === 'draft_limit') zeigeEntwurfHinweis(err.daten);
        else zeigeGrenzeHinweis(err.daten, err.code);
      }
      return true;
    }
    if (stopptAbgleich(err)) return false;
    if (voruebergehend(err)) return false;
    // Sonstige Ablehnung (z. B. ungültige Daten): nicht im Takt wiederholen
    gemerkt.rechnungen[r.id] = { ...alt, h: r.hash };
    // Abschluss abgelehnt (Nummer vergeben, Storno-Bezug …): sichtbar machen und markieren,
    // beim nächsten Öffnen des Editors versucht die Brücke es noch einmal (siehe start)
    const hinweis = ablehnungHinweis({ status: err.status, code: err.code, meldung: err.message }, r.data);
    if (hinweis) {
      gemerkt.rechnungen[r.id].abgelehnt = err.code || String(err.status);
      if (!ablehnungGezeigt.has(r.id)) { ablehnungGezeigt.add(r.id); zeigeMeldung(hinweis, null, 15000); }
    }
    return true;
  }
}

async function ladeKundeHoch(k, zweiterVersuch = false) {
  try {
    await sendeKunde(api, gemerkt, k);
    return true;
  } catch (err) {
    if (!(err instanceof ApiFehler)) throw err;
    if (err.status === 404 && k.version != null && !zweiterVersuch) return ladeKundeHoch({ ...k, version: null }, true);
    if (err.status === 409 && !zweiterVersuch) {
      let version = err.daten?.aktuell?.version;
      if (version == null) {
        const alle = await api('GET', '/api/kunden').catch(() => null);
        version = alle?.kunden?.find((x) => x.clientId === k.id)?.version;
      }
      if (version != null) return ladeKundeHoch({ ...k, version }, true);
    }
    if (stopptAbgleich(err)) return false;
    if (voruebergehend(err)) return false;
    gemerkt.kunden[k.id] = { v: gemerkt.kunden[k.id]?.v ?? null, h: k.hash };
    return true;
  }
}

async function loesche(art, id) {
  const bereich = art === 'rechnungen' ? gemerkt.rechnungen : gemerkt.kunden;
  try {
    await api('DELETE', `/api/${art}/${encodeURIComponent(id)}`);
  } catch (err) {
    if (!(err instanceof ApiFehler)) throw err;
    if (err.status === 409 && art === 'rechnungen') { bereich[id] = { ...bereich[id], status: 'erstellt' }; return true; }
    if (stopptAbgleich(err)) return false;
    if (voruebergehend(err)) return false;
    // 404 und andere: nicht weiter nachverfolgen
  }
  delete bereich[id];
  return true;
}

async function ladeEinstellungenHoch(e, zweiterVersuch = false) {
  try {
    await sendeEinstellungen(api, gemerkt, e);
    return true;
  } catch (err) {
    if (!(err instanceof ApiFehler)) throw err;
    if (err.status === 409 && !zweiterVersuch) {
      let version = err.daten?.aktuell?.version;
      if (version == null) version = (await api('GET', '/api/firma').catch(() => null))?.settingsVersion;
      if (version != null) return ladeEinstellungenHoch({ ...e, version }, true);
    }
    if (stopptAbgleich(err)) return false;
    if (voruebergehend(err)) return false;
    gemerkt.einstellungen = { v: gemerkt.einstellungen?.v ?? null, h: e.hash };
    return true;
  }
}

async function abgleich() {
  if (laeuft || gestoppt || pausiert()) return;
  const { text, store } = leseStore();
  if (!store || text === letzterText) return;
  laeuft = true;
  try {
    // Angebote, die gerade im Editor liegen, sind keine Rechnungen: eigener Weg nach /api/angebote
    const a = ermittleAenderungen(nurRechnungen(store), gemerkt);
    const angebote = angebotAenderungen(store, aktuellesRegister()).length;
    const anzahl = a.rechnungen.length + a.kunden.length + a.loeschen.rechnungen.length + a.loeschen.kunden.length + (a.einstellungen ? 1 : 0) + angebote;
    if (anzahl) zeigeAbzeichen('speichert');
    let alles = true;
    // Einstellungen und Kunden zuerst, dann Rechnungen
    // Nach 429 nichts mehr senden: der Rest kommt nach der Pause dran
    const schritte = [
      ...(a.einstellungen ? [() => ladeEinstellungenHoch(a.einstellungen)] : []),
      ...a.kunden.map((k) => () => ladeKundeHoch(k)),
      ...a.rechnungen.map((r) => () => ladeRechnungHoch(r)),
      ...a.loeschen.kunden.map((id) => () => loesche('kunden', id)),
      ...a.loeschen.rechnungen.map((id) => () => loesche('rechnungen', id)),
      ...(angebote ? [async () => {
        const r = await angeboteHochladen(store, api);
        if (r === 'gestoppt') { gestoppt = true; stopGrund ??= 'gesperrt'; return false; }
        return r;
      }] : []),
    ];
    for (const schritt of schritte) {
      if (gestoppt || pausiert()) { alles = false; break; }
      alles = (await schritt()) && alles;
    }
    merke();
    if (alles) letzterText = text;
    if (neuAbgeschlossen) { neuAbgeschlossen = false; originaleAbgleich(); }
    if (gestoppt) zeigeStopp();
    else if (konflikt) zeigeAbzeichen('konflikt');
    else if (pausiert()) zeigeAbzeichen('wartet');
    else zeigeAbzeichen(alles ? 'gespeichert' : 'offline');
  } catch {
    zeigeAbzeichen('offline');
  } finally {
    laeuft = false;
  }
}

/**
 * Sofort abgleichen (z. B. vor dem Wechsel zur Sende-Seite): wartet einen laufenden Abgleich ab
 * und gleicht danach den aktuellen Stand ab.
 */
async function abgleichJetzt() {
  const ende = Date.now() + 5000;
  while (laeuft && Date.now() < ende) await new Promise((r) => { setTimeout(r, 100); });
  return abgleich();
}

// ---------- Originale ins GoBD-Archiv ----------
// PDF und XML entstehen oft erst nach dem Abschluss (beim Export). Deshalb eigener, ruhiger Takt,
// unabhängig davon, ob sich der Store geändert hat. Nur Rechnungen, die der Server als abgeschlossen kennt.
// Zusätzlich gleich nach einem Abschluss (abgleich) und beim Verlassen der Seite ein letzter Versuch.
const ORIGINALE_TAKT_MS = 30_000;
let laeuftUpload = false;

async function originaleAbgleich() {
  if (laeuftUpload || gestoppt || pausiert() || !gemerkt) return;
  const fertig = Object.entries(gemerkt.rechnungen).filter(([, g]) => g?.status === 'erstellt').map(([id]) => id);
  if (!fertig.length) return;
  laeuftUpload = true;
  try {
    await originaleHochladen({ abgeschlossen: fertig });
  } catch {
    // nächster Versuch im nächsten Takt
  } finally {
    laeuftUpload = false;
  }
}

// ---------- Start ----------
async function start() {
  ladeStil();
  let ich;
  try {
    ich = await api('GET', '/api/konto/ich');
  } catch (err) {
    if (err instanceof ApiFehler && err.status === 401) zurAnmeldung();
    return; // offline: die App läuft mit dem Stand im Browser weiter
  }
  if (!ich?.user?.id) { zurAnmeldung(); return; }
  markiereEditor();
  if (!ich.user.emailVerified) { zeigeAbzeichen('bestaetigen'); return; }
  zeigeAbzeichen('laedt');

  if (!(await warteAufStore())) { zeigeAbzeichen('offline'); return; }
  gemerkt = leseGemerkt(localStorage, ich.user.id);
  // Wegen einer Grenze (Monat oder Entwürfe) abgelehnte Rechnungen bei jedem Seitenaufruf einmal neu versuchen
  // Ebenso abgelehnte Abschlüsse (abgelehnt): der Hinweis erscheint dann noch einmal, die Rechnung bleibt markiert
  for (const g of Object.values(gemerkt.rechnungen)) {
    if (g.limit) { g.h = null; delete g.limit; }
    if (g.abgelehnt) { g.h = null; delete g.abgelehnt; }
  }
  // Angebote im Speicherstand kennen, bevor irgendetwas hochgeladen wird
  ladeAngebotsRegister(ich.user.id);

  try {
    if (await ladeAusCloud(ich.user.id)) return; // Seite lädt neu
  } catch (err) {
    if (err instanceof ApiFehler && fehlerArt(err) === 'abgemeldet') { zurAnmeldung(); return; }
    zeigeAbzeichen('offline');
  }
  startePlus({ api, leseStore, gemerkt: () => gemerkt });
  menueKonto();
  starteAbschluss({
    api,
    leseStore,
    abgleichJetzt,
    darfSenden: () => !gestoppt,
    istAngebot: (store) => Boolean(offenesAngebot(store, aktuellesRegister())),
    zeigeMeldung,
  });
  await abgleich();
  setInterval(abgleich, TAKT_MS);
  originaleAbgleich();
  setInterval(originaleAbgleich, ORIGINALE_TAKT_MS);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { abgleich(); originaleAbgleich(); } });
  addEventListener('pagehide', () => { abgleich(); originaleAbgleich(); });
  // Letzter Abgleich vor dem Abmelden (navigation.js abmelden(), falls es auf dieser Seite läuft)
  globalThis.saldwellLetzterAbgleich = () => abgleich();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { start(); }, { once: true });
else start();
