// Konto-Übersicht (Dashboard), gleiche Bausteine wie die Gast-Startseite: Gruß mit Hauptaktion, drei Kennzahlen
// mit rundem Symbol, darunter 2 : 1 „Als Nächstes“ und Einrichtung bzw. Cloud-Backup, letzte Rechnungen.
// Welche Bereiche zu sehen sind, stellt die Person unter „Anpassen“ ein (ansicht.js). Daten mitbringen (Umzug) steht unter Einstellungen (umzug.js). Zahlen aus GET /api/dashboard (server/dashboard/README.md).
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api, ApiFehler } from './api.js';
import { zurAnmeldung as geheZurAnmeldung } from './anmelde-weg.js';
import { ich, zeigeBackupMini } from './navigation.js';
import {
  planName, gruss, monatsName, summenText, nurEuroCent, rechnungenText, statusSatz,
  zeilenStatus, zeilenZiel, naechsteSchritte, backupTexte, datumText, leereSchritte,
} from './dashboard-logik.js';
import { einblendenFolge, zaehleHoch } from './bewegung.js';
import { zeigeFehler as zeigeFehlerBox, versteckeFehler, freundlicherFehler } from './zustaende.js';
import { zeigeEinrichtung } from './einrichtung-karte.js';
import { starteAnsicht, uebernimmAnsicht } from './ansicht.js';
import { gastFirmaOffen, uebernimmGastFirma } from './gast-uebernahme.js';
import { ikon } from './ikonen.js';
import { ladeMitCache, hatCache, kontoGewechselt } from './zwischenspeicher.js';
import { planSprung } from './merker.js';

const $ = (id) => document.getElementById(id);
const DASHBOARD = '/api/dashboard';

function el(tag, eigenschaften = {}, kinder = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(eigenschaften)) {
    if (k === 'text') e.textContent = v;
    else if (k === 'klasse') e.className = v;
    else e.setAttribute(k, v);
  }
  for (const kind of kinder) if (kind != null) e.append(kind);
  return e;
}

// Lucide-Symbole je Hinweis (konto/js/ikonen.js)
const SCHRITT_IKONEN = {
  email: 'mail',
  ueberfaellig: 'clock',
  ungesendet: 'send',
  entwuerfe: 'file-pen',
  angebote: 'file-pen-line', // Angebot wie in der Navigation
  backup: 'cloud',
  serien: 'repeat',
  erinnerungen: 'bell',
};
// Ton des runden Symbols: Uhr warm, Senden und Entwürfe neutral, sonst Markenton
const SCHRITT_TON = { ueberfaellig: 'warnung', serien: 'warnung', ungesendet: 'neutral', entwuerfe: 'neutral', angebote: 'neutral' };

// Rücksprung nach der Anmeldung auf genau diese Adresse (mit Query und Anker)
const zurAnmeldung = () => geheZurAnmeldung();

/** Fehler mit „Nochmal versuchen“ (gemeinsames Muster aus zustaende.js). */
function zeigeFehler(text, nochmal = () => location.reload()) {
  zeigeFehlerBox($('fehler'), { text, nochmal });
}

/** Bereiche, die nur mit geladenen Zahlen Sinn ergeben: bei einem Fehler weg statt endloser Platzhalter. */
const DATEN_BEREICHE = ['kacheln', 'schritte-karte', 'nutzung-karte', 'rechnungen-karte'];
function zeigeDatenBereiche(an) {
  for (const id of DATEN_BEREICHE) $(id).classList.toggle('d-weg', !an);
}

// ---------- Bestätigung ----------
$('erneut-senden').addEventListener('click', async () => {
  const knopf = $('erneut-senden');
  const meldung = $('erneut-meldung');
  knopf.setAttribute('aria-busy', 'true');
  knopf.disabled = true;
  try {
    await api('POST', '/api/konto/bestaetigung-erneut');
    meldung.textContent = 'Neue Mail ist unterwegs. Schau auch im Spam-Ordner nach.';
  } catch (err) {
    meldung.textContent = err instanceof ApiFehler && err.status === 429
      ? 'Bitte warte ein paar Minuten.'
      : 'Das hat nicht geklappt. Versuch es gleich noch einmal.';
    knopf.disabled = false;
  } finally {
    knopf.removeAttribute('aria-busy');
  }
});

// ---------- Kennzahlen ----------
const EURO = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });

