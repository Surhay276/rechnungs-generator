// Helfer für die Konto-Formulare: sperren während des Sendens, Meldungen (nur textContent),
// Fehlercodes in verständliche Texte, Passwort anzeigen, Token aus dem Adress-Fragment.
import { einblenden } from './bewegung.js';

/** Texte zu den Fehlercodes der API (Du-Form, kurz, ohne Gedankenstriche). */
export const FEHLERTEXTE = Object.freeze({
  auth_required: 'Bitte melde dich an.',
  email_unverified: 'Bitte bestätige zuerst deine E-Mail-Adresse. Den Link findest du in deinem Postfach.',
  login_failed: 'E-Mail oder Passwort stimmt nicht. Prüf die Schreibweise oder nutze „Passwort vergessen?“.',
  no_account: 'Zu dieser E-Mail gibt es noch kein Konto.',
  weak_password: 'Dein Passwort braucht mindestens 10 Zeichen.',
  invalid_email: 'Bitte gib eine gültige E-Mail-Adresse ein.',
  email_taken: 'Mit dieser E-Mail gibt es schon ein Konto.',
  invalid_token: 'Der Link ist ungültig oder abgelaufen. Fordere bitte einen neuen an.',
  rate_limited: 'Zu viele Versuche. Warte bitte ein paar Minuten und versuch es dann noch einmal.',
  csrf: 'Die Anfrage wurde aus Sicherheitsgründen abgelehnt. Lade die Seite neu und versuch es noch einmal.',
  network: 'Keine Verbindung. Prüf dein Internet und versuch es noch einmal.',
});

const ALLGEMEIN = 'Das hat nicht geklappt. Versuch es bitte gleich noch einmal.';

/** Macht aus einem Fehler (ApiFehler oder anderem) einen Text für Nutzer. */
export function fehlerText(fehler) {
  const code = fehler && typeof fehler.code === 'string' ? fehler.code : '';
  if (code && Object.hasOwn(FEHLERTEXTE, code)) return FEHLERTEXTE[code];
  // Unbekannter 4xx-Code: Der Server schreibt seine Meldungen schon für Nutzer.
  const status = fehler && Number.isInteger(fehler.status) ? fehler.status : 0;
  if (status >= 400 && status < 500 && typeof fehler.message === 'string' && fehler.message) return fehler.message;
  return ALLGEMEIN;
}

const ARTEN = ['k-fehler', 'k-erfolg', 'k-hinweis', 'k-warnung'];

/**
 * Zeigt eine Meldung im Element (aria-live-Bereich). Nur textContent, nie HTML.
 * @param {HTMLElement} el
 * @param {string} text
 * @param {'fehler'|'erfolg'|'hinweis'|'warnung'} [art]
 */
export function zeigeMeldung(el, text, art = 'fehler') {
  if (!el) return;
  el.classList.remove(...ARTEN);
  el.textContent = '';
  if (!text) return;
  el.classList.add(`k-${art}`);
  el.setAttribute('role', art === 'fehler' ? 'alert' : 'status');
  el.textContent = text;
  // Auch bei gleicher Meldung kurz neu einblenden, damit man sieht: das ist die Antwort auf den Klick
  einblenden(el);
}

/** Leert die Meldung wieder. */
export function leereMeldung(el) {
  zeigeMeldung(el, '');
}

/**
 * Sperrt bzw. entsperrt alle Felder und Knöpfe eines Formulars.
 * Der Absendeknopf bekommt aria-busy (Ladekreis per CSS) und optional einen anderen Text.
 */
