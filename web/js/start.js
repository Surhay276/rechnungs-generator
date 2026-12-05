/**
 * Startseite der Gratis-App: kurzer Überblick (Kennzahlen, letzte Rechnungen, Hinweis zur Sicherung)
 * statt direkt im Editor zu landen. Berechnung in start-logik.js, hier nur Anzeige und Umschalten.
 *
 * Ansicht: html.view-start (setzt boot.js schon vor dem ersten Zeichnen). Die zuletzt gewählte Ansicht
 * merkt sich der Tab in sessionStorage 'saldwell:ansicht', damit ein Neuladen (z. B. durch die
 * Cloud-Brücke) im Editor bleibt.
 */
import { formatMoney, formatDate, isLocked, todayIso } from '../../shared/invoice.js?v=39';
import { $, el, icon, prefersReducedMotion } from './ui.js?v=39';
import { state, invoice, persist } from './store.js?v=39';
import {
  kennzahlen, letzte, istLeer, statusSatz, hatInhalt, anzahlRechnungen, entwuerfeInfo, neuerWeg, ohneNeu,
} from './start-logik.js?v=39';
import { gastSchritte, sitzungAngekuendigt } from './onboarding.js?v=39';

const ANSICHT_KEY = 'saldwell:ansicht';
// Übergabe an die Cloud-Brücke (nur am Server): ?neu=angebot oder ?neu=serie, mit der id des frischen Entwurfs
const NEU_KEY = 'saldwell:neu';
const root = document.documentElement;
const minus = (text) => text.replace(/^-/, '−');
const anzahlText = (n) => (n ? anzahlRechnungen(n) : 'Keine Rechnungen');

function merke(ansicht) {
  try { sessionStorage.setItem(ANSICHT_KEY, ansicht); } catch { /* egal */ }
}

/** Zählt einen Betrag in ganzen Cent hoch; der letzte Text ist genau formatMoney(ziel). */
function hochzaehlen(node, ziel) {
  const ende = formatMoney(ziel, 'EUR');
  if (!ziel || prefersReducedMotion()) { node.textContent = ende; return; }
  const dauer = 600;
  const start = performance.now();
  const schritt = (jetzt) => {
    const t = Math.min(1, (jetzt - start) / dauer);
    const anteil = 1 - (1 - t) ** 3;
    node.textContent = t < 1 ? formatMoney(Math.round(ziel * anteil), 'EUR') : ende;
    if (t < 1) requestAnimationFrame(schritt);
  };
  node.textContent = formatMoney(0, 'EUR');
  requestAnimationFrame(schritt);
}

/**
 * Mit Konto angemeldet? Die Cloud-Brücke zeigt dann ein Abzeichen ohne „Anmelden“.
 * Bis die Brücke geladen ist, gilt der Sitzungs-Hinweis des Servers (kein Gast-Text, der gleich wieder verschwindet).
 */
const angemeldet = () => {
  const knopf = document.getElementById('sw-konto');
  return knopf ? !knopf.classList.contains('sw-konto--anmelden') : sitzungAngekuendigt();
};
/** Läuft die App am Server (mit Cloud-Brücke)? Nur dort gibt es /konto/. */
const mitServer = () => Boolean(document.querySelector('script[src*="cloud-bruecke"]'));

/**
 * @param app { open(id), neueRechnung({ leise }), openDrawer(dialog), renderArchive(), openSettings(feld?) }
 */
