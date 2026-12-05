// Konto-Übersicht (Dashboard), ruhig wie Qonto: Gruß mit Hauptaktion, drei kleine Kennzahlen,
// „Als Nächstes“ als kompakte Liste, letzte Rechnungen, Cloud-Backup als eine Zeile. Daten mitbringen (Umzug) steht unter Einstellungen (umzug.js). Zahlen aus GET /api/dashboard (server/dashboard/README.md).
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api, ApiFehler } from './api.js';
import { ich, zeigeBackupMini } from './navigation.js';
import {
  planName, gruss, monatsName, summenText, nurEuroCent, rechnungenText, statusSatz,
  zeilenStatus, zeilenZiel, naechsteSchritte, backupTexte, datumText, ohneSchritteText,
} from './dashboard-logik.js';
import { einblendenFolge, zaehleHoch } from './bewegung.js';
import { zeigeFehler as zeigeFehlerBox, versteckeFehler, freundlicherFehler } from './zustaende.js';
import { zeigeEinrichtung } from './einrichtung-karte.js';
import { gastFirmaOffen, uebernimmGastFirma } from './gast-uebernahme.js';
import { ikon } from './ikonen.js';

const $ = (id) => document.getElementById(id);
const PREISE_URL = 'https://saldwell.de/preise/';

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
  entwuerfe: 'pencil',
  angebote: 'file-text',
  backup: 'cloud',
};

const zahl = (n) => new Intl.NumberFormat('de-DE').format(n);

function zurAnmeldung() {
  location.replace('/konto/anmelden.html?weiter=/konto/');
}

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

function zeigeKachel(name, wert) {
  const betrag = $(`${name}-betrag`);
  const endText = summenText(wert?.summen);
  const cent = nurEuroCent(wert?.summen);
  // Nur reine Euro-Beträge zählen hoch (gemeinsames zaehleHoch, ganze Cent); der Endtext ist exakt summenText
  if (cent == null || cent === 0) { betrag.dataset.cent = '0'; betrag.textContent = endText; return zeigeAnzahl(name, wert); }
  if (betrag.firstElementChild) betrag.replaceChildren(); // Platzhalter weg, Höhe hält min-height
  zaehleHoch(betrag, cent, (c) => (c === cent ? endText : EURO.format(c / 100)));
  zeigeAnzahl(name, wert);
}

function zeigeAnzahl(name, wert) {
  $(`${name}-anzahl`).textContent = rechnungenText(wert?.anzahl);
}

function zeigeKennzahlen(d) {
  const k = d.kennzahlen ?? {};
  zeigeKachel('offen', k.offen);
  zeigeKachel('ueberfaellig', k.ueberfaellig);
  zeigeKachel('bezahlt', k.bezahltMonat);
  const monat = monatsName(d.monat);
  if (monat) $('bezahlt-titel').textContent = `Bezahlt im ${monat}`;
  // Nur "Überfällig" bekommt Farbe, und nur über 0
  $('kachel-ueberfaellig').classList.toggle('ist-warnung', (Number(k.ueberfaellig?.anzahl) || 0) > 0);
  if (!$('kacheln').classList.contains('ist-geladen')) einblendenFolge($('kacheln'));
  $('kacheln').classList.add('ist-geladen');
}

// ---------- Nächste Schritte ----------
function zeigeSchritte(d, optionen) {
  const schritte = naechsteSchritte(d, optionen);
  const liste = $('schritte');
  // Ganz neu (noch keine Rechnung) oder unbestätigt: Einrichtung bzw. Bestätigungskasten sagen schon,
  // was zu tun ist. Keine dritte Karte mit demselben Hinweis.
  const neu = !(Array.isArray(d?.letzte) && d.letzte.length);
  $('schritte-karte').hidden = !optionen.emailBestaetigt || (neu && !schritte.length);
  if (!schritte.length) {
    const ueber = (Number(d?.kennzahlen?.ueberfaellig?.anzahl) || 0) > 0;
    liste.replaceChildren(el('li', { klasse: ueber ? 'd-schritt' : 'd-schritt d-schritt--fertig' }, [
      el('span', { klasse: ueber ? 'd-schritt-ikon d-schritt-ikon--ueberfaellig' : 'd-schritt-ikon' }, [ikon(ueber ? 'alert' : 'check')]),
      el('span', { klasse: 'd-schritt-text', text: ohneSchritteText(d, optionen) }),
    ]));
    return;
  }
  // Eine Zeile je Hinweis: Symbol, Satz, Pfeil. Die ganze Zeile ist der Link; das Verb (z. B. „Senden“)
  // steht nur für Screenreader dabei, sichtbar bleibt es ruhig.
  liste.replaceChildren(...schritte.map((s) => {
    const link = el('a', { klasse: 'd-schritt', href: s.href }, [
      el('span', { klasse: `d-schritt-ikon d-schritt-ikon--${s.key}` }, [ikon(SCHRITT_IKONEN[s.key] ?? 'info')]),
      el('span', { klasse: 'd-schritt-text', text: s.text }),
      el('span', { klasse: 'k-nur-sr', text: `: ${s.link}` }),
      ikon('chevron-right', 'k-ikon d-pfeil'),
    ]);
    if (/^https:/.test(s.href)) { link.target = '_blank'; link.rel = 'noopener'; }
    if (s.schreibt) link.setAttribute('data-schreibt', '');
    return el('li', {}, [link]);
  }));
  einblendenFolge(liste);
}

