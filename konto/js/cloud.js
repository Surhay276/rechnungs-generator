// Seite „Cloud-Backup“ (konto/cloud.html): Nutzung diesen Monat mit Balken, gesicherte Rechnungen
// (neueste zuerst, Tipp öffnet den Editor) und drei kurze Punkte, wie die Sicherung funktioniert.
// Nur lesend, auch für Steuerberater. Datenquellen: GET /api/dashboard (backup), GET /api/rechnungen.
// Ausgabe ins DOM nur über createElement und textContent (strenge CSP).
import { api, ApiFehler } from './api.js';
import { zurAnmeldung as geheZurAnmeldung } from './anmelde-weg.js';
import { centZuText } from './sync-logik.js';
import { ikon } from './ikonen.js';
import { leerZustand, zeigeFehler, versteckeFehler, freundlicherFehler, nurLesenHinweisAutomatisch } from './zustaende.js';
import { PFADE, SEITE, nutzungKarte, gesicherteRechnungen, anzahlText } from './cloud-logik.js';

const $ = (id) => document.getElementById(id);

function el(tag, eigenschaften = {}, kinder = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(eigenschaften)) {
    if (v == null) continue;
    if (k === 'text') e.textContent = v;
    else if (k === 'klasse') e.className = v;
    else e.setAttribute(k, v);
  }
  for (const kind of kinder) if (kind != null) e.append(kind);
  return e;
}

// Rücksprung nach der Anmeldung auf genau diese Adresse (mit Query und Anker)
const zurAnmeldung = () => geheZurAnmeldung();

const istAbgemeldet = (err) => err instanceof ApiFehler && err.status === 401;
const nurLesen = () => document.documentElement.dataset.rolle === 'accountant';

// ---------- Nutzung ----------
let letztesDashboard = null;

function zeigeNutzung(d) {
  letztesDashboard = d;
  const n = nutzungKarte(d, { nurLesen: nurLesen() });
  $('nutzung-titel').textContent = n.titel;
  $('nutzung-gesamt').textContent = n.gesamt;
  $('nutzung-tarif').textContent = n.tarif;
  $('nutzung-tarif').hidden = false;
  const balken = $('nutzung-balken');
  balken.setAttribute('aria-valuemax', String(n.grenze));
  balken.setAttribute('aria-valuenow', String(n.genutzt));
  balken.setAttribute('aria-valuetext', n.titel);
  balken.classList.toggle('ist-voll', n.voll);
  $('nutzung-fuellung').style.width = `${n.prozent}%`;
  $('nutzung-zeile').textContent = n.zeile;
  $('nutzung-upgrade').hidden = !n.hinweis;
  if (n.hinweis) {
    $('upgrade-text').textContent = n.hinweis.text;
    $('upgrade-link').textContent = n.hinweis.link;
    $('upgrade-link').href = n.hinweis.href;
  }
}

function nutzungFehler(err) {
  $('nutzung').hidden = true;
  zeigeFehler($('nutzung-fehler'), {
    text: freundlicherFehler(err, 'Die Nutzung konnte gerade nicht geladen werden.'),
    nochmal: ladeNutzung,
  });
}

async function ladeNutzung() {
  try {
    const d = await api('GET', PFADE.dashboard);
    versteckeFehler($('nutzung-fehler'));
    $('nutzung').hidden = false;
    zeigeNutzung(d);
  } catch (err) {
    if (istAbgemeldet(err)) { zurAnmeldung(); return; }
    nutzungFehler(err);
  }
}

// ---------- Gesicherte Rechnungen ----------
let alle = [];
let gezeigt = 0;

