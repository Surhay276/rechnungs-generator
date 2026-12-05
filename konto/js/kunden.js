// Kunden im Konto (konto/kunden.html): Liste mit Suche, anlegen, bearbeiten, löschen und
// „Rechnung schreiben“ (Editor mit ?kunde=<id>, ausgewertet von cloud-bruecke.js).
// Symbole aus ikonen.js (Lucide); das Modul ersetzt beim Laden auch die Platzhalter im HTML.
// Gleiche Felder wie der Kundenbereich im Editor (emptyCustomer in web/js/store.js).
// Logik ohne DOM: kunden-logik.js. Ausgabe ins DOM nur über textContent (strenge CSP).
import { api, ApiFehler } from './api.js';
import { ich } from './navigation.js';
import {
  ROUTEN, mapKunden, filtereKunden, initialen, unterzeile, anzahlText, pruefeKunde, kundeZuBody, neueId,
  grenzeHinweis, fehlerText,
} from './kunden-logik.js';
import { countryOptions, countryName } from '../../shared/tax.js';
import {
  $, el, istAbgemeldet, zurAnmeldung, frage, meldung, oeffneDialog, mitLadekreis, menue,
} from './angebote-ui.js';
import { ikon } from './ikonen.js';
import { zeigeFehler, versteckeFehler, freundlicherFehler } from './zustaende.js';
import { ladeMitCache, hatCache, kontoGewechselt } from './zwischenspeicher.js';

const SEITE = ROUTEN.seite;
const FELDER = ['name', 'street', 'zip', 'city', 'country', 'email', 'phone', 'vatId', 'reference', 'isPublic'];
const MIT_HINWEIS = ['name', 'street', 'zip', 'city', 'email', 'phone', 'vatId', 'reference'];

let kunden = [];
let ersteAnzeige = true;
let nurLesen = false;

// ---------- Liste ----------
// Ruhige Zeile wie die Kontakte in Qonto: Initialen, Name, darunter Ort und E-Mail. Ein Tipp auf die Zeile
// öffnet den Kunden (der Knopf am Namen deckt per ::after die ganze Zeile ab). Alles Weitere steckt im
// Überlaufmenü rechts: Rechnung schreiben, Bearbeiten, Löschen. Steuerberater sehen die Zeile nur lesend, ohne Menü.
function aktionen(k, name) {
  const eintraege = [
    { text: 'Rechnung schreiben', symbol: 'file-plus', href: ROUTEN.rechnungSchreiben(k.id), schreibt: true },
    { text: 'Bearbeiten', symbol: 'pencil', aktion: () => oeffneFormular(k), schreibt: true },
    { text: 'Löschen', symbol: 'trash', aktion: () => loeschen(k), gefahr: true, schreibt: true },
  ];
  const huelle = menue(`Aktionen für ${name}`, eintraege);
  // Symbole aus dem gemeinsamen Lucide-Satz statt der eigenen Formen aus angebote-ui.js
  huelle.querySelector('.an-menue-knopf svg')?.replaceWith(ikon('more-horizontal'));
  huelle.querySelectorAll('.an-menue-punkt').forEach((p, i) => p.prepend(ikon(eintraege[i].symbol)));
  return huelle;
}

function zeile(k, i) {
  const d = k.data;
  const name = d.name || 'Ohne Namen';
  const unter = unterzeile(d, countryName);
  let nameEl;
  if (nurLesen) {
    nameEl = el('span', { klasse: 'ku-name', text: name, title: name });
  } else {
    nameEl = el('button', {
      type: 'button', klasse: 'ku-name ku-oeffnen', 'aria-label': `Kunde ${name} bearbeiten`, title: name,
    }, [el('span', { text: name })]);
    nameEl.addEventListener('click', () => oeffneFormular(k));
  }

  const li = el('li', { klasse: `ku-zeile${nurLesen ? '' : ' ist-klickbar'}${ersteAnzeige ? ' ist-ein' : ''}`, 'data-id': k.id }, [
    el('span', { klasse: 'ku-zeichen', 'aria-hidden': 'true', text: initialen(d.name) }),
    el('div', { klasse: 'ku-info' }, [
      el('div', { klasse: 'ku-titelzeile' }, [
        nameEl,
        d.isPublic ? el('span', { klasse: 'k-chip k-chip--ohne-punkt ku-chip', text: 'Behörde' }) : null,
      ]),
      // Leere Angaben lassen wir weg statt „Keine E-Mail“ zu zeigen: ruhiger
      el('span', { klasse: 'ku-unter', text: unter, title: unter || null }),
    ]),
    nurLesen ? null : el('div', { klasse: 'ku-aktionen', 'data-schreibt': '' }, [aktionen(k, name)]),
  ]);
  // Sanftes Einblenden nacheinander (40 ms Abstand, höchstens 12 Zeilen)
  if (ersteAnzeige) li.style.setProperty('--ku-i', String(Math.min(i, 12)));
  return li;
}

