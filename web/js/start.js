/**
 * Startseite der Gratis-App: ruhiger Überblick mit einer Hauptaktion („Neue Rechnung“). Kennzahlen und letzte
 * Rechnungen erscheinen erst, wenn es Rechnungen gibt. Berechnung in start-logik.js, hier nur Anzeige und Umschalten.
 *
 * Ansicht: html.view-start (setzt boot.js schon vor dem ersten Zeichnen). Die zuletzt gewählte Ansicht
 * merkt sich der Tab in sessionStorage 'saldwell:ansicht', damit ein Neuladen (z. B. durch die
 * Cloud-Brücke) im Editor bleibt.
 */
import { formatMoney, formatDate, isLocked, todayIso } from '../../shared/invoice.js?v=47';
import { $, el, icon, prefersReducedMotion } from './ui.js?v=47';
import { state, invoice, persist } from './store.js?v=47';
import {
  kennzahlen, letzte, istLeer, statusSatz, hatInhalt, anzahlRechnungen, entwuerfeInfo, neuerWeg, ohneNeu,
} from './start-logik.js?v=47';
import { gastSchritte, sitzungAngekuendigt } from './onboarding.js?v=47';
import { fehlendeMindestangaben } from '../../shared/firma-minimum.js?v=47';
import { begruessungFuer, vornameAus } from '../../shared/begruessung.js?v=47';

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
 * Angemeldet am Server: Die Gast-Startseite entfällt, ihre Rolle übernimmt die Übersicht unter /konto/.
 * Gäste und der statische Build (ohne Brücke) behalten die Startseite wie bisher.
 */