// ruhig: Stand aus dem Zwischenspeicher oder frisches Neuzeichnen. Dann ohne Hochzählen und Einblenden,
// die Zahlen stehen sofort da (Wiederholte Bewegung beim Seitenwechsel wirkt unruhig).
function zeigeKachel(name, wert, ruhig = false) {
  const betrag = $(`${name}-betrag`);
  const endText = summenText(wert?.summen);
  const cent = nurEuroCent(wert?.summen);
  // Nur reine Euro-Beträge zählen hoch (gemeinsames zaehleHoch, ganze Cent); der Endtext ist exakt summenText
  if (cent == null || cent === 0) { betrag.dataset.cent = '0'; betrag.textContent = endText; return zeigeAnzahl(name, wert); }
  if (ruhig) { betrag.dataset.cent = String(cent); betrag.classList.add('zahl'); betrag.textContent = endText; return zeigeAnzahl(name, wert); }
  if (betrag.firstElementChild) betrag.replaceChildren(); // Platzhalter weg, Höhe hält min-height
  zaehleHoch(betrag, cent, (c) => (c === cent ? endText : EURO.format(c / 100)));
  zeigeAnzahl(name, wert);
}

function zeigeAnzahl(name, wert) {
  $(`${name}-anzahl`).textContent = rechnungenText(wert?.anzahl);
}

function zeigeKennzahlen(d, ruhig = false) {
  const k = d.kennzahlen ?? {};
  zeigeKachel('offen', k.offen, ruhig);
  zeigeKachel('ueberfaellig', k.ueberfaellig, ruhig);
  zeigeKachel('bezahlt', k.bezahltMonat, ruhig);
  const monat = monatsName(d.monat);
  if (monat) $('bezahlt-titel').textContent = `Bezahlt im ${monat}`;
  // Nur "Überfällig" bekommt Farbe, und nur über 0
  $('kachel-ueberfaellig').classList.toggle('ist-warnung', (Number(k.ueberfaellig?.anzahl) || 0) > 0);
  if (!ruhig && !$('kacheln').classList.contains('ist-geladen')) einblendenFolge($('kacheln'));
  $('kacheln').classList.add('ist-geladen');
}

// ---------- Nächste Schritte ----------
function zeigeSchritte(d, optionen, ruhig = false) {
  const schritte = naechsteSchritte(d, optionen);
  const liste = $('schritte');
  if (!schritte.length) {
    // Leer: kein Kasten, Häkchen im Kreis, Titel und eine Zeile
    const leer = leereSchritte(d, optionen);
    liste.replaceChildren(el('li', { klasse: 'd-schritte-leer' }, [
      el('span', { klasse: `d-ikon d-ikon--${leer.ton}`, 'aria-hidden': 'true' }, [ikon(leer.ton === 'warnung' ? 'triangle-alert' : 'check')]),
      el('span', { klasse: 'd-schritte-leer-titel', text: leer.titel }),
      leer.text ? el('span', { klasse: 'd-schritte-leer-text', text: leer.text }) : null,
    ]));
    if (!ruhig) einblendenFolge(liste);
    return;
  }
  // Eine Zeile je Hinweis: rundes Symbol, kurzer Satz, rechts das Verb als Link. Die ganze Zeile ist der Link.
  liste.replaceChildren(...schritte.map((s) => {
    const ton = SCHRITT_TON[s.key];
    const link = el('a', { klasse: 'd-schritt', href: s.href }, [
      el('span', { klasse: ton ? `d-ikon d-ikon--${ton}` : 'd-ikon', 'aria-hidden': 'true' }, [ikon(SCHRITT_IKONEN[s.key] ?? 'info')]),
      el('span', { klasse: 'd-schritt-text', text: s.text }),
      el('span', { klasse: 'd-schritt-aktion', text: s.link }),
    ]);
    if (/^https:/.test(s.href)) { link.target = '_blank'; link.rel = 'noopener'; }
    if (s.schreibt) link.setAttribute('data-schreibt', '');
    return el('li', {}, [link]);
  }));
  if (!ruhig) einblendenFolge(liste);
}