export function initStart(app) {
  const section = $('#start');
  const archiv = $('#archive');
  let wechselnNachArchiv = false;
  let wechselZiel = null; // Fokus nach dem Wechsel aus dem Archiv: Kundenfeld bei „Neue Rechnung“, sonst die Überschrift

  // Hinweise für Gäste: lokale Sicherung (immer) und, nur am Server, eine ruhige Zeile zum kostenlosen Konto.
  // Angemeldet: beides ausblenden, die Cloud-Brücke sichert dann selbst.
  // Nur bei einem Wechsel neu zeichnen: Der MutationObserver unten ruft das bei jeder Änderung im <body> auf,
  // und ein erneutes replaceChildren löste sonst selbst wieder eine Änderung aus (Endlosschleife, Seite hängt).
  let hinweisStand = null;
  function renderHinweis() {
    const gast = !angemeldet();
    const stand = gast ? (mitServer() ? 'gast-server' : 'gast') : 'konto';
    if (stand === hinweisStand) return;
    hinweisStand = stand;
    $('#start-hinweis').hidden = !gast;
    const zeile = $('#start-konto');
    if (gast && mitServer()) {
      zeile.replaceChildren('Zahlungen verfolgen, erinnern und in der Cloud sichern: mit einem ',
        el('a', { href: '/konto/registrieren.html', textContent: 'kostenlosen Konto' }), '.');
      zeile.hidden = false;
    } else if (!gast) {
      // Angemeldet: eine ruhige Zeile statt Gast-Einrichtung, Zahlen und Zahlungen stehen in der Übersicht
      zeile.replaceChildren('Deine Rechnungen werden in deinem Konto gesichert. ',
        el('a', { href: '/konto/', textContent: 'Zur Übersicht' }));
      zeile.hidden = false;
    } else {
      zeile.replaceChildren();
      zeile.hidden = true;
    }
    // Begrüßung und Einrichtung hängen ebenfalls davon ab, ob ein Konto angemeldet ist
    $('#start-satz').textContent = statusSatz(kennzahlen(state.store.invoices, todayIso(), state.store.settings), istLeer(state.store.invoices), !gast);
    renderSchritte();
  }

  $('#start-sichern').replaceChildren(el('button', {
    type: 'button', className: 'link-btn', textContent: 'Sicherung herunterladen',
    onclick: () => {
      app.openSettings();
      const knopf = $('#backup-export');
      knopf?.scrollIntoView({ block: 'center' });
      knopf?.focus();
    },
  }));

  // Einrichtungsschritte aus onboarding.js. Synchron (das Modul lädt app.js ohnehin), damit die Karte
  // schon beim ersten Zeichnen steht und nichts darunter nach unten springt.
  function renderSchritte() {
    const karte = $('#start-schritte');
    // Angemeldet: keine Gast-Einrichtung (Sicherung und Firmendaten laufen über das Konto)
    let schritte = null;
    if (!angemeldet()) { try { schritte = gastSchritte(state.store); } catch { schritte = null; } }
    if (!Array.isArray(schritte) || !schritte.length) { karte.hidden = true; return; }
    $('#start-schritte-liste').replaceChildren(...schritte.map((s) => el('li', { className: `start-schritt${s.erledigt ? ' is-erledigt' : ''}` },
      el('span', { className: 'start-schritt-haken', ariaHidden: 'true' }, s.erledigt ? icon('check') : ''),
      el('span', { textContent: s.label }),
      s.erledigt ? el('span', { className: 'start-sr', textContent: ' (erledigt)' }) : '')));
    karte.hidden = false;
  }

  function render() {
    const invoices = state.store.invoices;
    const heute = todayIso();
    const settings = state.store.settings;
    const zahlen = kennzahlen(invoices, heute, settings);
    const leer = istLeer(invoices);
    $('#start-satz').textContent = statusSatz(zahlen, leer, angemeldet());
    const aktuell = invoice();
    $('#start-weiter').hidden = !(aktuell && !isLocked(aktuell) && hatInhalt(aktuell));

    for (const key of ['monat', 'jahr']) {
      const kachel = section.querySelector(`[data-kachel="${key}"]`);
      const topf = zahlen[key];
      hochzaehlen(kachel.querySelector('.start-kachel-wert'), topf.summe);
      const info = [anzahlText(topf.anzahl)];
      if (topf.andere) info.push(`${topf.andere} in Fremdwährung, nicht summiert`);
      kachel.querySelector('.start-kachel-info').textContent = info.join(' · ');
    }
    const entwuerfe = section.querySelector('[data-kachel="entwuerfe"]');
    entwuerfe.querySelector('.start-kachel-wert').textContent = String(zahlen.entwuerfe);
    entwuerfe.querySelector('.start-kachel-info').textContent = entwuerfeInfo(zahlen.entwuerfe);

    const zeilen = letzte(invoices, settings);
    $('#start-liste').replaceChildren(...zeilen.map((z) => el('li', {},
      el('button', { type: 'button', className: 'start-zeile', onclick: () => oeffne(z.id) },
        el('span', { className: 'start-zeile-haupt' },
          el('span', { className: 'start-zeile-nummer', textContent: z.nummer }),
          el('span', { className: 'start-zeile-kunde', textContent: z.kunde })),
        el('span', { className: 'start-zeile-datum', textContent: formatDate(z.datum) }),
        el('span', { className: 'start-zeile-betrag mono', textContent: z.betrag === null ? '-' : minus(formatMoney(z.betrag, z.waehrung)) }),
        el('span', { className: `start-pill start-pill--${z.status}`, textContent: z.statusText })))));
    $('#start-leer').hidden = zeilen.length > 0;
    $('#start-alle').hidden = zeilen.length === 0;

    renderHinweis();
    renderSchritte();
  }

  // Fokus nach einem Ansichtswechsel nicht auf <body> fallen lassen (Tastatur und Screenreader)
  const fokus = (node) => node?.focus({ preventScroll: true });

  function zeigeStart() {
    render();
    // Animation bei jedem Anzeigen neu starten
    section.classList.remove('is-animiert');
    void section.offsetWidth;
    section.classList.add('is-animiert');
    section.hidden = false;
    root.classList.add('view-start');
    root.classList.remove('start-laedt'); // boot.js: bis hierher unsichtbar, damit beim Laden nichts springt
    merke('start');
    $('#scroller').scrollTo?.({ top: 0 });
  }

  /** @param {HTMLElement|null} [ziel] Fokusziel im Editor; ohne Angabe die Überschrift (#doc-title) */
  function zeigeEditor(ziel) {
    const warStart = root.classList.contains('view-start');
    section.hidden = true;
    root.classList.remove('view-start', 'start-laedt');
    merke('editor');
    $('#scroller').scrollTo?.({ top: 0 });
    if (warStart || ziel) fokus(ziel instanceof HTMLElement ? ziel : $('#doc-title'));
  }

  function oeffne(id) {
    zeigeEditor();
    app.open(id);
    fokus($('#doc-title'));
  }

  $('#start-neu').addEventListener('click', () => {
    zeigeEditor();
    $('#new-invoice').click(); // wie im Archiv: nimmt einen leeren Entwurf oder legt eine neue Rechnung an, Fokus auf den Kunden
  });
  $('#start-weiter').addEventListener('click', () => zeigeEditor());
  $('#start-alle').addEventListener('click', () => { app.renderArchive(); app.openDrawer(archiv); });
  $('#open-start').addEventListener('click', () => { zeigeStart(); fokus($('#start-titel')); });

  // Aus dem Archiv heraus eine Rechnung öffnen, kopieren, stornieren oder neu anlegen: danach in den Editor
  archiv.addEventListener('click', (e) => {
    if (!root.classList.contains('view-start')) return;
    if (e.target.closest('.invoice-open, #new-invoice') || e.target.closest('.icon-btn')?.querySelector('use[href="#i-copy"], use[href="#i-undo"]')) {
      wechselnNachArchiv = true;
      wechselZiel = e.target.closest('#new-invoice') ? 'kunde' : null;
    }
  }, true);
  archiv.addEventListener('close', () => {
    if (!root.classList.contains('view-start')) return;
    if (wechselnNachArchiv) zeigeEditor(wechselZiel === 'kunde' ? kundenFeld() : null); else render();
    wechselnNachArchiv = false;
    wechselZiel = null;
  });
  // Einstellungen (z. B. Sicherung eingespielt, Beispiel geladen): Zahlen frisch berechnen
  $('#settings').addEventListener('close', () => { if (root.classList.contains('view-start')) render(); });

  // Die Cloud-Brücke zeigt ihr Abzeichen erst nach dem Laden: ein paar Sekunden darauf achten
  if (mitServer()) {
    const beobachter = new MutationObserver(renderHinweis);
    beobachter.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    setTimeout(() => beobachter.disconnect(), 8000);
  }

  if (root.classList.contains('view-start')) zeigeStart(); else merke('editor');

  // Direkter Weg aus dem Konto oder von außen: /?neu=rechnung (auch angebot, serie). Genau einmal:
  // Der Parameter verschwindet sofort aus der Adresse, ein Neuladen legt also nichts doppelt an.
  const weg = neuerWeg(location.search);
  if (weg) {
    zeigeEditor();
    app.neueRechnung({ leise: true }); // ein leerer offener Entwurf reicht, sonst ein frischer (ohne Toast)
    persist(); // sofort, damit die Cloud-Brücke den frischen Entwurf schon beim ersten Abgleich sieht
    try {
      if (weg === 'rechnung') sessionStorage.removeItem(NEU_KEY);
      else sessionStorage.setItem(NEU_KEY, JSON.stringify({ weg, id: state.store.currentId, zeit: Date.now() }));
    } catch { /* ohne sessionStorage: nur die neue Rechnung */ }
    history.replaceState(history.state, '', ohneNeu(location.pathname, location.search, location.hash));
    $('[data-field="customer.name"]')?.focus({ preventScroll: true });
  }
  return { zeigeStart, zeigeEditor, render };
}