export function sperren(form, an, { ladeText } = {}) {
  form.setAttribute('aria-busy', an ? 'true' : 'false');
  for (const el of form.elements) {
    if (an) {
      el.dataset.warAus = el.disabled ? '1' : '';
      el.disabled = true;
    } else {
      el.disabled = el.dataset.warAus === '1';
      delete el.dataset.warAus;
    }
  }
  const knopf = form.querySelector('button[type="submit"]');
  if (!knopf) return;
  if (an) {
    knopf.setAttribute('aria-busy', 'true');
    if (ladeText) {
      knopf.dataset.text = knopf.textContent;
      knopf.textContent = ladeText;
    }
  } else {
    knopf.removeAttribute('aria-busy');
    if (knopf.dataset.text !== undefined) {
      knopf.textContent = knopf.dataset.text;
      delete knopf.dataset.text;
    }
  }
}

/**
 * Hängt einen Absende-Ablauf an ein Formular: prüfen, sperren, senden, Fehler anzeigen.
 * @param {HTMLFormElement} form
 * @param {HTMLElement} meldung aria-live-Element für Fehler
 * @param {{ pruefen?: () => string, senden: () => Promise<void>, ladeText?: string, felder?: Record<string, HTMLElement> }} ablauf
 *   pruefen liefert einen Fehlertext oder '' (alles gut) und markiert die Felder (markiere mit Text).
 *   Steht am ersten markierten Feld noch kein Text, kommt der zurückgegebene Text dorthin.
 *   senden darf werfen (ApiFehler). felder ordnet Fehlercodes des Servers einem Feld zu.
 */
export function beimAbsenden(form, meldung, { pruefen, senden, ladeText = 'Einen Moment …', felder = {} }) {
  let laeuft = false;
  feldfehlerLoeschenBeimTippen(form);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (laeuft) return;
    leereMeldung(meldung);
    const problem = pruefen ? pruefen() : '';
    if (problem) {
      // Untitled UI: Fehler stehen am Feld. Der Kasten oben nur, wenn kein Feld markiert ist.
      const erstes = form.querySelector('[aria-invalid="true"]');
      if (!erstes) zeigeMeldung(meldung, problem, 'fehler');
      else if (!fehlerZeile(erstes)?.textContent) markiere(erstes, true, problem);
      erstes?.focus();
      return;
    }
    laeuft = true;
    sperren(form, true, { ladeText });
    let feld = null;
    try {
      await senden();
    } catch (fehler) {
      // Server-Fehler, die zu genau einem Feld gehören (z. B. weak_password), stehen am Feld
      const code = fehler && typeof fehler.code === 'string' ? fehler.code : '';
      feld = code && Object.hasOwn(felder, code) ? felder[code] : null;
      if (feld) markiere(feld, true, fehlerText(fehler));
      else zeigeMeldung(meldung, fehlerText(fehler), 'fehler');
    } finally {
      laeuft = false;
      sperren(form, false);
    }
    feld?.focus();
  });
}

/** Zeile mit dem Fehlertext unter dem Feld (id „<feld>-fehler“), falls es sie gibt. */
function fehlerZeile(feld) {
  const el = feld.id ? document.getElementById(`${feld.id}-fehler`) : null;
  return el && (el.classList.contains('k-feld-fehler') || el.classList.contains('k-feld-hinweis')) ? el : null;
}

/** Legt die Fehlerzeile an: am Ende der .k-feld-Gruppe, bei Haken direkt nach dem Label, bei Beträgen nach der Hülle. */
function neueFehlerZeile(feld) {
  const el = document.createElement('p');
  el.className = 'k-feld-fehler';
  el.id = `${feld.id}-fehler`;
  const haken = feld.closest('.k-haken');
  const gruppe = haken ? null : feld.closest('.k-feld');
  if (gruppe) gruppe.append(el);
  else (haken ?? feld.closest('.r-betrag') ?? feld).after(el);
  return el;
}

/** Nimmt eine id in aria-describedby auf oder wieder heraus (andere ids bleiben). */
function beschreibung(feld, id, an) {
  const ids = new Set((feld.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean));
  if (an) ids.add(id); else ids.delete(id);
  if (ids.size) feld.setAttribute('aria-describedby', [...ids].join(' '));
  else feld.removeAttribute('aria-describedby');
}