// ---------- Backup ----------
function zeigeBackup(d, ruhig = false) {
  const t = backupTexte(d.backup, d.naechsterReset);
  $('nutzung-text').textContent = t.zahl;
  $('nutzung-hinweis').textContent = t.zeile;
  const balken = $('nutzung-balken');
  balken.setAttribute('aria-valuemax', String(t.grenze));
  balken.setAttribute('aria-valuenow', String(t.genutzt));
  balken.setAttribute('aria-valuetext', `${t.kurz} gesichert`);
  balken.classList.toggle('ist-voll', t.voll);
  balken.title = t.hinweis;
  const fuellung = $('nutzung-fuellung');
  if (ruhig) {
    // Sofort auf die Breite, ohne Übergang
    fuellung.style.transition = 'none';
    fuellung.style.width = `${t.prozent}%`;
    void fuellung.offsetWidth;
    fuellung.style.transition = '';
  } else {
    // Breite erst im nächsten Bild setzen, damit der Balken sichtbar wächst
    requestAnimationFrame(() => { fuellung.style.width = `${t.prozent}%`; });
  }

  // Der Tarif-Hinweis steht wie auf allen Seiten nur in der Tarif-Karte der Navigation (upgrade-ui.js):
  // höchstens ein Hinweis pro Bildschirm, hier also kein zweiter Link. Die Zahlen sind dieselben wie
  // GET /api/nutzung (server/dashboard/README.md), daher keine eigene Anfrage der Navigation.
  if (d.backup) zeigeBackupMini({ ...d.backup, monat: d.monat });
}

// ---------- Letzte Rechnungen ----------
function zeigeLetzte(liste, ruhig = false) {
  const ul = $('rechnungen-liste');
  if (!liste.length) {
    ul.replaceChildren();
    ul.hidden = true;
    $('rechnungen-leer').hidden = false;
    return;
  }
  $('rechnungen-leer').hidden = true;
  ul.hidden = false;
  ul.replaceChildren(...liste.map((r) => {
    const status = zeilenStatus(r);
    const ziel = zeilenZiel(r);
    const datum = r.status === 'erstellt' && r.dueDate ? `fällig ${datumText(r.dueDate)}` : datumText(r.issueDate);
    // Raster: Kunde und Nummer links, Datum, Betrag, Status (am Handy zweizeilig, Datum entfällt)
    const a = el('a', { klasse: 'd-zeile', href: ziel.href }, [
      el('span', { klasse: 'd-zeile-kunde', text: r.customerName || 'Kein Kunde' }),
      el('span', { klasse: 'd-zeile-nummer', text: r.number || 'ohne Nummer' }),
      el('span', { klasse: 'd-zeile-datum', text: datum }),
      el('span', { klasse: 'd-zeile-betrag', text: r.totalGrossCents == null ? '' : summenText({ [r.currency || 'EUR']: r.totalGrossCents }) }),
      el('span', { klasse: 'd-zeile-status' }, [el('span', { klasse: `k-chip k-chip--${status.art}`, text: status.text })]),
    ]);
    // Kein aria-label: der Name kommt aus dem sichtbaren Text (Kunde, Nummer, Datum, Betrag, Status), WCAG 2.5.3
    if (ziel.schreibt) a.setAttribute('data-schreibt', '');
    return el('li', {}, [a]);
  }));
  if (!ruhig) einblendenFolge(ul);
}

// ---------- Laden ----------
let optionen = { emailBestaetigt: true, nurLesen: false };

/**
 * Fokus beim Neuzeichnen behalten: Stand der Fokus auf einem Link in container, bekommt ihn danach
 * der Link an derselben Stelle (die Listen werden ersetzt, nicht umgebaut).
 */
function mitFokus(container, zeichne) {
  const vorher = [...container.querySelectorAll('a')];
  const i = vorher.indexOf(document.activeElement);
  zeichne();
  if (i < 0) return;
  const nachher = [...container.querySelectorAll('a')];
  nachher[Math.min(i, nachher.length - 1)]?.focus({ preventScroll: true });
}

function zeigeDashboard(d, ruhig = false) {
  versteckeFehler($('fehler'));
  // Ansicht kommt mit dem Dashboard (keine eigene Anfrage mehr, ansicht.js)
  if (d?.ansicht) uebernimmAnsicht(d.ansicht);
  zeigeDatenBereiche(true);
  $('d-satz').textContent = statusSatz(d, optionen);
  zeigeKennzahlen(d, ruhig);
  mitFokus($('schritte'), () => zeigeSchritte(d, optionen, ruhig));
  zeigeBackup(d, ruhig);
  mitFokus($('rechnungen-liste'), () => zeigeLetzte(Array.isArray(d.letzte) ? d.letzte : [], ruhig));
}

