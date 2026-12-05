/**
 * Gast-Onboarding der Gratis-App: Willkommensfenster beim allerersten Besuch und Mini-Checkliste.
 *
 * Schritt 1 begrüßt kurz, Schritt 2 fragt nur die Mindestangaben zur eigenen Firma ab
 * (Name, Anschrift, Steuernummer oder USt-IdNr., Kleinunternehmer ja/nein). Geprüft wird mit
 * shared/firma-minimum.js, also mit derselben Logik wie beim Export.
 *
 * Der Merker liegt bewusst in einem eigenen Schlüssel (ONBOARDING_KEY), nicht im Speicherstand der App:
 * Sonst landet er in Sicherungen, in der Cloud und wird beim Zurücksetzen ersetzt.
 * Technisch notwendig, daher ohne Einwilligung (§ 25 Abs. 2 Nr. 2 TDDDG).
 *
 * Die reinen Hilfsfunktionen oben laufen auch in Node (Tests); DOM nur innerhalb von initGuestOnboarding.
 */
import {
  fehlendeMindestangaben, mindestangabenVollstaendig, angezeigteSteuerkennung, firmaAusEingaben,
} from '../../shared/firma-minimum.js?v=40';
import { CLOUD_KEY, ONBOARDING_KEY } from '../../shared/speicher-schluessel.js?v=40';
import { zeigeFeldMeldung, pruefeLaufend } from './feld-meldung.js?v=40';
import { isLocked } from '../../shared/lock.js?v=40';

export const TEXTE = Object.freeze({
  schritte: Object.freeze({
    firma: 'Firmendaten eintragen',
    kunde: 'Ersten Kunden anlegen',
    rechnung: 'Erste Rechnung abschließen',
    sicherung: 'Sicherung herunterladen',
  }),
  // Willkommensseite: Schlüssel = data-wk-text in index.html
  titelWillkommen: 'Willkommen bei Saldwell',
  nutzen: 'Deine erste Rechnung in 5 Minuten.',
  los: 'Los geht’s',
  ohneKonto: 'Ohne Konto weiter',
  konto: 'Kostenloses Konto erstellen',
  schonKonto: 'Schon ein Konto?',
  anmelden: 'Anmelden',
  zustimmungFehlt: 'Bitte stimm der Datenschutzerklärung zu.',
  titelFirma: 'Deine Firmendaten',
  name: 'Name oder Firma',
  street: 'Straße und Hausnummer',
  zip: 'PLZ',
  city: 'Ort',
  steuer: 'Steuernummer oder USt-IdNr.',
  klein: 'Ich bin Kleinunternehmer',
  kleinInfo: 'Kleinunternehmer nach § 19 UStG bist du, wenn dein Umsatz im Vorjahr höchstens 25.000\u00a0€ betrug und im laufenden Jahr 100.000\u00a0€ nicht übersteigt. Dann weist du keine Umsatzsteuer aus. Auf der Rechnung steht stattdessen der Hinweis auf § 19 UStG.',
  speichern: 'Speichern',
  spaeter: 'Später',
  titelFertig: 'Fertig.',
  fertig: 'Deine Firmendaten stehen jetzt auf jeder Rechnung.',
  // Einmal nach dem ersten Export
  ersterExport: 'Deine erste Rechnung ist fertig.',
  kontoSichern: 'Kostenlos sichern mit Konto',
  sicherungHinweis: 'Sichere deine Daten ab und zu: Einstellungen, Sicherung.',
});

const filled = (v) => String(v ?? '').trim() !== '';

/**
 * Fortschritt des Gasts, nur aus dem Speicherstand abgeleitet (nichts zusätzlich gespeichert).
 * @param {{ settings?: object, customers?: object[], invoices?: object[] }} store
 * @returns {{ key: 'firma'|'kunde'|'rechnung'|'sicherung', label: string, erledigt: boolean }[]}
 */
export function gastSchritte(store = {}) {
  const settings = store.settings ?? {};
  const customers = store.customers ?? [];
  const invoices = store.invoices ?? [];
  const erledigt = {
    firma: mindestangabenVollstaendig(settings),
    kunde: customers.length > 0 || invoices.some((i) => filled(i?.customer?.name)),
    rechnung: invoices.some((i) => isLocked(i)),
    sicherung: Boolean(settings.lastBackup),
  };
  return Object.keys(TEXTE.schritte).map((key) => ({ key, label: TEXTE.schritte[key], erledigt: erledigt[key] }));
}

