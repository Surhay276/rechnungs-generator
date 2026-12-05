// „Anpassen“ auf der Konto-Übersicht: ein Schalter je Bereich (Kennzahlen, Als Nächstes, Einrichtung,
// Cloud-Backup, Letzte Rechnungen, Tarif-Hinweis). Was mit dem X weggeklickt wurde, kommt hier zurück.
// Jeder Schalter wirkt sofort und wird im Konto gespeichert (PUT /api/konto/ansicht), eine Kopie im
// localStorage hält ansicht-platz.js für den nächsten Seitenaufbau (keine Layout-Sprünge). Logik: ansicht-logik.js.
// Ausgabe ins DOM nur über createElement und textContent (strenge CSP).
import { api } from './api.js';
import { ikon } from './ikonen.js';
import { einblenden } from './bewegung.js';
import { zeigeEinrichtung } from './einrichtung-karte.js';
import { hinweiseAbgleichen } from './upgrade-ui.js';
import { PAUSE_SCHLUESSEL, pausiert } from './upgrade-logik.js';
import { MERKER, PER_CSS, ausMerker, merkerWert, schalte, angeboteneBereiche, normalisiere } from './ansicht-logik.js';

const $ = (id) => document.getElementById(id);
const PFAD = '/api/konto/ansicht';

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

const lies = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const schreib = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* ohne Speicher nur für diese Seite */ } };

let konto = null;
let stand = { aus: ausMerker(lies(MERKER)), einrichtung: false };

/** Bereiche sofort zeigen oder weglassen (über <html data-d-aus>, dashboard.css) und den Merker setzen. */
function wende(aus) {
  const wert = merkerWert(aus);
  schreib(MERKER, wert);
  const perCss = normalisiere(aus).filter((k) => PER_CSS.includes(k)).join(' ');
  if (perCss) document.documentElement.setAttribute('data-d-aus', perCss);
  else document.documentElement.removeAttribute('data-d-aus');
  hinweiseAbgleichen();
}

/** Schalter „Tarif-Hinweis“ ist an, wenn er weder abgeschaltet noch für 14 Tage weggeklickt ist. */
function istAn(key) {
  if (stand.aus.includes(key)) return false;
  if (key === 'upgrade') return !pausiert(lies(PAUSE_SCHLUESSEL));
  return true;
}

function zeile(b) {
  const id = `d-ansicht-${b.key}`;
  const schalter = el('input', {
    type: 'checkbox', klasse: 'r-schalter', role: 'switch', id, 'data-bereich': b.key,
  });
  schalter.checked = istAn(b.key);
  schalter.addEventListener('change', () => umschalten(b.key, schalter));
  return el('li', { klasse: 'd-ansicht-zeile' }, [
    el('span', { klasse: 'd-ikon d-ikon--neutral', 'aria-hidden': 'true' }, [ikon(b.ikon)]),
    el('label', { klasse: 'd-ansicht-titel', for: id, text: b.titel }),
    schalter,
  ]);
}

function zeichne() {
  const bereiche = angeboteneBereiche({
    einrichtung: stand.einrichtung, plan: konto?.company?.plan ?? null, rolle: konto?.company?.role ?? null,
  });
  const liste = $('d-ansicht-liste');
  // Fokus bleibt auf demselben Schalter, wenn die Liste neu gezeichnet wird
  const fokus = document.activeElement?.dataset?.bereich;
  liste.replaceChildren(...bereiche.map(zeile));
  if (fokus) liste.querySelector(`[data-bereich="${fokus}"]`)?.focus({ preventScroll: true });
}

async function umschalten(key, schalter) {
  const meldung = $('d-ansicht-meldung');
  meldung.textContent = '';
  const vorher = stand.aus;
  const an = schalter.checked;
  stand = { ...stand, aus: schalte(vorher, key, an) };
  // Wieder einschalten holt auch einen weggeklickten Tarif-Hinweis zurück
  if (key === 'upgrade' && an) schreib(PAUSE_SCHLUESSEL, null);
  if (key === 'einrichtung' && !an) $('einrichtung').hidden = true;
  wende(stand.aus);
  schalter.disabled = true;
  try {
    stand = await api('PUT', PFAD, { aus: stand.aus });
    wende(stand.aus);
    if (key === 'einrichtung') await zeigeEinrichtung($('einrichtung'), konto);
  } catch {
    stand = { ...stand, aus: vorher };
    wende(vorher);
    if (key === 'einrichtung' && an) $('einrichtung').hidden = true;
    schalter.checked = !an;
    meldung.textContent = 'Das hat nicht geklappt. Versuch es gleich noch einmal.';
  } finally {
    schalter.disabled = false;
  }
}

function oeffne() {
  const panel = $('d-ansicht');
  zeichne();
  panel.hidden = false;
  einblenden(panel);
  $('d-anpassen').setAttribute('aria-expanded', 'true');
  panel.querySelector('input')?.focus({ preventScroll: true });
  panel.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  // Frischer Stand (z. B. Einrichtung inzwischen fertig oder per X ausgeblendet)
  api('GET', PFAD).then((neu) => { stand = neu; wende(stand.aus); if (!panel.hidden) zeichne(); }).catch(() => { /* Merker reicht */ });
}

function schliesse() {
  $('d-ansicht').hidden = true;
  $('d-ansicht-meldung').textContent = '';
  const knopf = $('d-anpassen');
  knopf.setAttribute('aria-expanded', 'false');
  knopf.focus({ preventScroll: true });
}

/**
 * Startet „Anpassen“ auf der Übersicht. Ohne bestätigte E-Mail gibt es nichts anzupassen (Knopf weg).
 * Gleicht den Merker im Hintergrund mit dem Konto ab (anderes Gerät, anderer Browser).
 * @param {object} kontoDaten Antwort von GET /api/konto/ich
 */
export function starteAnsicht(kontoDaten) {
  konto = kontoDaten;
  const knopf = $('d-anpassen');
  if (!konto?.user?.emailVerified) { knopf.hidden = true; wende([]); return; }
  knopf.addEventListener('click', () => ($('d-ansicht').hidden ? oeffne() : schliesse()));
  $('d-ansicht-fertig').addEventListener('click', schliesse);
  $('d-ansicht').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); schliesse(); } });
  api('GET', PFAD).then((neu) => {
    stand = neu;
    if (merkerWert(neu.aus) !== merkerWert(ausMerker(lies(MERKER)))) wende(neu.aus);
    if (!$('d-ansicht').hidden) zeichne();
  }).catch(() => { /* Merker reicht */ });
}