function zeige() {
  const leer = kunden.length === 0;
  const suche = $('suche').value;
  const treffer = filtereKunden(kunden, suche);
  $('leer').hidden = !leer;
  // Ohne Kunden steht „Neuer Kunde“ im leeren Zustand, nicht doppelt oben
  $('neu').hidden = leer;
  $('werkzeuge').hidden = leer;
  $('liste').hidden = leer || treffer.length === 0;
  $('liste').replaceChildren(...treffer.map(zeile));
  ersteAnzeige = false;
  $('keine-treffer').hidden = leer || treffer.length > 0;
  $('keine-treffer').textContent = treffer.length ? '' : `Kein Kunde passt zu „${suche.trim()}“.`;
  $('anzahl').textContent = leer ? '' : anzahlText(kunden.length, treffer.length);
  if (nurLesen && leer) $('leer-text').textContent = 'Hier sind noch keine Kunden gespeichert.';
}

// Frischer Stand nach der Anzeige aus dem Zwischenspeicher: Liste ersetzen, ohne zu springen.
// Ist gerade ein Zeilenmenü offen, warten, bis es zu ist (sonst verschwände es unter dem Finger).
function uebernimmFrisch(roh) {
  if ($('liste').querySelector('.an-menue-liste:not([hidden])')) { setTimeout(() => uebernimmFrisch(roh), 400); return; }
  kunden = mapKunden(roh);
  const aktiv = document.activeElement;
  const zeileAlt = $('liste').contains(aktiv) ? aktiv.closest('.ku-zeile[data-id]') : null;
  const art = ['ku-oeffnen', 'an-menue-knopf'].find((k) => aktiv?.classList?.contains(k));
  const scroll = window.scrollY;
  zeige();
  if (window.scrollY !== scroll) window.scrollTo(window.scrollX, scroll);
  if (zeileAlt && art) {
    const neu = [...$('liste').querySelectorAll('.ku-zeile[data-id]')].find((z) => z.dataset.id === zeileAlt.dataset.id);
    neu?.querySelector(`.${art}`)?.focus({ preventScroll: true });
  }
}

async function lade() {
  try {
    // Stand aus dem Zwischenspeicher: sofort und ohne Einblenden; der frische kommt über uebernimmFrisch
    if (hatCache(ROUTEN.kunden)) ersteAnzeige = false;
    kunden = mapKunden(await ladeMitCache(ROUTEN.kunden, {
      beiFrisch: uebernimmFrisch,
      beiFehler: (err) => { istAbgemeldet(err, SEITE); },
    }));
    zeige();
    return true;
  } catch (err) {
    if (istAbgemeldet(err, SEITE)) return false;
    zeigeFehler($('fehler'), {
      text: freundlicherFehler(err, 'Deine Kunden konnten gerade nicht geladen werden.'),
      nochmal: async () => {
        if (!(await lade())) return;
        versteckeFehler($('fehler'));
        $('bereich').hidden = false;
      },
    });
    return false;
  }
}

let sucheTimer;
$('suche').addEventListener('input', () => { clearTimeout(sucheTimer); sucheTimer = setTimeout(zeige, 80); });
$('suche').addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('suche').value) { e.preventDefault(); $('suche').value = ''; zeige(); } });