/**
 * Markiert ein Feld als fehlerhaft (oder nicht) für Screenreader und Optik.
 * Mit text steht der Fehler direkt unter dem Feld (Untitled UI: roter Rand, Text darunter, keine Füllung).
 * Ohne Fehler verschwindet auch der Text wieder.
 * @param {HTMLElement} feld
 * @param {boolean} fehlerhaft
 * @param {string} [text]
 */
export function markiere(feld, fehlerhaft, text = '') {
  if (!feld) return;
  if (fehlerhaft) feld.setAttribute('aria-invalid', 'true');
  else feld.removeAttribute('aria-invalid');
  const zeigen = Boolean(fehlerhaft && text);
  let zeile = fehlerZeile(feld);
  if (!zeile && !zeigen) return;
  zeile ??= neueFehlerZeile(feld);
  zeile.classList.add('k-feld-fehler');
  const neu = zeigen && zeile.textContent !== text;
  zeile.textContent = zeigen ? text : '';
  zeile.hidden = !zeigen;
  beschreibung(feld, zeile.id, zeigen);
  if (neu) einblenden(zeile);
}

/**
 * Beim Tippen bzw. Ändern verschwindet der Fehler am Feld (beim nächsten Absenden kommt er wieder,
 * falls er noch gilt). Felder mit data-fehler-selbst prüfen sich selbst (z. B. Passwort wiederholen).
 */
export function feldfehlerLoeschenBeimTippen(form) {
  const weg = (ev) => {
    const feld = ev.target;
    if (!(feld instanceof HTMLElement) || feld.getAttribute('aria-invalid') !== 'true' || 'fehlerSelbst' in feld.dataset) return;
    markiere(feld, false);
  };
  form.addEventListener('input', weg);
  form.addEventListener('change', weg);
}

/** Sehr einfache Prüfung, ob etwas wie eine E-Mail-Adresse aussieht (genauer prüft der Server). */
export function siehtAusWieEmail(text) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) && text.length <= 254;
}

export const PASSWORT_MIN = 10;
export const PASSWORT_MAX = 200;

/**
 * Live-Hinweis zur Passwortlänge (Element mit aria-live).
 * @returns {() => void} Funktion zum erneuten Auswerten
 */
export function passwortHinweis(input, hinweis) {
  const aktualisieren = () => {
    const n = [...input.value].length;
    hinweis.classList.remove('ist-ok', 'ist-fehler');
    if (n === 0) {
      hinweis.textContent = `Mindestens ${PASSWORT_MIN} Zeichen.`;
    } else if (n < PASSWORT_MIN) {
      const fehlt = PASSWORT_MIN - n;
      hinweis.textContent = fehlt === 1 ? 'Noch 1 Zeichen.' : `Noch ${fehlt} Zeichen.`;
    } else if (n > PASSWORT_MAX) {
      hinweis.textContent = `Höchstens ${PASSWORT_MAX} Zeichen.`;
      hinweis.classList.add('ist-fehler');
    } else {
      hinweis.textContent = 'Länge passt.';
      hinweis.classList.add('ist-ok');
    }
    if (n >= PASSWORT_MIN && n <= PASSWORT_MAX) markiere(input, false);
  };
  input.addEventListener('input', aktualisieren);
  aktualisieren();
  return aktualisieren;
}

export const TEXT_UNGLEICH = 'Die Passwörter stimmen nicht überein.';

/**
 * Feld „Passwort wiederholen“: prüft nach dem Verlassen des Feldes und beim Absenden.
 * Ist der Fehler einmal sichtbar, verschwindet er beim Tippen, sobald beide gleich sind.
 * @returns {() => boolean} beim Absenden aufrufen: true, wenn beide Felder gleich sind
 */
