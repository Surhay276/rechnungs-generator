// Helfer für die Konto-Formulare: sperren während des Sendens, Meldungen (nur textContent),
// Fehlercodes in verständliche Texte, Passwort anzeigen, Token aus dem Adress-Fragment.
import { einblenden } from './bewegung.js';

/** Texte zu den Fehlercodes der API (Du-Form, kurz, ohne Gedankenstriche). */
export const FEHLERTEXTE = Object.freeze({
  auth_required: 'Bitte melde dich an.',
  email_unverified: 'Bitte bestätige zuerst deine E-Mail-Adresse. Den Link findest du in deinem Postfach.',
  login_failed: 'E-Mail oder Passwort stimmt nicht. Prüf die Schreibweise oder nutze „Passwort vergessen?“.',
  weak_password: 'Dein Passwort braucht mindestens 10 Zeichen.',
  invalid_email: 'Bitte gib eine gültige E-Mail-Adresse ein.',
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
 * @param {{ pruefen?: () => string, senden: () => Promise<void>, ladeText?: string }} ablauf
 *   pruefen liefert einen Fehlertext oder '' (alles gut). senden darf werfen (ApiFehler).
 */
export function beimAbsenden(form, meldung, { pruefen, senden, ladeText = 'Einen Moment …' }) {
  let laeuft = false;
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (laeuft) return;
    leereMeldung(meldung);
    const problem = pruefen ? pruefen() : '';
    if (problem) {
      zeigeMeldung(meldung, problem, 'fehler');
      form.querySelector('[aria-invalid="true"]')?.focus();
      return;
    }
    laeuft = true;
    sperren(form, true, { ladeText });
    try {
      await senden();
    } catch (fehler) {
      zeigeMeldung(meldung, fehlerText(fehler), 'fehler');
    } finally {
      laeuft = false;
      sperren(form, false);
    }
  });
}

/** Markiert ein Feld als fehlerhaft (oder nicht) für Screenreader und Optik. */
export function markiere(feld, fehlerhaft) {
  if (!feld) return;
  if (fehlerhaft) feld.setAttribute('aria-invalid', 'true');
  else feld.removeAttribute('aria-invalid');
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