const hebeHervor = (id) => {
  const z = document.querySelector(`.ku-zeile[data-id="${CSS.escape(id)}"]`);
  if (!z) return;
  z.classList.add('ist-neu');
  z.scrollIntoView({ block: 'nearest' });
};

// ---------- Grenze (402) ----------
function zeigeGrenze(err) {
  const h = grenzeHinweis(err);
  if (!h) return false;
  $('grenze-text').textContent = h.text;
  $('grenze-link').href = h.url;
  $('grenze-link').textContent = h.link;
  $('grenze').hidden = false;
  return true;
}

// ---------- Löschen ----------
// Nach dem Löschen ist der auslösende Knopf weg (Menü der Zeile oder „Löschen“ im Bearbeiten-Dialog):
// Fokus auf die Zeile, die jetzt an derselben Stelle steht, sonst auf die Suche oder „Neuer Kunde“.
function fokusNachLoeschen(index) {
  const namen = [...$('liste').querySelectorAll('.ku-oeffnen')];
  const ziel = namen[Math.min(index, namen.length - 1)]
    ?? (!$('werkzeuge').hidden ? $('suche') : null)
    ?? (!$('leer').hidden ? $('leer-neu') : $('neu'));
  ziel?.focus();
}

async function loeschen(k) {
  const ok = await frage({
    titel: 'Kunden löschen?',
    text: `„${k.data.name || 'Ohne Namen'}“ verschwindet aus der Liste. Geschriebene Rechnungen behalten ihre Adresse.`,
    ja: 'Löschen',
    gefahr: true,
  });
  if (!ok) return;
  const index = filtereKunden(kunden, $('suche').value).findIndex((x) => x.id === k.id);
  try {
    await api('DELETE', ROUTEN.kunde(k.id));
  } catch (err) {
    if (istAbgemeldet(err, SEITE)) return;
    if (err instanceof ApiFehler && err.status === 404) {
      if ($('bearbeiten').open) $('bearbeiten').close();
      await lade();
      meldung('Der Kunde war schon gelöscht.', null, 5000, 'hinweis');
      fokusNachLoeschen(Math.max(index, 0));
      return;
    }
    // Fehler: Bearbeiten bleibt offen, damit nichts verloren geht
    if ($('bearbeiten').open) $('kunde-meldung').textContent = fehlerText(err);
    else meldung(fehlerText(err), null, 7000, 'fehler');
    return;
  }
  // Erst nach dem Erfolg schließen: Rückfrage ist schon zu, jetzt auch der Kunde darunter
  if ($('bearbeiten').open) $('bearbeiten').close();
  aktuell = null;
  kunden = kunden.filter((x) => x.id !== k.id);
  zeige();
  meldung('Kunde gelöscht.');
  fokusNachLoeschen(Math.max(index, 0));
}

// ---------- Anlegen und Bearbeiten ----------
let aktuell = null; // null = neuer Kunde

const feld = (f) => $(`kunde-${f}`);

// Länderliste wie im Editor: Deutschland, EU, weitere
feld('country').replaceChildren(...countryOptions().map((g) => {
  const optionen = g.options.map((c) => el('option', { value: c.code, text: c.name }));
  return g.label ? el('optgroup', { label: g.label }, optionen) : optionen[0];
}));

function werte() {
  const w = {};
  for (const f of FELDER) w[f] = f === 'isPublic' ? feld(f).checked : feld(f).value;
  return w;
}

function setzeHinweise(fehler) {
  for (const f of MIT_HINWEIS) {
    const m = fehler[f];
    if (m) feld(f).setAttribute('aria-invalid', 'true'); else feld(f).removeAttribute('aria-invalid');
    $(`kunde-${f}-hinweis`).textContent = m ?? '';
    $(`kunde-${f}-hinweis`).classList.toggle('ist-fehler', Boolean(m));
  }
}