export function wiederholungBinden(passwort, wiederholung, hinweis) {
  let sichtbar = false;
  wiederholung.dataset.fehlerSelbst = '';
  if (hinweis) hinweis.hidden = true; // früherer Platz des Textes, er steht jetzt in der Fehlerzeile
  const zeige = (fehler) => {
    sichtbar = fehler;
    markiere(wiederholung, fehler, TEXT_UNGLEICH);
  };
  const ungleich = () => wiederholung.value !== passwort.value;
  // Nicht beim Wechsel auf den Absendeknopf: der Text würde den Knopf unter dem Klick wegschieben,
  // das Absenden prüft ohnehin
  wiederholung.addEventListener('blur', (ev) => {
    if (wiederholung.value && ev.relatedTarget?.type !== 'submit') zeige(ungleich());
  });
  for (const feld of [passwort, wiederholung]) feld.addEventListener('input', () => { if (sichtbar) zeige(ungleich()); });
  // Beim Absenden: Fehler zeigen (auch bei leerem Wiederholungsfeld)
  return () => {
    zeige(ungleich());
    return !sichtbar;
  };
}

/**
 * Adresse der Anmeldeseite mit vorbefüllter E-Mail und sicherem Weiterleitungsziel.
 * @param {{ email?: string, weiter?: string, bestaetigt?: boolean, seite?: string }} [teile]
 */
export function anmeldeAdresse({ email = '', weiter = '', bestaetigt = false, seite = '/konto/anmelden.html' } = {}) {
  const p = new URLSearchParams();
  const mail = String(email ?? '').trim();
  if (mail && siehtAusWieEmail(mail)) p.set('email', mail);
  if (bestaetigt) p.set('bestaetigt', '1');
  const ziel = sicheresZiel(weiter, '');
  if (ziel) p.set('weiter', ziel);
  const q = p.toString();
  return q ? `${seite}?${q}` : seite;
}

/** Knopf zum Anzeigen/Verbergen eines Passworts (aria-pressed, Icon per CSS). */
export function passwortUmschalter(knopf, input) {
  knopf.addEventListener('click', () => {
    const zeigen = input.type === 'password';
    input.type = zeigen ? 'text' : 'password';
    knopf.setAttribute('aria-pressed', zeigen ? 'true' : 'false');
    knopf.setAttribute('aria-label', zeigen ? 'Passwort verbergen' : 'Passwort anzeigen');
    knopf.title = knopf.getAttribute('aria-label');
    input.focus();
  });
}

/** Verbindet alle Knöpfe [data-passwort-fuer="<id>"] mit ihrem Feld. */
export function allePasswortUmschalter(wurzel = document) {
  for (const knopf of wurzel.querySelectorAll('[data-passwort-fuer]')) {
    const input = document.getElementById(knopf.dataset.passwortFuer);
    if (input) passwortUmschalter(knopf, input);
  }
}

/**
 * Liest den Token aus dem Fragment (#token=…) und entfernt das Fragment sofort aus der Adresse,
 * damit er nicht im Verlauf, in Lesezeichen oder beim Teilen auftaucht.
 */
export function tokenAusHash() {
  const hash = location.hash.startsWith('#') ? location.hash.slice(1) : '';
  const token = new URLSearchParams(hash).get('token') || '';
  if (hash) {
    try { history.replaceState(null, '', location.pathname + location.search); } catch { /* egal */ }
  }
  return /^[A-Za-z0-9_-]{16,200}$/.test(token) ? token : '';
}

/**
 * Prüft ein Weiterleitungsziel: nur Pfade auf dieser Seite ("/…", aber nicht "//…" oder "/\…").
 * @returns {string} sicheres Ziel oder der Standard
 */
