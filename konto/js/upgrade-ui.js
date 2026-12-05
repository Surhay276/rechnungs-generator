// Ruhige Upgrade-Hinweise im Konto (Oberfläche). Regeln und Texte: upgrade-logik.js.
//
//   tarifKarteElement(stand, kontext)  Karte unten in der Seitenleiste: Tarif-Chip, „2 von 3 Sicherungen im Dezember“,
//                                       dünner Balken, darunter (nur Free und Plus) ein Link und ein kleines X zum Wegklicken
//   tarifZeileElement(stand, kontext)  dieselbe Aussage knapp für das Blatt „Mehr“ auf dem Handy
//   sperrenSchmuecken(wurzel)          Kästen gesperrter Funktionen (.r-plan) bekommen Schloss, Tarif-Chip und Knopf
//   hinweiseAbgleichen()               blendet den Upgrade-Link aus, solange eine Sperre oder der Hinweis zur Testphase
//                                       (abo-banner.js) sichtbar ist (ein Hinweis pro Bildschirm) oder er unter „Anpassen“
//                                       auf der Übersicht abgeschaltet ist (ansicht.js); eine sichtbare Sperre hat Vorrang
//                                       vor dem Hinweis zur Testphase. Alte Links auf die Preisseite der Website führen
//                                       auf die Abo-Seite im Konto (/konto/abo.html?plan=…, gleicher Tab).
// Ausgabe ins DOM nur über createElement und textContent (strenge CSP).
import { ikon } from './ikonen.js';
import { tarifKarte, upgradeZeigen, sperreTexte, PAUSE_SCHLUESSEL } from './upgrade-logik.js';
import { MERKER as ANSICHT_MERKER, ausMerker } from './ansicht-logik.js';
import { istPreisLink, aboLink, SEITE as ABO_SEITE } from './abo-logik.js';

function el(tag, eigenschaften = {}, kinder = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(eigenschaften)) {
    if (v == null || v === false) continue;
    if (k === 'text') e.textContent = v;
    else if (k === 'klasse') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kind of kinder) if (kind != null) e.append(kind);
  return e;
}

function liesPause() {
  try { return localStorage.getItem(PAUSE_SCHLUESSEL); } catch { return null; }
}

/** Auf der Übersicht unter „Anpassen“ ganz abgeschaltet? */
function abgeschaltet() {
  try { return ausMerker(localStorage.getItem(ANSICHT_MERKER)).includes('upgrade'); } catch { return false; }
}

function merkePause() {
  try { localStorage.setItem(PAUSE_SCHLUESSEL, String(Date.now())); } catch { /* ohne Speicher nur für diese Seite */ }
}

/** Ist gerade ein Kasten einer gesperrten Funktion zu sehen? */
function sperreSichtbar() {
  return [...document.querySelectorAll('.r-plan')].some((k) => !k.hidden && !k.closest('[hidden], dialog:not([open])'));
}

/** Upgrade-Link und X; data-upgrade markiert alles, was hinweiseAbgleichen() ein- und ausblendet. */
function upgradeZeile(karte, klasse) {
  const { upgrade } = karte;
  // Ziel im Konto (Abo-Seite): gleicher Tab, mit dem vorgewählten Tarif
  const intern = upgrade.href.startsWith('/') || istPreisLink(upgrade.href);
  const href = intern ? aboLink(upgrade.text) : upgrade.href;
  const extern = intern ? {} : { target: '_blank', rel: 'noopener' };
  const link = el('a', {
    klasse: `${klasse}-link${upgrade.ton === 'dezent' ? ` ${klasse}-link--dezent` : ''}`,
    href, ...extern,
  }, [el('span', { text: upgrade.text }), ikon(intern ? 'arrow-right' : 'arrow-up-right', `k-ikon ${klasse}-pfeil`)]);
  const zu = el('button', {
    type: 'button', klasse: `${klasse}-zu`, 'aria-label': 'Hinweis für 14 Tage ausblenden', title: 'Für 14 Tage ausblenden',
  }, [ikon('x')]);
  zu.addEventListener('click', () => {
    merkePause();
    hinweiseAbgleichen();
  });
  return el('div', { klasse: `${klasse}-upgrade`, 'data-upgrade': true, hidden: true }, [link, zu]);
}

/**
 * Tarif-Karte für die Seitenleiste.
 * @param {{ plan?: string, erstellt?: number, grenze?: number, monat?: string }} stand
 * @param {{ rolle?: string|null }} [kontext]
 */
export function tarifKarteElement(stand, kontext = {}) {
  const karte = tarifKarte(stand, kontext);
  const fuellung = el('span', { klasse: 'k-nav-mini-fuellung' });
  fuellung.style.width = `${karte.prozent}%`;
  // Der obere Teil führt zur Cloud-Backup-Seite, der Upgrade-Link steht getrennt darunter (keine Links ineinander)
  const kopf = el('a', { klasse: 'k-nav-mini', href: '/konto/cloud.html' }, [
    el('span', { klasse: 'k-nav-mini-kopf' }, [
      el('span', { klasse: 'k-nav-mini-titel', text: 'Cloud-Backup' }),
      el('span', { klasse: 'k-tarif-chip', 'data-tarif': karte.tarif, text: karte.tarifName }),
    ]),
    el('span', { klasse: 'k-nav-mini-zahl', text: karte.zeile }),
    el('span', { klasse: 'k-nav-mini-balken' }, [fuellung]),
  ]);
  return el('div', { klasse: 'k-tarif-karte', 'data-tarif-karte': true }, [kopf, karte.upgrade ? upgradeZeile(karte, 'k-tarif') : null]);
}