function zeile(r) {
  const betrag = r.betragCents == null ? '' : centZuText(r.betragCents, r.waehrung);
  const titel = [r.nummer, r.kunde, r.datum, betrag].filter(Boolean).join(', ');
  return el('li', {}, [
    el('a', { klasse: 'c-zeile', href: r.href, 'aria-label': `${titel}. Im Editor öffnen` }, [
      el('span', { klasse: 'c-zeile-nummer', text: r.nummer }),
      el('span', { klasse: 'c-zeile-kunde', text: r.kunde }),
      el('span', { klasse: 'c-zeile-datum', text: r.datum }),
      el('span', { klasse: 'c-zeile-betrag', text: betrag }),
      el('span', { klasse: 'c-zeile-pfeil', 'aria-hidden': 'true' }, [ikon('chevron-right')]),
    ]),
  ]);
}

function zeigeWeitere() {
  const neu = alle.slice(gezeigt, gezeigt + SEITE);
  $('liste').append(...neu.map(zeile));
  gezeigt += neu.length;
  $('liste-mehr-huelle').hidden = gezeigt >= alle.length;
}

function zeigeListe(antwort) {
  alle = gesicherteRechnungen(antwort);
  gezeigt = 0;
  $('liste').replaceChildren();
  $('liste-anzahl').textContent = alle.length ? anzahlText(alle.length) : '';
  if (!alle.length) {
    $('liste').hidden = true;
    $('liste-mehr-huelle').hidden = true;
    $('liste-leer').replaceChildren(leerZustand({
      titel: 'Noch keine Rechnung gesichert',
      text: 'Sobald du eine Rechnung abschließt, liegt sie hier.',
      knopf: nurLesen() ? null : { text: 'Neue Rechnung', href: '/?neu=rechnung', schreibt: true },
    }));
    $('liste-leer').hidden = false;
    return;
  }
  $('liste-leer').hidden = true;
  $('liste').hidden = false;
  zeigeWeitere();
}

async function ladeListe() {
  try {
    const antwort = await api('GET', PFADE.rechnungen);
    versteckeFehler($('liste-fehler'));
    zeigeListe(antwort);
  } catch (err) {
    if (istAbgemeldet(err)) { zurAnmeldung(); return; }
    $('liste').hidden = true;
    $('liste-mehr-huelle').hidden = true;
    zeigeFehler($('liste-fehler'), {
      text: freundlicherFehler(err, 'Deine Rechnungen konnten gerade nicht geladen werden.'),
      nochmal: ladeListe,
    });
  }
}

$('liste-mehr').addEventListener('click', () => {
  const erste = gezeigt;
  zeigeWeitere();
  // Fokus auf die erste neue Zeile, damit Tastatur und Screenreader dort weitermachen
  $('liste').children[erste]?.querySelector('a')?.focus();
});

// Rolle kann nach dem Laden kommen (firmenwahl.js): Upgrade-Hinweis und Leer-Knopf passend zeigen
document.addEventListener('konto:firma', () => {
  if (letztesDashboard) zeigeNutzung(letztesDashboard);
  if (!alle.length && !$('liste-leer').hidden) zeigeListe([]);
});

// ---------- Start ----------
async function start() {
  // Alles gleichzeitig laden: Konto, Nutzung und Liste
  const ichAnfrage = api('GET', PFADE.ich);
  const nutzung = ladeNutzung();
  const liste = ladeListe();
  let ich;
  try {
    ich = await ichAnfrage;
  } catch (err) {
    if (istAbgemeldet(err)) { zurAnmeldung(); return; }
    $('bereiche').hidden = true;
    zeigeFehler($('fehler'), { text: 'Dein Konto konnte gerade nicht geladen werden. Bitte lade die Seite gleich noch einmal.', nochmal: () => location.reload() });
    $('inhalt').removeAttribute('aria-busy');
    return;
  }
  if (!ich?.user) { zurAnmeldung(); return; }
  $('email').textContent = ich.user.email ?? '';
  nurLesenHinweisAutomatisch();
  await Promise.all([nutzung, liste]);
  $('laden').textContent = '';
  $('inhalt').removeAttribute('aria-busy');
}

start();