const UEBERSICHT = '/konto/';
const mitUebersicht = () => mitServer() && angemeldet();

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
    const zeile = $('#start-konto');
    if (gast && mitServer()) {
      zeile.replaceChildren('Mit einem ', el('a', { href: '/konto/registrieren.html', textContent: 'kostenlosen Konto' }), ' sind deine Rechnungen sicher gespeichert.');
      zeile.hidden = false;
    } else if (!gast) {
      // Angemeldet: eine ruhige Zeile statt Gast-Einrichtung, Zahlen und Zahlungen stehen in der Übersicht
      zeile.replaceChildren('In deinem Konto gesichert. ', el('a', { href: '/konto/', textContent: 'Zur Übersicht' }));
      zeile.hidden = false;
    } else {
      zeile.replaceChildren();
      zeile.hidden = true;
    }
    // Ruhige Zeile im Kopf von „Letzte Rechnungen“: nur für Gäste, angemeldet sichert die Cloud-Brücke
    $('#start-lokal').hidden = !gast;
    // Begrüßung und Einrichtung hängen ebenfalls davon ab, ob ein Konto angemeldet ist
    $('#start-satz').textContent = statusSatz(kennzahlen(state.store.invoices, todayIso(), state.store.settings), istLeer(state.store.invoices), !gast);
    renderSchritte();
  }


  // Einrichtungsschritte aus onboarding.js. Synchron (das Modul lädt app.js ohnehin), damit Startkarte und
  // Einrichtung schon beim ersten Zeichnen stehen und nichts darunter nach unten springt.
  // Noch nichts angefangen: Startkarte mit drei Wegen (statt Nullen und Liste). Danach: kompakte Einrichtung
  // neben „Letzte Rechnungen“, bis alles erledigt ist. Angemeldet: beides nicht (das Konto übernimmt).
  function renderSchritte() {
    const leer = istLeer(state.store.invoices);
    let schritte = null;
    if (!angemeldet()) { try { schritte = gastSchritte(state.store); } catch { schritte = null; } }
    const gast = Array.isArray(schritte) && schritte.length > 0;
    const erledigt = new Set(gast ? schritte.filter((s) => s.erledigt).map((s) => s.key) : []);

    const los = $('#start-los');
    los.hidden = !(gast && leer);
    for (const kachel of los.querySelectorAll('[data-los]')) {
      const fertig = erledigt.has(kachel.dataset.los);
      kachel.classList.toggle('is-erledigt', fertig);
      kachel.querySelector('.start-los-sr').textContent = fertig ? ' (erledigt)' : '';
    }

    const karte = $('#start-schritte');
    const offen = gast ? schritte.filter((s) => !s.erledigt) : [];
    karte.hidden = leer || !offen.length;
    $('#start-raster').classList.toggle('mit-einrichtung', !karte.hidden);
    if (karte.hidden) return;
    const fertig = schritte.length - offen.length;
    $('#start-fortschritt-text').textContent = `${fertig}/${schritte.length}`;
    $('#start-fortschritt').setAttribute('aria-label', `${fertig} von ${schritte.length} erledigt`);
    $('#start-fortschritt-wert').setAttribute('stroke-dasharray', `${Math.round((fertig / schritte.length) * 100)} 100`);
    $('#start-schritte-liste').replaceChildren(...offen.map((s) => el('li', {},
      el('button', { type: 'button', className: 'start-schritt', onclick: () => schrittStarten(s.key) },
        el('span', { className: 'start-schritt-haken', ariaHidden: 'true' }),
        el('span', { className: 'start-schritt-text', textContent: s.label }),
        icon('right')))));
    const zeile = $('#start-schritte-erledigt');
    zeile.replaceChildren(icon('check'), el('span', { textContent: `${fertig} erledigt` }));
    zeile.hidden = fertig === 0;
  }

  /** Firmendaten: Einstellungen beim ersten fehlenden Pflichtfeld öffnen (wie der Hinweis im Editor). */
  const firmaOeffnen = () => app.openSettings(fehlendeMindestangaben(state.store.settings)[0]?.field ?? 'company.name');
  const neueRechnung = () => { zeigeEditor(); $('#new-invoice').click(); };
  /** Sicherung herunterladen wie in den Einstellungen (setzt „Letzte Sicherung“, Toast, Einrichtung frisch über #backup-status). */
  const sichern = () => $('#backup-export').click();

  function schrittStarten(key) {
    if (key === 'firma') firmaOeffnen();
    else if (key === 'sicherung') sichern();
    else if (key === 'rechnung' && !$('#start-weiter').hidden) zeigeEditor();
    else neueRechnung();
  }

  function render() {
    const invoices = state.store.invoices;
    const heute = todayIso();
    const settings = state.store.settings;
    const zahlen = kennzahlen(invoices, heute, settings);
    const leer = istLeer(invoices);
    // Gruß nach Tageszeit, mit Vornamen nur aus einem eindeutigen Personennamen im Feld „Ansprechpartner“.
    // Die Startseite ist bis zum ersten render() unsichtbar (boot.js: start-laedt), der Wechsel springt also nicht.
    $('#start-titel').textContent = begruessungFuer(new Date(), vornameAus(settings?.company?.contact));
    $('#start-satz').textContent = statusSatz(zahlen, leer, angemeldet());
    const aktuell = invoice();
    $('#start-weiter').hidden = !(aktuell && !isLocked(aktuell) && hatInhalt(aktuell));

    for (const key of ['monat', 'jahr']) {
      const kachel = section.querySelector(`[data-kachel="${key}"]`);
      const topf = zahlen[key];
      hochzaehlen(kachel.querySelector('.start-kachel-wert'), topf.summe);
      const info = [anzahlText(topf.anzahl)];
      if (topf.andere) info.push(`${topf.andere} in Fremdwährung`);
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
    // Noch nichts angefangen: keine Nullen, stattdessen die Startkarte (renderSchritte)
    $('#start-kacheln').hidden = leer;

    renderHinweis();
    renderSchritte();
  }

  // Fokus nach einem Ansichtswechsel nicht auf <body> fallen lassen (Tastatur und Screenreader)
  const fokus = (node) => node?.focus({ preventScroll: true });

  function zeigeStart() {
    // Angemeldet: zurück in die Übersicht des Kontos statt auf die Gast-Startseite
    if (mitUebersicht()) { location.assign(UEBERSICHT); return; }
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

  // wie im Archiv: nimmt einen leeren Entwurf oder legt eine neue Rechnung an, Fokus auf den Kunden
  $('#start-neu').addEventListener('click', neueRechnung);
  $('#start-sichern').addEventListener('click', sichern);
  // Startkarte: drei Wege für den ersten Besuch
  $('#start-los').addEventListener('click', (e) => {
    const weg = e.target.closest('[data-los]')?.dataset.los;
    if (weg === 'firma') firmaOeffnen();
    else if (weg === 'rechnung') neueRechnung();
    else if (weg === 'sicherung') $('#backup-input').click(); // Dateiauswahl wie „Sicherung einspielen“ in den Einstellungen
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
  // Sicherung heruntergeladen oder eingespielt (auch direkt von der Startseite aus, ohne die Einstellungen):
  // settings-panel.js schreibt dann „Letzte Sicherung“ neu. Daran erkennt die Startseite den neuen Stand.
  new MutationObserver(() => { if (root.classList.contains('view-start') && !$('#settings').open) render(); })
    .observe($('#backup-status'), { childList: true, characterData: true, subtree: true });

  // Die Cloud-Brücke zeigt ihr Abzeichen erst nach dem Laden: ein paar Sekunden darauf achten
  if (mitServer()) {
    const beobachter = new MutationObserver(renderHinweis);
    beobachter.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    setTimeout(() => beobachter.disconnect(), 8000);
  }

  // Beim Laden: Angemeldete bleiben im Editor (die Übersicht kennen sie schon, kein Hin und Her),
  // Gäste sehen die Startseite wie bisher
  if (!root.classList.contains('view-start')) merke('editor');
  else if (mitUebersicht()) zeigeEditor();
  else zeigeStart();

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
