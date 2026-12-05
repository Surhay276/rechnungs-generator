/**
 * Gast-Onboarding der Gratis-App: Willkommensfenster beim allerersten Besuch und Mini-Checkliste.
 *
 * Die Willkommensseite zeigt den Weg (Firma, Steuer, erste Rechnung). Danach fragen zwei Schritte nur die
 * Mindestangaben ab: Firma (Name, Anschrift) und Steuer (Steuernummer oder USt-IdNr., Kleinunternehmer ja/nein).
 * Eine kleine Live-Vorschau zeigt, wie der Kopf der Rechnung aussieht. Geprüft wird mit
 * shared/firma-minimum.js, also mit derselben Logik wie beim Export.
 *
 * Der Merker liegt bewusst in einem eigenen Schlüssel (ONBOARDING_KEY), nicht im Speicherstand der App:
 * Sonst landet er in Sicherungen, in der Cloud und wird beim Zurücksetzen ersetzt.
 * Technisch notwendig, daher ohne Einwilligung (§ 25 Abs. 2 Nr. 2 TDDDG).
 *
 * Die reinen Hilfsfunktionen oben laufen auch in Node (Tests); DOM nur innerhalb von initGuestOnboarding.
 */
import {
  fehlendeMindestangaben, mindestangabenVollstaendig, angezeigteSteuerkennung, firmaAusEingaben, teileSteuerkennung,
} from '../../shared/firma-minimum.js?v=50';
import { CLOUD_KEY, ONBOARDING_KEY } from '../../shared/speicher-schluessel.js?v=50';
import { KLEINUNTERNEHMER_HINWEIS } from '../../shared/tax.js?v=50';
import { zeigeFeldMeldung, pruefeLaufend } from './feld-meldung.js?v=50';
import { isLocked } from '../../shared/lock.js?v=50';