function oeffneFormular(k = null) {
  if (nurLesen) return;
  aktuell = k;
  const d = k?.data ?? {};
  for (const f of FELDER) {
    if (f === 'isPublic') feld(f).checked = Boolean(d.isPublic);
    else if (f === 'country') feld(f).value = d.country || 'DE';
    else feld(f).value = d[f] ?? '';
  }
  // Unbekanntes Land (z. B. aus einem Import): als Eintrag ergänzen, damit nichts verloren geht
  if (d.country && feld('country').value !== d.country) {
    feld('country').append(el('option', { value: d.country, text: countryName(d.country) }));
    feld('country').value = d.country;
  }
  $('kunde-mehr').open = Boolean(d.phone || d.vatId || d.reference || d.isPublic);
  $('bearbeiten-titel').textContent = k ? 'Kunde bearbeiten' : 'Neuer Kunde';
  $('kunde-speichern').textContent = k ? 'Speichern' : 'Anlegen';
  $('kunde-meldung').textContent = '';
  // Löschen nur bei bestehenden Kunden, leise unten im Dialog
  $('kunde-loeschen-zeile').hidden = !k;
  setzeHinweise({});
  oeffneDialog($('bearbeiten'));
  feld('name').focus();
}

// Fehler am Feld verschwinden, sobald man es korrigiert
for (const f of MIT_HINWEIS) {
  feld(f).addEventListener('input', () => {
    if (feld(f).getAttribute('aria-invalid') !== 'true') return;
    feld(f).removeAttribute('aria-invalid');
    $(`kunde-${f}-hinweis`).textContent = '';
    $(`kunde-${f}-hinweis`).classList.remove('ist-fehler');
  });
}

$('neu').addEventListener('click', () => oeffneFormular());
$('leer-neu').addEventListener('click', () => oeffneFormular());
$('kunde-abbrechen').addEventListener('click', () => $('bearbeiten').close());
$('kunde-loeschen').addEventListener('click', () => { if (aktuell) loeschen(aktuell); });

$('kunde-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const w = werte();
  const fehler = pruefeKunde(w);
  setzeHinweise(fehler);
  const erstes = MIT_HINWEIS.find((f) => fehler[f]);
  if (erstes) {
    if (['phone', 'vatId', 'reference'].includes(erstes)) $('kunde-mehr').open = true;
    feld(erstes).focus();
    return;
  }
  const alt = aktuell;
  const id = alt?.id ?? neueId();
  await mitLadekreis($('kunde-speichern'), async () => {
    try {
      await api('PUT', ROUTEN.kunde(id), kundeZuBody(w, { id, alt }));
      $('bearbeiten').close();
      await lade();
      hebeHervor(id);
      meldung(alt ? 'Gespeichert.' : 'Kunde angelegt.', { href: ROUTEN.rechnungSchreiben(id), text: 'Rechnung schreiben' }, 6000);
    } catch (err) {
      if (istAbgemeldet(err, SEITE)) return;
      if (err instanceof ApiFehler && err.status === 402) {
        // Nichts geht verloren: Dialog zu, ruhiger Hinweis oben
        $('bearbeiten').close();
        zeigeGrenze(err);
        $('grenze').scrollIntoView({ block: 'nearest' });
        return;
      }
      $('kunde-meldung').textContent = fehlerText(err);
    }
  });
});

// ---------- Start ----------
// Andere Firma oder anderes Konto als im Zwischenspeicher (z. B. Wechsel in einem anderen Tab): neu laden
kontoGewechselt(() => location.reload());

async function start() {
  let konto;
  try {
    konto = await ich();
  } catch (err) {
    if (err instanceof ApiFehler && err.status === 401) { zurAnmeldung(SEITE); return; }
    $('laden').hidden = true;
    $('inhalt').removeAttribute('aria-busy');
    zeigeFehler($('fehler'), { text: freundlicherFehler(err, 'Dein Konto konnte gerade nicht geladen werden.'), nochmal: () => location.reload() });
    return;
  }
  if (!konto?.user) { zurAnmeldung(SEITE); return; }
  $('email').textContent = konto.user.email ?? '';
  nurLesen = konto.company?.role === 'accountant';
  // „Nur lesen“ zeigt schon der Firmen-Knopf oben: hier kein zweiter Hinweis
  const ok = await lade();
  $('laden').hidden = true;
  if (ok) $('bereich').hidden = false;
  $('inhalt').removeAttribute('aria-busy');
}

start();