export function sicheresZiel(weiter, standard = '/konto/') {
  if (typeof weiter !== 'string' || !weiter.startsWith('/')) return standard;
  if (weiter.startsWith('//') || weiter.startsWith('/\\')) return standard;
  // keine Steuerzeichen oder Leerraum (Browser entfernen manche und machen daraus "//")
  if (/[\s\u0000-\u001f\u007f\\]/.test(weiter)) return standard;
  return weiter;
}

/** Wechselt von einer Ansicht zur anderen und setzt den Fokus auf deren Überschrift. */
export function zeigeAnsicht(alt, neu) {
  if (alt) alt.hidden = true;
  neu.hidden = false;
  const titel = neu.querySelector('h1, h2');
  if (titel) {
    titel.setAttribute('tabindex', '-1');
    titel.focus({ preventScroll: true });
  }
  window.scrollTo({ top: 0 });
}

export const TEXT_MAIL_UNTERWEGS = 'Neue Mail ist unterwegs. Schau auch im Spam-Ordner nach.';
export const TEXT_ERNEUT_FREI = 'Du kannst die Mail jetzt erneut senden.';
export const SPERRE_ERNEUT_MS = 60 * 1000;

/** Restzeit als „m:ss“ (aufgerundet auf ganze Sekunden), z. B. 59000 → „0:59“. */
export function restZeit(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Knopf „Mail erneut senden“: ruft anfordern() auf, zeigt danach eine ruhige Zeile im Status-Element
 * und sperrt den Knopf eine Weile (gegen Doppelklicks und unnötige Mails).
 *
 * Mit countdown zählt der Knopf die Sperre sichtbar herunter („Erneut senden in 0:59“). Er bleibt dabei
 * fokussierbar (aria-disabled statt disabled, der Fokus springt nicht weg). Screenreader hören nur Start
 * (Statuszeile) und Ende (ansage), nicht jede Sekunde: der Knopf selbst ist kein Live-Bereich.
 * @param {HTMLButtonElement} knopf
 * @param {HTMLElement} status
 * @param {() => Promise<void>} anfordern
 * @param {{ sperreMs?: number, statusText?: string, countdown?: (zeit: string) => string, ansage?: HTMLElement }} [optionen]
 */
export function erneutSendenKnopf(knopf, status, anfordern, {
  sperreMs = SPERRE_ERNEUT_MS, statusText = TEXT_MAIL_UNTERWEGS, countdown = null, ansage = null,
} = {}) {
  let uhr = 0;
  let gesperrt = false;
  let original = knopf.textContent;
  const sperre = (an) => {
    gesperrt = an;
    if (countdown) {
      if (an) knopf.setAttribute('aria-disabled', 'true');
      else knopf.removeAttribute('aria-disabled');
    } else {
      knopf.disabled = an;
    }
  };
  const frei = () => {
    clearInterval(uhr);
    clearTimeout(uhr);
    sperre(false);
    if (!countdown) return;
    knopf.textContent = original;
    if (ansage) ansage.textContent = TEXT_ERNEUT_FREI;
  };
  knopf.addEventListener('click', async () => {
    if (gesperrt || knopf.disabled) return;
    original = knopf.textContent;
    sperre(true);
    if (ansage) ansage.textContent = '';
    knopf.setAttribute('aria-busy', 'true');
    let ok = false;
    try {
      await anfordern();
      ok = true;
      status.textContent = statusText;
    } catch (fehler) {
      status.textContent = fehlerText(fehler);
    } finally {
      knopf.removeAttribute('aria-busy');
    }
    einblenden(status);
    if (!ok) { sperre(false); return; }
    clearInterval(uhr);
    clearTimeout(uhr);
    if (!countdown) { uhr = setTimeout(frei, sperreMs); return; }
    const ende = Date.now() + sperreMs;
    const ticken = () => {
      const rest = ende - Date.now();
      if (rest <= 0) { frei(); return; }
      knopf.textContent = countdown(restZeit(rest));
    };
    ticken();
    uhr = setInterval(ticken, Math.min(1000, sperreMs));
  });
}
