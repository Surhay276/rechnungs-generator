/**
 * Gast-Onboarding der Gratis-App: Willkommensfenster beim allerersten Besuch und Mini-Checkliste.
 *
 * Schritt 1 begrüßt kurz, Schritt 2 fragt nur die Mindestangaben zur eigenen Firma ab
 * (Name, Anschrift, Steuernummer oder USt-IdNr., Kleinunternehmer ja/nein). Geprüft wird mit
 * shared/firma-minimum.js, also mit derselben Logik wie beim Export.
 *
 * Der Merker liegt bewusst in einem eigenen Schlüssel ('saldwell:onboarding:v1'), nicht in 'rechnungen:v3':
 * Sonst landet er in Sicherungen, in der Cloud und wird beim Zurücksetzen ersetzt.
 * Technisch notwendig, daher ohne Einwilligung (§ 25 Abs. 2 Nr. 2 TDDDG).
 *
 * Die reinen Hilfsfunktionen oben laufen auch in Node (Tests); DOM nur innerhalb von initGuestOnboarding.
 */
import { fehlendeMindestangaben, mindestangabenVollstaendig } from '../../shared/firma-minimum.js?v=32';
import { isLocked } from '../../shared/lock.js?v=32';

export const TEXTE = Object.freeze({
  schritte: Object.freeze({
    firma: 'Firmendaten eintragen',
    kunde: 'Ersten Kunden anlegen',
    rechnung: 'Erste Rechnung abschließen',
    sicherung: 'Sicherung herunterladen',
  }),
  // Willkommensfenster: Schlüssel = data-wk-text in index.html
  titelWillkommen: 'Willkommen bei Saldwell',
  nutzen: 'Rechnungen nach deutschem Recht in 5 Minuten.',
  privat: 'Deine Daten bleiben in diesem Browser. Kein Konto nötig.',
  los: 'Firmendaten eintragen',
  umsehen: 'Erst mal umsehen',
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

export const FLAG_KEY = 'saldwell:onboarding:v1';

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

/**
 * Ein Eingabefeld für Steuernummer oder USt-IdNr.: Zwei Buchstaben und Ziffern (z. B. „DE123456789“, „ATU12345678“)
 * gelten als USt-IdNr., alles andere als Steuernummer.
 * @returns {{ feld: 'company.vatId'|'company.taxId', wert: string }}
 */
export function teileSteuerAngabe(text) {
  const roh = String(text ?? '').trim();
  const kompakt = roh.replace(/\s+/g, '').toUpperCase();
  if (/^[A-Z]{2}[A-Z0-9+*]*\d/.test(kompakt)) return { feld: 'company.vatId', wert: kompakt };
  return { feld: 'company.taxId', wert: roh };
}

/** Welches Feld zeigt das eine Steuerfeld beim Öffnen an? Bevorzugt die Steuernummer. */
export function angezeigteSteuerAngabe(company = {}) {
  if (filled(company.taxId)) return { feld: 'company.taxId', wert: company.taxId };
  if (filled(company.vatId)) return { feld: 'company.vatId', wert: company.vatId };
  return { feld: null, wert: '' };
}

/**
 * Firmendaten nach den Eingaben im Willkommensfenster (neues Objekt, Eingabe bleibt unverändert).
 * Das angezeigte Steuerfeld wird ersetzt: Wer die Steuernummer durch eine USt-IdNr. ersetzt, löscht die Steuernummer.
 * @param {object} company bisherige Firmendaten
 * @param {{ name?: string, street?: string, zip?: string, city?: string, steuer?: string }} eingaben
 * @param {string|null} angezeigt Feld, das beim Öffnen im Steuerfeld stand
 */
export function firmaAusEingaben(company = {}, eingaben = {}, angezeigt = null) {
  const next = { ...company };
  for (const key of ['name', 'street', 'zip', 'city']) if (key in eingaben) next[key] = String(eingaben[key] ?? '').trim();
  if ('steuer' in eingaben) {
    const { feld, wert } = teileSteuerAngabe(eingaben.steuer);
    const kurz = (f) => f.slice('company.'.length);
    if (angezeigt && (angezeigt !== feld || !wert)) next[kurz(angezeigt)] = '';
    if (wert) next[kurz(feld)] = wert;
  }
  return next;
}

/** Merker lesen; fehlt oder kaputt → null. */
export function leseFlag(storage = globalThis.localStorage) {
  try {
    const data = JSON.parse(storage.getItem(FLAG_KEY));
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

/** Merker für den Gast ergänzen (gesehen/erledigt/ersterExport als ISO-Zeit). Fehler beim Speichern werden ignoriert. */
export function schreibeGastFlag(patch, storage = globalThis.localStorage) {
  const data = leseFlag(storage) ?? {};
  data.gast = { gesehen: null, erledigt: null, ...data.gast, ...patch };
  try { storage.setItem(FLAG_KEY, JSON.stringify(data)); } catch { /* privater Modus oder Speicher voll */ }
  return data;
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
export function kontoBekannt(storage = globalThis.localStorage) {
  try { return storage?.getItem('saldwell:cloud:v1') != null; } catch { return false; }
}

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
export function initGuestOnboarding({ settings, setPath, update, renderItems = () => {} }) {
  const ersterBesuch = document.documentElement.classList.contains('first-run');
  const dialog = document.getElementById('willkommen');
  if (!dialog) return { oeffnen: () => {} };
  const $ = (id) => document.getElementById(id);
  const form = $('wk-form');
  const schritte = [...dialog.querySelectorAll('[data-wk-schritt]')];
  const beruehrt = new Set();
  let angezeigt = null;
  let schliessTimer;

  for (const node of dialog.querySelectorAll('[data-wk-text]')) node.textContent = TEXTE[node.dataset.wkText];
  $('wk-klein-info').dataset.tip = TEXTE.kleinInfo;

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

  /** Fehler je Eingabefeld; leere Steuerangabe ist erlaubt (die Karte im Formular erinnert weiter daran). */
  function fehlerJeFeld() {
    const fehler = fehlendeMindestangaben(entwurf());
    const result = new Map();
    for (const f of FELDER) {
      if (f.key === 'steuer' && !filled($(f.id).value)) continue;
      const treffer = fehler.find((e) => f.felder.includes(e.field));
      if (treffer) result.set(f.id, treffer.message);
    }
    return result;
  }

  function zeigeFehler() {
    const fehler = fehlerJeFeld();
    for (const f of FELDER) {
      const input = $(f.id);
      const hinweis = $(`${f.id}-fehler`);
      const meldung = beruehrt.has(f.id) ? fehler.get(f.id) : undefined;
      hinweis.textContent = meldung ?? '';
      hinweis.hidden = !meldung;
      if (meldung) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
      input.closest('.wk-feld').classList.toggle('is-valid', beruehrt.has(f.id) && !meldung && filled(input.value));
    }
    return fehler;
  }

  function fuelle() {
    const s = settings();
    const c = s.company ?? {};
    const steuer = angezeigteSteuerAngabe(c);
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
    fuelle();
    zeigeSchritt('start');
    dialog.showModal();
    $('wk-los').focus();
  }

  $('wk-los').addEventListener('click', () => {
    zeigeSchritt('firma', true);
  });
  $('wk-umsehen').addEventListener('click', () => dialog.close('umsehen'));
  $('wk-spaeter').addEventListener('click', () => dialog.close('spaeter'));

  for (const f of FELDER) {
    $(f.id).addEventListener('blur', () => { beruehrt.add(f.id); zeigeFehler(); });
    // Nach einem Fehler sofort beim Tippen neu prüfen, damit die Meldung verschwindet, sobald es passt
    $(f.id).addEventListener('input', () => {
      if ($(f.id).hasAttribute('aria-invalid') || $(f.id).closest('.wk-feld').classList.contains('is-valid')) zeigeFehler();
    });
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

  dialog.addEventListener('close', () => { clearTimeout(schliessTimer); zeigeSchritt('start'); });

  // Wer hier schon einmal mit Konto angemeldet war (Cloud-Brücke), braucht kein Gast-Willkommen.
  if (ersterBesuch && !leseFlag()?.gast && !kontoBekannt()) {
    schreibeGastFlag({ gesehen: new Date().toISOString() });
    oeffnen();
  }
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

  const schliessen = () => {
    clearTimeout(timer);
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
  karte.addEventListener('mouseenter', () => clearTimeout(timer));
  karte.addEventListener('mouseleave', starteTimer);
  karte.addEventListener('focusout', starteTimer);
  document.addEventListener('visibilitychange', () => { if (!karte.hidden && karte.classList.contains('is-offen')) starteTimer(); });

  function zeigen() {
    $('erfolg-titel').textContent = TEXTE.ersterExport;
    const zusatz = erfolgsZusatz({ bruecke: mitBruecke(), konto: kontoBekannt() });
    const link = $('erfolg-link');
    const hinweis = $('erfolg-hinweis');
    link.hidden = zusatz?.art !== 'konto';
    hinweis.hidden = zusatz?.art !== 'sicherung';
    if (zusatz?.art === 'konto') { link.textContent = zusatz.text; link.href = zusatz.href; }
    if (zusatz?.art === 'sicherung') hinweis.textContent = zusatz.text;
    karte.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => karte.classList.add('is-offen')));
    starteTimer();
  }

  return { nachExport: () => { if (merkeErstenExport()) zeigen(); } };
}