async function ladeDashboard() {
  try {
    // Aus dem Zwischenspeicher: sofort und ohne Bewegung; weicht der frische Stand ab, ruhig neu zeichnen
    const ausSpeicher = hatCache(DASHBOARD);
    const d = await ladeMitCache(DASHBOARD, {
      beiFrisch: (neu) => zeigeDashboard(neu, true),
      beiFehler: (err) => { if (err instanceof ApiFehler && err.status === 401) zurAnmeldung(); },
    });
    zeigeDashboard(d, ausSpeicher);
  } catch (err) {
    if (err instanceof ApiFehler && err.status === 401) { zurAnmeldung(); return; }
    $('d-satz').textContent = '';
    zeigeDatenBereiche(false);
    zeigeFehler(freundlicherFehler(err, 'Die Übersicht konnte gerade nicht geladen werden.'), ladeDashboard);
  }
}

/** Ohne bestätigte E-Mail gibt es keine Cloud-Zahlen: ruhiger Zustand statt Skeletten. */
function zeigeUnbestaetigt() {
  $('bestaetigen').hidden = false;
  $('d-satz').textContent = 'Bestätige noch deine E-Mail-Adresse.';
  for (const name of ['offen', 'ueberfaellig', 'bezahlt']) {
    $(`${name}-betrag`).textContent = summenText({});
    $(`${name}-anzahl`).textContent = rechnungenText(0);
  }
  // Der Bestätigungskasten sagt schon, was zu tun ist: keine zweite Karte mit demselben Hinweis
  $('schritte-karte').hidden = true;
  $('nutzung-karte').hidden = true;
  zeigeLetzte([]);
}

/**
 * Firmendaten aus der Gratis-App (Gast) zuerst ins Konto, dann rechnet die Karte: sonst stünde
 * „Deine Firmendaten“ kurz als offen da, obwohl sie schon eingegeben sind.
 */
async function gastFirmaZuerst(konto) {
  const nutzer = konto.user?.id;
  if (!konto.user?.emailVerified || konto.company?.role === 'accountant' || !gastFirmaOffen(localStorage, nutzer)) return;
  const firma = await api('GET', '/api/firma').catch(() => null);
  if (!firma) return;
  const neu = await uebernimmGastFirma({ api, storage: localStorage, nutzer, cloudFirma: firma });
  const name = String(neu?.settings?.company?.name ?? '').trim();
  if (name) $('firma').textContent = name;
}

/** Einrichtungs-Karte des Onboardings (konto/js/einrichtung-karte.js). */
async function zeigeEinrichtungKarte(konto) {
  try {
    await gastFirmaZuerst(konto);
    await zeigeEinrichtung($('einrichtung'), konto);
  } catch { /* Karte ist optional */ }
}

// ---------- Start ----------
// Andere Firma oder anderes Konto als im Zwischenspeicher (z. B. Wechsel in einem anderen Tab): neu laden
kontoGewechselt(() => location.reload());

async function start() {
  // Gruß gleich setzen, nicht erst nach /api/konto/ich: die Überschrift wechselt so vor dem ersten Zeichnen
  $('titel').textContent = gruss();
  let konto;
  try {
    konto = await ich();
  } catch (err) {
    if (err instanceof ApiFehler && err.status === 401) { zurAnmeldung(); return; }
    $('d-satz').textContent = '';
    zeigeDatenBereiche(false);
    $('inhalt').removeAttribute('aria-busy');
    zeigeFehler(freundlicherFehler(err, 'Dein Konto konnte gerade nicht geladen werden.'));
    return;
  }
  // Auf der Website einen Tarif gewählt (?plan= bei der Registrierung): einmal zur Abo-Seite (merker.js)
  const abo = planSprung(konto);
  if (abo) { location.assign(abo); return; }
  $('email').textContent = konto.user?.email ?? '';
  $('firma').textContent = konto.company?.name || 'Deine Firma';
  const nurLesen = konto.company?.role === 'accountant';
  // Steuerberatung: statt des Tarifs kurz die Rolle
  $('plan').textContent = nurLesen ? 'Nur lesen' : planName(konto.company?.plan);
  $('plan').hidden = !$('plan').textContent;
  // Steuerberater: Export ist der Hauptweg (schreibende Knöpfe blendet konto.css über data-schreibt aus)
  $('export-link').hidden = !nurLesen;
  optionen = { emailBestaetigt: Boolean(konto.user?.emailVerified), nurLesen };
  starteAnsicht(konto);
  zeigeEinrichtungKarte(konto);

  if (!konto.user?.emailVerified) { zeigeUnbestaetigt(); $('inhalt').removeAttribute('aria-busy'); return; }
  await ladeDashboard();
  $('inhalt').removeAttribute('aria-busy');
}

start();