/** Knappe Tarif-Zeile für das Blatt „Mehr“ (Handy): Chip, Nutzung und derselbe Upgrade-Link. */
export function tarifZeileElement(stand, kontext = {}) {
  const karte = tarifKarte(stand, kontext);
  return el('div', { klasse: 'k-tarif-zeile', 'data-tarif-karte': true }, [
    el('p', { klasse: 'k-tarif-zeile-text' }, [
      el('span', { klasse: 'k-tarif-chip', 'data-tarif': karte.tarif, text: karte.tarifName }),
      el('span', { text: karte.zeile }),
    ]),
    karte.upgrade ? upgradeZeile(karte, 'k-tarif') : null,
  ]);
}

// Letzter Stand für hinweiseAbgleichen (die Karten werden neu gebaut, wenn Zahlen oder Rolle kommen)
let letzteKarte = null;

/** Merkt sich Stand und Rolle der zuletzt gebauten Karten und gleicht die Sichtbarkeit ab. */
export function karteGezeigt(stand, kontext = {}) {
  letzteKarte = tarifKarte(stand, kontext);
  hinweiseAbgleichen();
}

/** Links auf die alte Preisseite (saldwell.de/preise) zeigen auf die Abo-Seite im Konto, im gleichen Tab. */
export function preisLinksUmbiegen(wurzel = document) {
  for (const a of wurzel.querySelectorAll('a[href*="saldwell.de/preise"]')) {
    if (!istPreisLink(a.getAttribute('href'))) continue;
    a.setAttribute('href', aboLink(a.textContent, a.closest('.r-plan')?.textContent));
    a.removeAttribute('target');
    a.removeAttribute('rel');
  }
}

/** Upgrade-Links zeigen oder verstecken: ruhige Seite, Wegklicken, sichtbare Sperre, Hinweis zur Testphase. */
export function hinweiseAbgleichen() {
  preisLinksUmbiegen();
  const sperre = sperreSichtbar();
  // Hinweis zur Testphase (abo-banner.js): nur, solange keine Sperre zu sehen ist
  const banner = document.querySelector('[data-test-banner]');
  const bannerZeigen = Boolean(banner) && !sperre;
  if (banner && banner.hidden === bannerZeigen) banner.hidden = !bannerZeigen;
  const zeigen = upgradeZeigen({
    karte: letzteKarte, pfad: location.pathname, pause: liesPause(), sperreSichtbar: sperre || bannerZeigen,
    // Auf der Abo-Seite selbst wäre der Link doppelt
    abgeschaltet: abgeschaltet() || location.pathname === ABO_SEITE,
  });
  // Nur bei Änderung setzen: sonst meldet der MutationObserver jedes Mal neu
  for (const z of document.querySelectorAll('[data-upgrade]')) if (z.hidden === zeigen) z.hidden = !zeigen;
}

/**
 * Kästen gesperrter Funktionen (<div class="r-plan"> mit <p> und <a>) einheitlich und ruhig: Schloss,
 * kleiner Tarif-Chip, Satz und ein Knopf statt eines Fehlers. Die Seiten setzen Text und Link weiter selbst
 * (ids bleiben), daher nur Klassen und ein Kopf davor. Mehrfacher Aufruf ist harmlos.
 */
export function sperrenSchmuecken(wurzel = document) {
  for (const kasten of wurzel.querySelectorAll('.r-plan:not(.k-sperre)')) {
    const satz = kasten.querySelector('p');
    const link = kasten.querySelector('a');
    const t = sperreTexte(link?.textContent, satz?.textContent);
    kasten.classList.add('k-sperre');
    kasten.prepend(el('span', { klasse: 'k-sperre-zeichen', 'aria-hidden': 'true' }, [ikon('lock')]));
    if (satz) {
      satz.classList.add('k-sperre-text');
      satz.before(el('span', { klasse: 'k-tarif-chip', 'data-tarif': t.ziel, text: t.chip }));
    }
    if (link) {
      link.classList.remove('k-link');
      link.classList.add('k-knopf', 'k-knopf--zweit', 'k-knopf--klein', 'k-sperre-knopf');
      if (!link.textContent.trim()) link.textContent = t.knopf;
    }
  }
}

let beobachtet = false;

/** Sperren schmücken und beobachten, wann sie auf- und zugehen (dann schweigt bzw. spricht die Karte). */
export function starteUpgradeHinweise() {
  sperrenSchmuecken();
  hinweiseAbgleichen();
  if (beobachtet || typeof MutationObserver === 'undefined') return;
  beobachtet = true;
  let geplant = false;
  new MutationObserver(() => {
    if (geplant) return;
    geplant = true;
    requestAnimationFrame(() => { geplant = false; hinweiseAbgleichen(); });
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'open', 'href'] });
  // Wegklicken in einem anderen Tab gilt auch hier
  addEventListener('storage', (e) => { if (e.key === PAUSE_SCHLUESSEL || e.key === ANSICHT_MERKER) hinweiseAbgleichen(); });
}