export const TEXTE = Object.freeze({
  schritte: Object.freeze({
    firma: 'Firmendaten eintragen',
    kunde: 'Ersten Kunden anlegen',
    rechnung: 'Erste Rechnung abschließen',
    sicherung: 'Sicherung herunterladen',
  }),
  // Willkommensseite: Schlüssel = data-wk-text in index.html
  titelWillkommen: 'Willkommen bei Saldwell',
  nutzen: 'Deine erste Rechnung in 5\u00a0Minuten.',
  los: 'Los geht’s',
  ohneKonto: 'Ohne Konto weiter',
  konto: 'Kostenloses Konto erstellen',
  schonKonto: 'Schon ein Konto?',
  anmelden: 'Anmelden',
  zustimmungFehlt: 'Bitte stimm der Datenschutzerklärung zu.',
  // Weg auf der Willkommensseite
  wegFirma: 'Deine Firma',
  wegSteuer: 'Deine Steuer',
  wegRechnung: 'Deine erste Rechnung',
  lokal: 'Ohne Konto. Deine Daten bleiben in diesem Browser.',
  zurueck: 'Zurück',
  // Schritt 1 von 2: Firma
  schrittFirma: 'Schritt 1 von 2',
  titelFirma: 'Deine Firma',
  firmaSatz: 'Steht oben auf jeder Rechnung.',
  name: 'Name oder Firma',
  street: 'Straße und Hausnummer',
  zip: 'PLZ',
  city: 'Ort',
  weiter: 'Weiter',
  spaeter: 'Später',
  // Live-Vorschau des Rechnungskopfs
  vorschauTitel: 'So steht es auf deiner Rechnung',
  vorschauOrt: 'PLZ Ort',
  vorschauSteuer: 'Steuernummer',
  steuernummer: 'Steuernummer',
  ustId: 'USt-IdNr.',
  // Schritt 2 von 2: Steuer
  schrittSteuer: 'Schritt 2 von 2',
  titelSteuer: 'Deine Steuer',
  steuerSatz: 'Pflicht auf jeder Rechnung.',
  steuer: 'Steuernummer oder USt-IdNr.',
  ustFrage: 'Umsatzsteuer auf deinen Rechnungen',
  mitUst: 'Mit Umsatzsteuer',
  mitUstSatz: 'Rechnungen mit 19\u00a0% oder 7\u00a0%.',
  klein: 'Kleinunternehmer',
  kleinSatz: 'Ohne Umsatzsteuer, nach § 19 UStG.',
  kleinInfo: 'Kleinunternehmer nach § 19 UStG bist du, wenn dein Umsatz im Vorjahr höchstens 25.000\u00a0€ betrug und im laufenden Jahr 100.000\u00a0€ nicht übersteigt. Dann weist du keine Umsatzsteuer aus. Auf der Rechnung steht stattdessen der Hinweis auf § 19 UStG.',
  speichern: 'Speichern',
  // Abschluss
  titelFertig: 'Alles bereit.',
  fertig: 'Deine Firma steht jetzt auf jeder Rechnung.',
  ersteRechnung: 'Erste Rechnung schreiben',
  umsehen: 'Erst umsehen',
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

// ---------- Ablauf und Vorschau (rein, ohne DOM) ----------

/** Schritte mit Schrittanzeige, in dieser Reihenfolge. Willkommen und Fertig zählen nicht mit. */
export const ABLAUF = Object.freeze(['firma', 'steuer']);

/**
 * Stand der Segmente in der Schrittanzeige für einen Schritt.
 * @param {string} schritt
 * @returns {('erledigt'|'aktiv'|'offen')[]} je Schritt in ABLAUF
 */
export function fortschrittStaende(schritt) {
  const i = ABLAUF.indexOf(schritt);
  return ABLAUF.map((_, n) => (i < 0 || n > i ? 'offen' : n < i ? 'erledigt' : 'aktiv'));
}

const zeile = (wert, platzhalter) => (filled(wert) ? { text: String(wert).trim(), leer: false } : { text: platzhalter, leer: true });

/**
 * Inhalt der kleinen Live-Vorschau des Rechnungskopfs. Leere Angaben erscheinen als graue Platzhalter.
 * @param {{ name?: string, street?: string, zip?: string, city?: string, steuer?: string }} eingaben
 * @param {{ mitSteuer?: boolean, klein?: boolean }} [optionen] mitSteuer: Steuerzeile auch leer zeigen (Schritt Steuer)
 * @returns {{ absender: { text: string, leer: boolean }, name: object, strasse: object, ort: object,
 *   steuer: { text: string, leer: boolean } | null, hinweis: string | null }}
 */
export function vorschauKopf(eingaben = {}, { mitSteuer = false, klein = false } = {}) {
  const ort = [eingaben.zip, eingaben.city].filter(filled).map((x) => String(x).trim()).join(' ');
  const teile = [eingaben.name, eingaben.street, ort].filter(filled).map((x) => String(x).trim());
  const absender = teile.length
    ? { text: teile.join(' · '), leer: false }
    : { text: [TEXTE.name, TEXTE.street, TEXTE.vorschauOrt].join(' · '), leer: true };
  const kennung = teileSteuerkennung(eingaben.steuer);
  let steuer = null;
  if (kennung.feld) steuer = { text: `${kennung.feld === 'vatId' ? TEXTE.ustId : TEXTE.steuernummer}: ${kennung.wert}`, leer: false };
  else if (mitSteuer) steuer = { text: TEXTE.vorschauSteuer, leer: true };
  return {
    absender,
    name: zeile(eingaben.name, TEXTE.name),
    strasse: zeile(eingaben.street, TEXTE.street),
    ort: zeile(ort, TEXTE.vorschauOrt),
    steuer,
    hinweis: klein ? KLEINUNTERNEHMER_HINWEIS : null,
  };
}

/** Ereignis nach jedem Schließen der Willkommensseite (die Startseite zeichnet damit ihre Checkliste neu). */
export const FERTIG_EREIGNIS = 'saldwell:onboarding-fertig';
/** Ereignis zum Öffnen direkt bei den Firmendaten (z. B. aus der Checkliste der Startseite). */
export const OEFFNEN_EREIGNIS = 'saldwell:onboarding-oeffnen';

// ---------- Oberfläche ----------

const FELDER = Object.freeze([
  { id: 'wk-name', key: 'name', felder: ['company.name'], schritt: 'firma' },
  { id: 'wk-street', key: 'street', felder: ['company.street'], schritt: 'firma' },
  { id: 'wk-zip', key: 'zip', felder: ['company.zip'], schritt: 'firma' },
  { id: 'wk-city', key: 'city', felder: ['company.city'], schritt: 'firma' },
  { id: 'wk-steuer', key: 'steuer', felder: ['company.taxId', 'company.vatId'], schritt: 'steuer' },
]);

/** true, wenn die Adresse einen direkten Auftrag trägt (neue Rechnung, Angebot, Serie, Kunde). */
export function direktAuftrag(suche = '') {
  const p = new URLSearchParams(suche);
  return p.has('neu') || p.has('kunde');
}

/**
 * Bindet die Willkommensseite (#willkommen) an und zeigt sie beim allerersten Besuch.
 * Ablauf: Willkommen, Firma (Schritt 1 von 2), Steuer (Schritt 2 von 2), Fertig. Alles auf derselben ganzen Seite.
 * Muss vor dem ersten update() laufen: das entfernt die Klasse .first-run.
 * Nach jedem Schließen löst sie FERTIG_EREIGNIS aus (detail.erledigt: Mindestangaben vollständig).
 * @param {{ settings: () => object, setPath: Function, update: () => void, renderItems?: () => void,
 *   neueRechnung?: () => void }} deps neueRechnung: wie „Neue Rechnung“ auf der Startseite
 * @returns {{ oeffnen: () => void, oeffnenFirma: () => void }}
 */
export function initGuestOnboarding({ settings, setPath, update, renderItems = () => {}, neueRechnung = () => {} }) {
  const dialog = document.getElementById('willkommen');
  if (!dialog) return { oeffnen: () => {}, oeffnenFirma: () => {} };
  const $ = (id) => document.getElementById(id);
  const formFirma = $('wk-form');
  const formSteuer = $('wk-form-steuer');
  const schritte = [...dialog.querySelectorAll('[data-wk-schritt]')];
  const beruehrt = new Set();
  let angezeigt = null;
  let aktuell = 'start';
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
  for (const node of dialog.querySelectorAll('[data-wk-label]')) node.setAttribute('aria-label', TEXTE[node.dataset.wkLabel]);
  $('wk-klein-info').dataset.tip = TEXTE.kleinInfo;
  for (const anzeige of dialog.querySelectorAll('[data-wk-fortschritt]')) {
    const staende = fortschrittStaende(anzeige.dataset.wkFortschritt);
    anzeige.querySelectorAll('.wk-segment').forEach((seg, i) => { seg.dataset.stand = staende[i]; });
  }

  // Am Server gibt es Konten: Konto erstellen ist die Hauptaktion, „Ohne Konto weiter“ die zweite.
  // Als statische Kopie (/app/) gibt es nur „Los geht’s“ und den Hinweis, dass alles im Browser bleibt.
  const bruecke = mitBruecke();
  $('wk-konto').hidden = !bruecke;
  $('wk-anmelden').hidden = !bruecke;
  $('wk-lokal').hidden = bruecke;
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
    aktuell = name;
    for (const s of schritte) s.hidden = s.dataset.wkSchritt !== name;
    const ziel = dialog.querySelector(`[data-wk-schritt="${name}"]`);
    // Die Vorschau wandert mit: erst unter dem Firmenformular, dann unter dem Steuerformular
    const platz = ziel?.querySelector('.wk-vorschau-platz');
    if (platz && !platz.contains($('wk-vorschau'))) platz.append($('wk-vorschau'));
    zeichneVorschau();
    dialog.scrollTop = 0;
    const titel = ziel?.querySelector('h2');
    if (!titel) return;
    dialog.setAttribute('aria-labelledby', titel.id);
    if (fokus) {
      titel.setAttribute('tabindex', '-1');
      titel.focus({ preventScroll: true });
    }
  }

  /**
   * Öffnen und Schließen als sanfte Überblendung (View Transition) statt hartem Schnitt zwischen ganzer Seite und App.
   * Mit Überblendung läuft die Änderung im nächsten Bild, ohne Unterstützung im Browser oder mit reduzierter Bewegung sofort.
   */
  function sanft(aenderung) {
    const ruhig = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (ruhig || typeof document.startViewTransition !== 'function') { aenderung(); return; }
    document.startViewTransition(aenderung);
  }
  let schonVerarbeitet = false; // schliessen() hat nachSchliessen() schon selbst aufgerufen
  let schliesst = false; // Überblendung angestoßen, Änderung folgt im nächsten Bild (Doppeltipp abfangen)
  /**
   * Schließt die Seite mit Überblendung; wert landet wie bei dialog.close() in returnValue.
   * Das close-Ereignis kommt erst später (als eigene Aufgabe): Damit die Überblendung schon die umgeschaltete App
   * zeigt (Startseite oder Editor), läuft die Arbeit danach hier gleich mit.
   */
  function schliessen(wert) {
    if (!dialog.open || schliesst) return;
    schliesst = true;
    sanft(() => {
      schliesst = false;
      if (!dialog.open) return; // inzwischen mit Escape geschlossen
      dialog.close(wert);
      schonVerarbeitet = true;
      nachSchliessen();
    });
  }

  const eingaben = () => Object.fromEntries(FELDER.map((f) => [f.key, $(f.id).value]));
  const klein = () => formSteuer.elements['wk-ust'].value === 'klein';
  const entwurf = () => ({ ...settings(), kleinunternehmer: klein(), company: firmaAusEingaben(settings().company, eingaben(), angezeigt) });
  const felderVon = (schritt) => FELDER.filter((f) => f.schritt === schritt);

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

  /** Live-Vorschau des Rechnungskopfs, nur per textContent. */
  function zeichneVorschau() {
    // Ab dem Steuer-Schritt mit Steuerzeile (im Abschluss der fertige Kopf)
    const mitSteuer = aktuell === 'steuer' || aktuell === 'fertig';
    const kopf = vorschauKopf(eingaben(), { mitSteuer, klein: mitSteuer && klein() });
    const setze = (id, teil) => {
      const node = $(id);
      node.hidden = !teil;
      if (!teil) return;
      node.textContent = teil.text;
      node.classList.toggle('is-leer', teil.leer);
    };
    setze('wk-v-absender', kopf.absender);
    setze('wk-v-name', kopf.name);
    setze('wk-v-strasse', kopf.strasse);
    setze('wk-v-ort', kopf.ort);
    setze('wk-v-steuer', kopf.steuer);
    setze('wk-v-hinweis', kopf.hinweis && { text: kopf.hinweis, leer: false });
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
    $(s.kleinunternehmer ? 'wk-ust-klein' : 'wk-ust-regel').checked = true;
    beruehrt.clear();
    // Schon vorhandene Angaben gleich als gültig markieren
    for (const f of FELDER) if (filled($(f.id).value)) beruehrt.add(f.id);
    zeigeFehler();
    zeichneVorschau();
  }

  /** Speichert die Felder des Schritts (Firma: Name und Anschrift, Steuer: Kennung und Kleinunternehmer). */
  function speichern(schritt) {
    const s = settings();
    const keys = schritt === 'firma' ? ['name', 'street', 'zip', 'city'] : ['taxId', 'vatId'];
    const alle = eingaben();
    const teil = schritt === 'firma' ? { name: alle.name, street: alle.street, zip: alle.zip, city: alle.city } : { steuer: alle.steuer };
    const neu = firmaAusEingaben(s.company, teil, angezeigt);
    for (const key of keys) {
      if ((s.company?.[key] ?? '') !== (neu[key] ?? '')) setPath(s, `company.${key}`, neu[key]);
    }
    if (schritt === 'steuer') {
      angezeigt = angezeigteSteuerkennung(neu).feld;
      if (Boolean(s.kleinunternehmer) !== klein()) { setPath(s, 'kleinunternehmer', klein()); renderItems(); }
    }
    update();
  }

  /** Prüft die Felder eines Schritts; bei Fehlern Fokus aufs erste falsche Feld. */
  function schrittGueltig(schritt) {
    const felder = felderVon(schritt);
    for (const f of felder) beruehrt.add(f.id);
    const fehler = zeigeFehler();
    const erstes = felder.find((f) => fehler.has(f.id));
    if (erstes) { $(erstes.id).focus(); return false; }
    return true;
  }

  /** @param {{ weich?: boolean }} [optionen] weich: aus der laufenden App heraus geöffnet, dann mit Überblendung */
  function zeige(schritt, { weich = false } = {}) {
    if (dialog.open) return;
    vorher = document.activeElement;
    const auf = () => {
      if (dialog.open) return; // zweimal schnell geöffnet
      fuelle();
      const zugestimmt = hatZustimmung();
      $('wk-zustimmung').hidden = zugestimmt;
      haken.checked = zugestimmt;
      zeigeHakenFehler(false);
      zeigeSchritt(schritt);
      dialog.showModal();
      // Fokus für Tastatur und Screenreader, aber ohne Ring beim Öffnen; bei den Firmendaten auf die Überschrift
      if (schritt === 'start') ($('wk-konto').hidden ? $('wk-los') : $('wk-konto')).focus({ focusVisible: false });
      else zeigeSchritt(schritt, true);
    };
    if (weich) sanft(auf); else auf();
  }
  const oeffnen = () => zeige('start');
  /** Gleich bei den Firmendaten öffnen; ohne Zustimmung zur Datenschutzerklärung erst die Willkommensseite. */
  const oeffnenFirma = () => zeige(hatZustimmung() ? 'firma' : 'start', { weich: true });

  $('wk-los').addEventListener('click', () => {
    if (!hatZustimmung()) {
      if (!haken.checked) { zeigeHakenFehler(true); haken.focus(); return; }
      schreibeGastFlag({ datenschutz: new Date().toISOString() });
    }
    // Firmendaten nur fragen, wenn sie noch fehlen
    if (mindestangabenVollstaendig(settings())) schliessen('weiter');
    else zeigeSchritt('firma', true);
  });
  // Ohne Zustimmung lässt sich die Seite nicht mit Escape wegdrücken
  dialog.addEventListener('cancel', (e) => { if (!hatZustimmung()) e.preventDefault(); });
  $('wk-spaeter').addEventListener('click', () => schliessen('spaeter'));
  $('wk-spaeter-steuer').addEventListener('click', () => schliessen('spaeter'));
  for (const knopf of dialog.querySelectorAll('[data-wk-zurueck]')) {
    knopf.addEventListener('click', () => zeigeSchritt(knopf.dataset.wkZurueck, true));
  }

  for (const f of FELDER) {
    pruefeLaufend($(f.id), { beimVerlassen: () => { beruehrt.add(f.id); zeigeFehler(); }, pruefen: zeigeFehler });
    $(f.id).addEventListener('input', zeichneVorschau);
  }
  formSteuer.addEventListener('change', (e) => { if (e.target.name === 'wk-ust') { zeichneVorschau(); zeigeFehler(); } });

  // Schritt 1: Name und Anschrift prüfen und gleich speichern (geht bei „Später“ im Schritt 2 nicht verloren)
  formFirma.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!schrittGueltig('firma')) return;
    speichern('firma');
    zeigeSchritt('steuer', true);
  });
  // Schritt 2: Steuerkennung und Kleinunternehmer, danach der Abschluss
  formSteuer.addEventListener('submit', (e) => {
    e.preventDefault();
    // Sicherheitsnetz: fehlt doch etwas aus Schritt 1, dorthin zurück
    const fehler = fehlerJeFeld();
    if (felderVon('firma').some((f) => fehler.has(f.id))) { zeigeSchritt('firma'); schrittGueltig('firma'); return; }
    if (!schrittGueltig('steuer')) return;
    speichern('steuer');
    schreibeGastFlag({ erledigt: new Date().toISOString() });
    zeigeSchritt('fertig', true);
  });
  $('wk-rechnung').addEventListener('click', () => schliessen('rechnung'));
  $('wk-umsehen').addEventListener('click', () => schliessen('umsehen'));

  /** Nach jedem Schließen (Knopf oder Escape): Seite zurücksetzen, App weiterführen, Startseite informieren. */
  function nachSchliessen() {
    const wahl = dialog.returnValue;
    dialog.returnValue = '';
    zeigeSchritt('start');
    if (wahl === 'rechnung') neueRechnung();
    else fokusZurueck();
    document.dispatchEvent(new CustomEvent(FERTIG_EREIGNIS, { detail: { erledigt: mindestangabenVollstaendig(settings()) } }));
  }
  dialog.addEventListener('close', () => {
    if (schonVerarbeitet) { schonVerarbeitet = false; return; }
    nachSchliessen();
  });
  document.addEventListener(OEFFNEN_EREIGNIS, () => oeffnenFirma());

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
  return { oeffnen, oeffnenFirma };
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