// ---------- Backup ----------
function zeigeBackup(d, nurLesen) {
  const t = backupTexte(d.backup, d.naechsterReset);
  $('nutzung-text').textContent = t.kurz;
  const balken = $('nutzung-balken');
  balken.setAttribute('aria-valuemax', String(t.grenze));
  balken.setAttribute('aria-valuenow', String(t.genutzt));
  balken.classList.toggle('ist-voll', t.voll);
  // Breite erst im nächsten Bild setzen, damit der Balken sichtbar wächst
  requestAnimationFrame(() => { $('nutzung-fuellung').style.width = `${t.prozent}%`; });
  // Hinweis nur, wenn der Monat voll ist; sonst steht alles Nötige in der Zeile
  $('nutzung-hinweis').textContent = t.voll ? t.hinweis : '';
  $('nutzung-hinweis').hidden = !t.voll;
  $('nutzung-balken').title = t.hinweis;

  // Upgrade nur ab 80 % und nie für Steuerberater; nachrangig zu "Neue Rechnung"
  const box = $('upgrade');
  if (t.upgrade && t.prozent >= 80 && !nurLesen) {
    box.replaceChildren(
      el('p', { text: `Mit ${t.upgrade.name} sicherst du bis zu ${zahl(t.upgrade.grenze)} Rechnungen im Monat.` }),
      el('a', { klasse: 'k-knopf k-knopf--zweit k-knopf--klein', href: PREISE_URL, rel: 'noopener', target: '_blank', text: `${t.upgrade.name} ansehen` }),
    );
    box.hidden = false;
  } else {
    box.hidden = true;
  }

  // Kleine Anzeige unten in der Navigation (am Handy oben im Mehr-Blatt)
  try { zeigeBackupMini({ erstellt: t.genutzt, grenze: t.grenze }); } catch { /* ohne Navigation weiter */ }
}

// ---------- Letzte Rechnungen ----------
function zeigeLetzte(liste) {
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
    const a = el('a', { klasse: 'd-zeile', href: ziel.href }, [
      el('span', { klasse: 'd-zeile-links' }, [
        el('span', { klasse: 'd-zeile-kunde', text: r.customerName || 'Kein Kunde' }),
        el('span', { klasse: 'd-zeile-unter', text: [r.number || 'ohne Nummer', datum].filter(Boolean).join(' · ') }),
      ]),
      el('span', { klasse: 'd-zeile-rechts' }, [
        el('span', { klasse: 'd-zeile-betrag', text: r.totalGrossCents == null ? '' : summenText({ [r.currency || 'EUR']: r.totalGrossCents }) }),
        el('span', { klasse: `k-chip k-chip--${status.art}`, text: status.text }),
      ]),
    ]);
    // Kein aria-label: der Name kommt aus dem sichtbaren Text (Kunde, Nummer, Datum, Betrag, Status), WCAG 2.5.3
    if (ziel.schreibt) a.setAttribute('data-schreibt', '');
    return el('li', {}, [a]);
  }));
  einblendenFolge(ul);
}

// ---------- Laden ----------
let optionen = { emailBestaetigt: true, nurLesen: false };

async function ladeDashboard() {
  try {
    const d = await api('GET', '/api/dashboard');
    versteckeFehler($('fehler'));
    zeigeDatenBereiche(true);
    $('d-satz').textContent = statusSatz(d, optionen);
    zeigeKennzahlen(d);
    zeigeSchritte(d, optionen);
    zeigeBackup(d, optionen.nurLesen);
    zeigeLetzte(Array.isArray(d.letzte) ? d.letzte : []);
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
  zeigeSchritte({}, { ...optionen, emailBestaetigt: false });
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
async function start() {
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
  $('email').textContent = konto.user?.email ?? '';
  $('titel').textContent = gruss(new Date().getHours());
  $('firma').textContent = konto.company?.name || 'Deine Firma';
  const nurLesen = konto.company?.role === 'accountant';
  // Steuerberatung: statt des Tarifs kurz die Rolle
  $('plan').textContent = nurLesen ? 'Nur lesen' : planName(konto.company?.plan);
  $('plan').hidden = !$('plan').textContent;
  // Steuerberater: Export ist der Hauptweg (schreibende Knöpfe blendet konto.css über data-schreibt aus)
  $('export-link').hidden = !nurLesen;
  optionen = { emailBestaetigt: Boolean(konto.user?.emailVerified), nurLesen };
  zeigeEinrichtungKarte(konto);

  if (!konto.user?.emailVerified) { zeigeUnbestaetigt(); $('inhalt').removeAttribute('aria-busy'); return; }
  await ladeDashboard();
  $('inhalt').removeAttribute('aria-busy');
}

start();