/** Merker lesen; fehlt oder kaputt → null. */
export function leseFlag(storage = globalThis.localStorage) {
  try {
    const data = JSON.parse(storage.getItem(ONBOARDING_KEY));
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

/** Merker für den Gast ergänzen (gesehen/erledigt/ersterExport als ISO-Zeit). Fehler beim Speichern werden ignoriert. */
export function schreibeGastFlag(patch, storage = globalThis.localStorage) {
  const data = leseFlag(storage) ?? {};
  data.gast = { gesehen: null, erledigt: null, ...data.gast, ...patch };
  try { storage.setItem(ONBOARDING_KEY, JSON.stringify(data)); } catch { /* privater Modus oder Speicher voll */ }
  return data;
}

/** Hat der Gast der Datenschutzerklärung zugestimmt? (Zeitpunkt steht im Merker) */
export const hatZustimmung = (storage = globalThis.localStorage) => Boolean(leseFlag(storage)?.gast?.datenschutz);

/** Sitzungsmerker: Die Willkommensseite mit der Wahl „Konto oder ohne Konto“ kam in diesem Tab schon. */
export const SITZUNG_KEY = 'saldwell:willkommen:sitzung';

/**
 * Soll die Willkommensseite erscheinen?
 * Ohne Zustimmung zur Datenschutzerklärung immer (auch bei direktem Auftrag, sonst wäre sie umgehbar).
 * Mit Zustimmung nur am Server (dort gibt es Konten), einmal pro Sitzung und nicht bei direktem Auftrag:
 * Wer „Kostenlos Rechnung schreiben“ antippt, wird so jedes Mal gefragt, ob er nicht doch ein Konto möchte.
 * Wer schon ein Konto hatte, sieht sie nie.
 * @param {{ konto: boolean, zustimmung: boolean, bruecke: boolean, sitzungGesehen: boolean, auftrag: boolean }} lage
 */
export function willkommenZeigen({ konto, zustimmung, bruecke, sitzungGesehen, auftrag }) {
  if (konto) return false;
  if (!zustimmung) return true;
  return bruecke && !sitzungGesehen && !auftrag;
}

/** true, solange in diesem Browser noch kein Export geklappt hat. */
export const ersterExportOffen = (storage = globalThis.localStorage) => !leseFlag(storage)?.gast?.ersterExport;

/**
 * Merkt den ersten erfolgreichen Export. Liefert true nur beim allerersten Mal (dann die Erfolgskarte zeigen).
 * @param {string} [jetzt] ISO-Zeit
 */
export function merkeErstenExport(storage = globalThis.localStorage, jetzt = new Date().toISOString()) {
  if (!ersterExportOffen(storage)) return false;
  schreibeGastFlag({ ersterExport: jetzt }, storage);
  return true;
}

/** true, wenn in diesem Browser schon ein Konto angemeldet war (Merker der Cloud-Brücke). */
export function kontoBekannt(storage = globalThis.localStorage, doc = globalThis.document) {
  if (sitzungAngekuendigt(doc)) return true;
  try { return storage?.getItem(CLOUD_KEY) != null; } catch { return false; }
}

/**
 * Hat der Server beim Ausliefern ein Sitzungs-Cookie gesehen (server/konto-seiten.js)?
 * Gilt schon beim ersten Zeichnen, bevor die Cloud-Brücke die Sitzung prüft (neues Gerät, leerer Browser).
 */
export const sitzungAngekuendigt = (doc = globalThis.document) =>
  Boolean(doc?.querySelector?.('meta[name="saldwell-sitzung"]'));

/**
 * Zweite Zeile der Erfolgskarte.
 * Mit Cloud-Brücke (Auslieferung über den Server) und ohne bekanntes Konto: Link zur Registrierung.
 * Mit Brücke und Konto: nichts, die Daten liegen schon in der Cloud. Ohne Brücke (statische App): Hinweis auf die Sicherung.
 * @param {{ bruecke: boolean, konto: boolean }} lage
 * @returns {{ art: 'konto', text: string, href: string } | { art: 'sicherung', text: string } | null}
 */
export function erfolgsZusatz({ bruecke, konto }) {
  if (bruecke) return konto ? null : { art: 'konto', text: TEXTE.kontoSichern, href: '/konto/registrieren.html' };
  return { art: 'sicherung', text: TEXTE.sicherungHinweis };
}

/** Läuft die App mit Cloud-Brücke (Server), nicht als statische Kopie unter /app/? */
export const mitBruecke = (doc = globalThis.document, pfad = globalThis.location?.pathname ?? '') =>
  !pfad.startsWith('/app/') && Boolean(doc?.querySelector('script[src*="cloud-bruecke"]'));

// ---------- Oberfläche ----------

const FELDER = Object.freeze([
  { id: 'wk-name', key: 'name', felder: ['company.name'] },
  { id: 'wk-street', key: 'street', felder: ['company.street'] },
  { id: 'wk-zip', key: 'zip', felder: ['company.zip'] },
  { id: 'wk-city', key: 'city', felder: ['company.city'] },
  { id: 'wk-steuer', key: 'steuer', felder: ['company.taxId', 'company.vatId'] },
]);
const ERFOLG_MS = 1200;

/**
 * Bindet das Willkommensfenster (#willkommen) an und zeigt es beim allerersten Besuch.
 * Muss vor dem ersten update() laufen: das entfernt die Klasse .first-run.
 * @param {{ settings: () => object, setPath: Function, update: () => void, renderItems?: () => void }} deps
 * @returns {{ oeffnen: () => void }}
 */
/** true, wenn die Adresse einen direkten Auftrag trägt (neue Rechnung, Angebot, Serie, Kunde). */
export function direktAuftrag(suche = '') {
  const p = new URLSearchParams(suche);
  return p.has('neu') || p.has('kunde');
}

export function initGuestOnboarding({ settings, setPath, update, renderItems = () => {} }) {
  const dialog = document.getElementById('willkommen');
  if (!dialog) return { oeffnen: () => {} };
  const $ = (id) => document.getElementById(id);
  const form = $('wk-form');
  const schritte = [...dialog.querySelectorAll('[data-wk-schritt]')];
  const beruehrt = new Set();
  let angezeigt = null;
  let schliessTimer;
  let vorher = null; // Element mit dem Fokus vor dem Öffnen

  /**
   * Nach dem Schließen landet der Fokus sonst auf <body> (beim ersten Besuch hatte noch nichts den Fokus).
   * Zurück zum Element von vorher, sonst auf die Hauptaktion der Startseite bzw. die Überschrift im Editor.
   */
  function fokusZurueck() {
    const aktiv = document.activeElement;
    if (aktiv && aktiv !== document.body && !dialog.contains(aktiv)) return;
    const sichtbar = (el) => Boolean(el?.isConnected && el.getClientRects().length);
    if (sichtbar(vorher) && vorher !== document.body && !dialog.contains(vorher)) {
      vorher.focus({ preventScroll: true });
      if (document.activeElement === vorher) return;
    }
    const ziel = [$('start-neu'), $('doc-title')].find(sichtbar);
    if (!ziel) return;
    if (!ziel.matches('button, a[href], input, select, textarea, [tabindex]')) ziel.tabIndex = -1;
    ziel.focus({ preventScroll: true });
  }

  for (const node of dialog.querySelectorAll('[data-wk-text]')) node.textContent = TEXTE[node.dataset.wkText];
  $('wk-klein-info').dataset.tip = TEXTE.kleinInfo;

  // Am Server gibt es Konten: Konto erstellen ist die Hauptaktion, „Ohne Konto weiter“ die zweite.
  // Als statische Kopie (/app/) gibt es nur „Los geht’s“.
  const bruecke = mitBruecke();
  $('wk-konto').hidden = !bruecke;
  $('wk-anmelden').hidden = !bruecke;
  $('wk-los').textContent = bruecke ? TEXTE.ohneKonto : TEXTE.los;
  $('wk-los').classList.toggle('btn-primary', !bruecke);
  $('wk-los').classList.toggle('btn-secondary', bruecke);
  const haken = $('wk-datenschutz');
  const hakenFehler = $('wk-datenschutz-fehler');
  const zeigeHakenFehler = (an) => {
    hakenFehler.textContent = an ? TEXTE.zustimmungFehlt : '';
    hakenFehler.hidden = !an;
    haken.toggleAttribute('aria-invalid', an);
  };
  haken.addEventListener('change', () => { if (haken.checked) zeigeHakenFehler(false); });

  // Schrittwechsel: neuer Schritt blendet per CSS ein; mit fokus=true landet der Fokus auf seiner Überschrift,
  // damit Screenreader den neuen Schritt ansagen
  function zeigeSchritt(name, fokus = false) {
    for (const s of schritte) s.hidden = s.dataset.wkSchritt !== name;
    const titel = dialog.querySelector(`[data-wk-schritt="${name}"] h2`);
    if (!titel) return;
    dialog.setAttribute('aria-labelledby', titel.id);
    if (fokus) {
      titel.setAttribute('tabindex', '-1');
      titel.focus({ preventScroll: true });
    }
  }

  const eingaben = () => Object.fromEntries(FELDER.map((f) => [f.key, $(f.id).value]));
  const entwurf = () => ({ ...settings(), company: firmaAusEingaben(settings().company, eingaben(), angezeigt) });

  /** Fehler je Eingabefeld. Alle Mindestangaben sind Pflicht, damit später niemand noch einmal fragen muss. */
  function fehlerJeFeld() {
    const fehler = fehlendeMindestangaben(entwurf());
    const result = new Map();
    for (const f of FELDER) {
      const treffer = fehler.find((e) => f.felder.includes(e.field));
      if (treffer) result.set(f.id, treffer.message);
    }
    return result;
  }

  function zeigeFehler() {
    const fehler = fehlerJeFeld();
    for (const f of FELDER) {
      zeigeFeldMeldung($(f.id), beruehrt.has(f.id) ? fehler.get(f.id) : undefined, beruehrt.has(f.id));
    }
    return fehler;
  }

  function fuelle() {
    const s = settings();
    const c = s.company ?? {};
    const steuer = angezeigteSteuerkennung(c);
    angezeigt = steuer.feld;
    $('wk-name').value = c.name ?? '';
    $('wk-street').value = c.street ?? '';
    $('wk-zip').value = c.zip ?? '';
    $('wk-city').value = c.city ?? '';
    $('wk-steuer').value = steuer.wert;
    $('wk-klein').checked = Boolean(s.kleinunternehmer);
    beruehrt.clear();
    // Schon vorhandene Angaben gleich als gültig markieren
    for (const f of FELDER) if (filled($(f.id).value)) beruehrt.add(f.id);
    zeigeFehler();
  }

  function speichern() {
    const s = settings();
    const neu = firmaAusEingaben(s.company, eingaben(), angezeigt);
    for (const key of ['name', 'street', 'zip', 'city', 'taxId', 'vatId']) {
      if ((s.company?.[key] ?? '') !== neu[key]) setPath(s, `company.${key}`, neu[key]);
    }
    const klein = $('wk-klein').checked;
    if (Boolean(s.kleinunternehmer) !== klein) { setPath(s, 'kleinunternehmer', klein); renderItems(); }
    update();
  }

  function oeffnen() {
    clearTimeout(schliessTimer);
    vorher = document.activeElement;
    fuelle();
    const zugestimmt = hatZustimmung();
    $('wk-zustimmung').hidden = zugestimmt;
    haken.checked = zugestimmt;
    zeigeHakenFehler(false);
    zeigeSchritt('start');
    dialog.showModal();
    // Fokus für Tastatur und Screenreader, aber ohne Ring beim Öffnen
    ($('wk-konto').hidden ? $('wk-los') : $('wk-konto')).focus({ focusVisible: false });
  }

  $('wk-los').addEventListener('click', () => {
    if (!hatZustimmung()) {
      if (!haken.checked) { zeigeHakenFehler(true); haken.focus(); return; }
      schreibeGastFlag({ datenschutz: new Date().toISOString() });
    }
    // Firmendaten nur fragen, wenn sie noch fehlen
    if (mindestangabenVollstaendig(settings())) dialog.close('weiter');
    else zeigeSchritt('firma', true);
  });
  // Ohne Zustimmung lässt sich die Seite nicht mit Escape wegdrücken
  dialog.addEventListener('cancel', (e) => { if (!hatZustimmung()) e.preventDefault(); });
  $('wk-spaeter').addEventListener('click', () => dialog.close('spaeter'));

  for (const f of FELDER) {
    pruefeLaufend($(f.id), { beimVerlassen: () => { beruehrt.add(f.id); zeigeFehler(); }, pruefen: zeigeFehler });
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    for (const f of FELDER) beruehrt.add(f.id);
    const fehler = zeigeFehler();
    const erstes = FELDER.find((f) => fehler.has(f.id));
    if (erstes) { $(erstes.id).focus(); return; }
    speichern();
    schreibeGastFlag({ erledigt: new Date().toISOString() });
    zeigeSchritt('fertig', true);
    schliessTimer = setTimeout(() => { if (dialog.open) dialog.close('fertig'); }, ERFOLG_MS);
  });

  dialog.addEventListener('close', () => { clearTimeout(schliessTimer); zeigeSchritt('start'); fokusZurueck(); });

  // Wer hier schon einmal mit Konto angemeldet war (Cloud-Brücke), braucht kein Gast-Willkommen.
  let sitzungGesehen = false;
  try { sitzungGesehen = sessionStorage.getItem(SITZUNG_KEY) === '1'; } catch { /* ohne Speicher: zeigen */ }
  const zeigen = willkommenZeigen({
    konto: kontoBekannt(), zustimmung: hatZustimmung(), bruecke, sitzungGesehen, auftrag: direktAuftrag(location.search),
  });
  if (zeigen) {
    if (!leseFlag()?.gast?.gesehen) schreibeGastFlag({ gesehen: new Date().toISOString() });
    try { sessionStorage.setItem(SITZUNG_KEY, '1'); } catch { /* egal */ }
    oeffnen();
  }
  document.documentElement.classList.remove('wk-vorab'); // Abdeckung aus boot.js
  return { oeffnen };
}

// ---------- Erfolgskarte nach dem ersten Export ----------

const ERFOLG_SICHTBAR_MS = 8000;

/**
 * Zeigt einmal pro Browser die Karte „Deine erste Rechnung ist fertig.“ (#erste-rechnung).
 * Aufrufen nach jedem erfolgreichen Export; ab dem zweiten Mal passiert nichts.
 * @returns {{ nachExport: () => void }}
 */
export function initErfolgsKarte() {
  const karte = document.getElementById('erste-rechnung');
  if (!karte) return { nachExport: () => {} };
  const $ = (id) => document.getElementById(id);
  let timer;
  let vorher = null; // Element mit dem Fokus beim Zeigen (meist der Export-Knopf)

  const schliessen = () => {
    clearTimeout(timer);
    // Lag der Fokus in der Karte, zurück dorthin, wo er vorher war (sonst landet er im Nichts)
    if (karte.contains(document.activeElement)) (vorher?.isConnected ? vorher : document.body).focus?.({ preventScroll: true });
    karte.classList.remove('is-offen');
    // Nach dem Ausblenden wirklich verstecken (ohne Animation sofort)
    setTimeout(() => { if (!karte.classList.contains('is-offen')) karte.hidden = true; }, 250);
  };
  // Nicht wegblenden, solange jemand mit der Karte arbeitet oder das PDF im anderen Tab ansieht
  const starteTimer = () => {
    clearTimeout(timer);
    if (document.hidden || karte.matches(':hover, :focus-within')) return;
    timer = setTimeout(schliessen, ERFOLG_SICHTBAR_MS);
  };
  $('erfolg-zu').addEventListener('click', schliessen);
  karte.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); schliessen(); } });
  karte.addEventListener('mouseenter', () => clearTimeout(timer));
  karte.addEventListener('mouseleave', starteTimer);
  karte.addEventListener('focusout', starteTimer);
  document.addEventListener('visibilitychange', () => { if (!karte.hidden && karte.classList.contains('is-offen')) starteTimer(); });

  function zeigen() {
    vorher = document.activeElement;
    const zusatz = erfolgsZusatz({ bruecke: mitBruecke(), konto: kontoBekannt() });
    const link = $('erfolg-link');
    const hinweis = $('erfolg-hinweis');
    // Texte erst setzen, wenn die Karte sichtbar ist: Screenreader lesen eine Statusmeldung
    // nur vor, wenn sich der Inhalt eines schon sichtbaren Bereichs ändert.
    for (const node of [$('erfolg-titel'), link, hinweis]) node.textContent = '';
    link.hidden = zusatz?.art !== 'konto';
    hinweis.hidden = zusatz?.art !== 'sicherung';
    karte.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      $('erfolg-titel').textContent = TEXTE.ersterExport;
      if (zusatz?.art === 'konto') { link.textContent = zusatz.text; link.href = zusatz.href; }
      if (zusatz?.art === 'sicherung') hinweis.textContent = zusatz.text;
      karte.classList.add('is-offen');
    }));
    starteTimer();
  }

  return { nachExport: () => { if (merkeErstenExport()) zeigen(); } };
}
