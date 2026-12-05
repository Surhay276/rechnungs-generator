// Konto-Archiv (konto/archiv.html): Seitenkopf mit Export, Prüfstatus (nur bei Abweichungen sichtbar),
// abgeschlossene Rechnungen als einzeilige Liste mit ⋮-Menü für die Downloads, Lücken im Nummernkreis und Änderungsprotokoll.
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api, ApiFehler } from './api.js';
import { zurAnmeldung as geheZurAnmeldung } from './anmelde-weg.js';
import { centZuText } from './sync-logik.js';
import { einblendenFolge, bestaetige } from './bewegung.js';
import { ikon } from './ikonen.js';
import { zeigeFehler as zeigeFehlerBox, versteckeFehler, freundlicherFehler, nurLesenHinweisAutomatisch } from './zustaende.js';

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

const zahl = (n) => new Intl.NumberFormat('de-DE').format(n);
const datumFormat = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const zeitFormat = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

/** 'YYYY-MM-DD' als TT.MM.JJJJ (ohne Zeitzonen-Verschiebung). */
function datum(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(text ?? ''));
  if (!m) return '';
  return datumFormat.format(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

/** Zeitpunkt (ISO-Text oder Date) in Europe/Berlin, z. B. 04.12.2026, 14:03. */
function zeit(wert) {
  const d = wert instanceof Date ? wert : new Date(String(wert ?? ''));
  return Number.isNaN(d.getTime()) ? '' : zeitFormat.format(d);
}


/** Antwort als Liste: entweder direkt ein Array oder unter einem der Schlüssel. */
function alsListe(daten, ...schluessel) {
  if (Array.isArray(daten)) return daten;
  for (const s of schluessel) if (Array.isArray(daten?.[s])) return daten[s];
  return [];
}

// Rücksprung nach der Anmeldung auf genau diese Adresse (mit Query und Anker)
const zurAnmeldung = () => geheZurAnmeldung();

function zeigeFehler(text) {
  zeigeFehlerBox($('fehler'), { text, nochmal: () => location.reload() });
}

/** Fehler aus einem Bereich: bei 401 zur Anmeldung, sonst true zurück (Bereich zeigt eigene Zeile). */
function istAbgemeldet(err) {
  if (err instanceof ApiFehler && err.status === 401) { zurAnmeldung(); return true; }
  return false;
}

// ---------- Prüfstatus ----------
const ART_NAMEN = { rechnung: 'Rechnung', dokument: 'Datei', kette: 'Protokoll', json: 'Daten', pdf: 'PDF', xml: 'XML' };

function zeigePruefung(p) {
  const zeile = $('pruef-zeile');
  const fehler = Array.isArray(p?.fehler) ? p.fehler : [];
  const ketteFehler = Array.isArray(p?.kette?.fehler) ? p.kette.fehler : [];
  const alle = [
    ...fehler,
    // Kettenfehler nur ergänzen, wenn sie nicht schon in der Gesamtliste stehen
    ...(fehler.some((f) => f.art === 'kette') ? [] : ketteFehler.map((f) => ({ art: 'kette', seq: f.seq, grund: f.grund }))),
  ];
  const ok = p?.ok !== false && alle.length === 0;
  // Läuft still: sichtbar nur, wenn etwas nicht stimmt
  $('pruefung').hidden = ok;
  const geprueft = zeit(p?.geprueftAm ?? p?.zeit ?? new Date());
  zeile.dataset.zustand = ok ? 'ok' : 'fehler';
  zeile.querySelector('.a-pruef-zeichen').replaceChildren(ikon(ok ? 'check' : 'alert'));
  $('pruef-text').textContent = ok
    ? `Alles unverändert. Zuletzt geprüft: ${geprueft}`
    : `${zahl(alle.length)} ${alle.length === 1 ? 'Abweichung' : 'Abweichungen'} gefunden. Geprüft: ${geprueft}`;
  const liste = $('pruef-fehler');
  liste.hidden = ok;
  liste.replaceChildren(...alle.slice(0, 50).map((f) => {
    const wer = f.nummer ? `${ART_NAMEN[f.art] ?? 'Eintrag'} ${f.nummer}` : f.seq != null ? `Protokoll Nr. ${f.seq}` : (ART_NAMEN[f.art] ?? 'Eintrag');
    return el('li', {}, [el('strong', { text: wer }), document.createTextNode(`: ${f.grund ?? 'weicht ab'}`)]);
  }));
}

async function ladePruefung() {
  try {
    zeigePruefung(await api('GET', '/api/archiv/pruefung'));
  } catch (err) {
    if (istAbgemeldet(err)) return;
    $('pruef-zeile').dataset.zustand = 'unbekannt';
    $('pruef-text').textContent = 'Die Prüfung ist gerade nicht möglich. Versuch es in einem Moment nochmal.';
  }
}

// ---------- Überlaufmenüs (Zeilen und Export im Kopf) ----------
let offenesMenue = null;

function schliesseMenue({ fokus = false } = {}) {
  if (!offenesMenue) return;
  const { knopf, menue } = offenesMenue;
  menue.hidden = true;
  knopf.setAttribute('aria-expanded', 'false');
  offenesMenue = null;
  if (fokus) knopf.focus();
}

/** Sichtbare Menüpunkte eines Menüs. */
const menuePunkte = (menue) => [...menue.querySelectorAll('[role="menuitem"]')].filter((p) => p.offsetParent !== null);

function oeffneMenue(knopf, menue) {
  if (offenesMenue?.menue === menue) { schliesseMenue(); return; }
  schliesseMenue();
  menue.hidden = false;
  knopf.setAttribute('aria-expanded', 'true');
  offenesMenue = { knopf, menue };
  // Nach oben aufklappen, wenn unten kein Platz ist
  const r = knopf.getBoundingClientRect();
  menue.classList.toggle('nach-oben', window.innerHeight - r.bottom < menue.offsetHeight + 16 && r.top > menue.offsetHeight + 16);
  menuePunkte(menue)[0]?.focus();
}

document.addEventListener('click', (e) => {
  if (offenesMenue && !offenesMenue.menue.contains(e.target) && !offenesMenue.knopf.contains(e.target)) schliesseMenue();
});

function menueTasten(e) {
  const punkte = menuePunkte(e.currentTarget);
  const i = punkte.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); punkte[(i + 1) % punkte.length]?.focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); punkte[(i - 1 + punkte.length) % punkte.length]?.focus(); }
  else if (e.key === 'Home') { e.preventDefault(); punkte[0]?.focus(); }
  else if (e.key === 'End') { e.preventDefault(); punkte[punkte.length - 1]?.focus(); }
  else if (e.key === 'Escape') { e.preventDefault(); schliesseMenue({ fokus: true }); }
  else if (e.key === 'Tab') schliesseMenue();
}

/** Knopf und Menü verbinden: Klick, Pfeiltasten, Escape; ein gewählter Punkt schließt das Menü. */
function menueVerbinden(knopf, menue) {
  menue.addEventListener('keydown', menueTasten);
  menue.addEventListener('click', (e) => { if (e.target.closest('[role="menuitem"]')) schliesseMenue(); });
  knopf.addEventListener('click', () => oeffneMenue(knopf, menue));
  knopf.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (offenesMenue?.menue !== menue) oeffneMenue(knopf, menue); }
  });
}

// ---------- Rechnungen ----------
const DATEI_NAMEN = { json: 'JSON', pdf: 'PDF', xml: 'XML' };

function feld(r, ...namen) {
  for (const n of namen) if (r?.[n] != null && r[n] !== '') return r[n];
  return null;
}

let menueZaehler = 0;

/**
 * Eine Zeile wie in Qonto: links das Dateisymbol (Tipp lädt das PDF, sonst das XML),
 * daneben Nummer und Kunde, rechts Betrag und Datum, ganz rechts das ⋮-Menü mit allen Downloads.
 * Keine zweite Aktionszeile.
 */
function rechnungsZeile(r) {
  const nummer = String(feld(r, 'nummer', 'finalNumber', 'number') ?? 'ohne Nummer');
  const cent = feld(r, 'bruttoCents', 'totalGrossCents', 'brutto');
  const betrag = cent == null ? '' : centZuText(cent, feld(r, 'waehrung', 'currency') || 'EUR');
  const tag = feld(r, 'datum', 'issueDate');
  const kunde = feld(r, 'kunde', 'customerName') || 'Kein Kunde';
  const id = feld(r, 'clientId', 'id');
  const doks = alsListe(feld(r, 'dokumente', 'documents'));
  const arten = new Set(doks.map((d) => feld(d, 'art', 'kind')));
  const vorhanden = ['pdf', 'xml'].filter((art) => arten.has(art));
  const href = (art) => `/api/archiv/${encodeURIComponent(id)}/dateien/${art}`;

  // Dateisymbol: mit Datei ein Download-Link, sonst ruhig und ohne Aktion
  const erste = vorhanden[0];
  const symbol = erste
    ? el('a', {
      klasse: 'a-symbol', href: href(erste), download: '', title: `${DATEI_NAMEN[erste]} herunterladen`,
      'aria-label': `${DATEI_NAMEN[erste]} herunterladen: ${nummer}`,
    }, [ikon('file-text')])
    : el('span', { klasse: 'a-symbol a-symbol--leer', 'aria-hidden': 'true' }, [ikon('file-text')]);

  // Links Nummer und Kunde (volle Breite für den Namen), rechts Betrag und darunter das Datum
  const text = el('div', { klasse: 'a-zeile-text' }, [
    el('span', { klasse: 'a-nummer', text: nummer }),
    el('span', { klasse: 'a-kunde', text: kunde }),
  ]);
  const rechts = el('div', { klasse: 'a-rechts' }, [
    el('span', { klasse: 'a-zahl', text: betrag }),
    tag ? el('time', { klasse: 'a-datum', datetime: String(tag).slice(0, 10), text: datum(tag) }) : null,
  ]);

  let aktion;
  if (vorhanden.length) {
    const menueId = `datei-menue-${++menueZaehler}`;
    const knopf = el('button', {
      type: 'button', klasse: 'a-mehr', title: 'Herunterladen', 'aria-label': `Herunterladen: ${nummer}`,
      'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': menueId,
    }, [ikon('more-vertical')]);
    const menue = el('div', { klasse: 'a-menue', id: menueId, role: 'menu', 'aria-label': `Dateien von ${nummer}`, hidden: '' },
      vorhanden.map((art) => el('a', {
        klasse: 'a-menue-punkt', role: 'menuitem', tabindex: '-1', href: href(art), download: '',
      }, [ikon('download'), el('span', { text: `${DATEI_NAMEN[art]} herunterladen` })])));
    menueVerbinden(knopf, menue);
    aktion = el('div', { klasse: 'a-menue-huelle a-zeile-aktion' }, [knopf, menue]);
  } else {
    // Ruhig: leerer Platz hält die Beträge bündig, Screenreader hören den Grund
    aktion = el('span', { klasse: 'a-zeile-aktion a-platz' }, [el('span', { klasse: 'k-nur-sr', text: 'Keine Dateien' })]);
  }

  return el('li', { klasse: 'a-zeile' }, [symbol, text, rechts, aktion]);
}

function zeigeRechnungen(liste) {
  const zeilen = [...liste].sort((a, b) => String(feld(b, 'datum', 'issueDate') ?? '').localeCompare(String(feld(a, 'datum', 'issueDate') ?? ''))
    || String(feld(b, 'nummer', 'finalNumber', 'number') ?? '').localeCompare(String(feld(a, 'nummer', 'finalNumber', 'number') ?? ''), 'de', { numeric: true }));
  $('rechnungen-anzahl').textContent = zeilen.length
    ? `${zahl(zeilen.length)} abgeschlossene ${zeilen.length === 1 ? 'Rechnung' : 'Rechnungen'}`
    : '';
  $('rechnungen-laden').hidden = true;
  versteckeFehler($('rechnungen-fehler'));
  $('rechnungen-leer').hidden = zeilen.length > 0;
  $('rechnungen-liste').hidden = zeilen.length === 0;
  $('rechnungen-liste').replaceChildren(...zeilen.map(rechnungsZeile));
  einblendenFolge($('rechnungen-liste'));
}

async function ladeRechnungen() {
  try {
    zeigeRechnungen(alsListe(await api('GET', '/api/archiv'), 'rechnungen', 'eintraege'));
  } catch (err) {
    if (istAbgemeldet(err)) return;
    $('rechnungen-laden').hidden = true;
    $('rechnungen-leer').hidden = true;
    zeigeFehlerBox($('rechnungen-fehler'), { text: freundlicherFehler(err, 'Das Archiv konnte gerade nicht geladen werden.'), nochmal: ladeRechnungen });
  }
}

// ---------- Lücken ----------
function lueckenFormular(serie, f) {
  const feldId = `grund-${serie}-${f.seq}`.replace(/[^A-Za-z0-9_-]/g, '_');
  const eingabe = el('input', {
    klasse: 'k-eingabe', id: feldId, name: 'grund', type: 'text', maxlength: '500', required: '', autocomplete: 'off',
    placeholder: 'Grund',
  });
  const knopf = el('button', { type: 'submit', klasse: 'k-knopf k-knopf--zweit k-knopf--klein', text: 'Speichern' });
  const meldung = el('p', { klasse: 'k-klein a-luecke-meldung', 'aria-live': 'polite' });
  const form = el('form', { klasse: 'a-luecke-form', novalidate: '', 'data-schreibt': '' }, [
    el('label', { klasse: 'k-nur-sr', for: feldId, text: `Grund für ${f.nummer ?? f.seq}` }),
    eingabe, knopf,
  ]);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const grund = eingabe.value.trim();
    if (!grund) { eingabe.setAttribute('aria-invalid', 'true'); meldung.textContent = 'Schreib kurz einen Grund dazu.'; eingabe.focus(); return; }
    eingabe.removeAttribute('aria-invalid');
    knopf.disabled = true;
    knopf.setAttribute('aria-busy', 'true');
    meldung.textContent = '';
    try {
      await api('POST', '/api/archiv/luecken', { serie, seq: f.seq, grund });
      form.replaceWith(el('p', { klasse: 'a-luecke-grund', text: grund }));
      bestaetige(meldung);
      ladeProtokollNeu();
    } catch (err) {
      if (istAbgemeldet(err)) return;
      meldung.textContent = freundlicherFehler(err, 'Das hat nicht geklappt. Bitte versuch es gleich noch einmal.');
      knopf.disabled = false;
    } finally {
      knopf.removeAttribute('aria-busy');
    }
  });
  return [form, meldung];
}

function zeigeLuecken(serien) {
  const eintraege = serien.flatMap((s) => alsListe(s.fehlend).map((f) => ({ serie: s.serie, f })));
  $('luecken-karte').hidden = eintraege.length === 0;
  $('luecken-liste').replaceChildren(...eintraege.map(({ serie, f }) => {
    const nummer = f.nummer ?? String(serie ?? '').replace('{NR}', String(f.seq));
    const grund = typeof f.begruendung === 'string' ? f.begruendung : f.begruendung?.grund ?? f.begruendung?.reason ?? null;
    return el('li', { klasse: 'a-luecke' }, [
      el('span', { klasse: 'a-nummer', text: nummer }),
      ...(grund ? [el('p', { klasse: 'a-luecke-grund', text: grund })] : lueckenFormular(serie, { ...f, nummer })),
    ]);
  }));
}

async function ladeLuecken() {
  try {
    zeigeLuecken(alsListe(await api('GET', '/api/archiv/luecken'), 'luecken', 'serien'));
  } catch (err) {
    istAbgemeldet(err); // sonst bleibt der Bereich einfach verborgen
  }
}

// ---------- Protokoll ----------
const AKTIONEN = {
  'rechnung.festgeschrieben': 'Rechnung festgeschrieben',
  'dokument.abgelegt': 'Original abgelegt',
  'nummernkreis.luecke': 'Lücke im Nummernkreis',
  'nummernkreis.begruendet': 'Lücke begründet',
};

/** Kurze Zusatzzeile aus den Details eines Eintrags. */
function detailText(e) {
  let d = e.details;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return d; } }
  if (!d || typeof d !== 'object') return '';
  const teile = [];
  if (d.nummer) teile.push(String(d.nummer));
  if (d.art) teile.push(DATEI_NAMEN[d.art] ?? String(d.art));
  if (Array.isArray(d.fehlend) && d.fehlend.length) {
    const nr = d.fehlend.map((x) => (typeof x === 'object' ? x.nummer ?? x.seq : x));
    teile.push(`fehlt: ${nr.slice(0, 6).join(', ')}${nr.length > 6 ? ' …' : ''}`);
  } else if (d.seq != null && d.serie && !d.nummer) {
    teile.push(String(d.serie).replace('{NR}', String(d.seq)));
  }
  if (d.grund) teile.push(`„${d.grund}“`);
  return teile.join(' · ');
}

const protokoll = { geladen: false, laeuft: false, kleinsteSeq: null, ende: false };

function protokollEintrag(e) {
  const aktion = AKTIONEN[e.action ?? e.aktion] ?? String(e.action ?? e.aktion ?? '');
  const zeitpunkt = e.createdAt ?? e.zeit ?? e.created_at;
  const extra = detailText(e);
  return el('li', { klasse: 'a-eintrag' }, [
    el('time', { klasse: 'a-eintrag-zeit', datetime: zeitpunkt ? String(zeitpunkt) : null, text: zeit(zeitpunkt) }),
    el('span', { klasse: 'a-eintrag-text' }, [
      el('span', { klasse: 'a-eintrag-aktion', text: aktion }),
      extra ? el('span', { klasse: 'a-eintrag-detail', text: extra }) : null,
    ]),
    e.seq != null ? el('span', { klasse: 'a-eintrag-seq', title: e.sha256 ? `SHA-256 ${e.sha256}` : null, text: `Nr. ${e.seq}` }) : null,
  ]);
}

async function ladeProtokoll() {
  if (protokoll.laeuft || protokoll.ende) return;
  protokoll.laeuft = true;
  const mehr = $('protokoll-mehr');
  const status = $('protokoll-status');
  mehr.setAttribute('aria-busy', 'true');
  mehr.disabled = true;
  if (!protokoll.geladen) status.textContent = 'Wird geladen …';
  try {
    const pfad = protokoll.kleinsteSeq != null ? `/api/archiv/protokoll?vor=${encodeURIComponent(protokoll.kleinsteSeq)}` : '/api/archiv/protokoll';
    const antwort = await api('GET', pfad);
    const eintraege = alsListe(antwort, 'eintraege', 'protokoll');
    protokoll.geladen = true;
    const seqs = eintraege.map((e) => Number(e.seq)).filter(Number.isInteger);
    if (seqs.length) protokoll.kleinsteSeq = Math.min(...seqs);
    // Ende: Server sagt es, oder nichts mehr, oder beim ersten Eintrag angekommen
    protokoll.ende = antwort?.weitere === false || antwort?.mehr === false || eintraege.length === 0 || protokoll.kleinsteSeq <= 1;
    $('protokoll-liste').append(...eintraege.map(protokollEintrag));
    const leer = !$('protokoll-liste').children.length;
    status.textContent = leer ? 'Noch keine Einträge.' : '';
    mehr.hidden = protokoll.ende;
  } catch (err) {
    if (istAbgemeldet(err)) return;
    status.textContent = 'Das Protokoll konnte gerade nicht geladen werden.';
  } finally {
    protokoll.laeuft = false;
    mehr.disabled = false;
    mehr.removeAttribute('aria-busy');
  }
}

/** Nach einer Begründung: Protokoll von vorn, falls es schon offen war. */
function ladeProtokollNeu() {
  if (!protokoll.geladen) return;
  Object.assign(protokoll, { geladen: false, kleinsteSeq: null, ende: false });
  $('protokoll-liste').replaceChildren();
  ladeProtokoll();
}

$('protokoll').addEventListener('toggle', () => {
  if ($('protokoll').open && !protokoll.geladen) ladeProtokoll();
});
$('protokoll-mehr').addEventListener('click', () => ladeProtokoll());

// ---------- Export: Sprache ----------
// Keine eigene Auswahl: Die Dokumentation kommt in der Sprache des Browsers (Deutsch, Englisch oder Türkisch).
{
  const kurz = String(navigator.language || 'de').slice(0, 2).toLowerCase();
  const lang = ['de', 'en', 'tr'].includes(kurz) ? kurz : 'de';
  $('export-zip').href = `/api/archiv/export.zip?lang=${lang}`;
  $('export-doku').href = `/api/archiv/verfahrensdokumentation?lang=${lang}`;
}

menueVerbinden($('export-mehr'), $('export-menue'));

// ---------- Start ----------
async function start() {
  let ich;
  try {
    ich = await api('GET', '/api/konto/ich');
  } catch (err) {
    if (err instanceof ApiFehler && err.status === 401) { zurAnmeldung(); return; }
    $('laden').hidden = true;
    zeigeFehler('Dein Konto konnte gerade nicht geladen werden. Bitte lade die Seite gleich noch einmal.');
    return;
  }
  if (!ich?.user) { zurAnmeldung(); return; }
  $('email').textContent = ich.user.email ?? '';
  nurLesenHinweisAutomatisch();
  $('laden').hidden = true;
  $('bereiche').hidden = false;
  $('inhalt').removeAttribute('aria-busy');
  await Promise.all([ladeRechnungen(), ladeLuecken(), ladePruefung()]);
  if ($('protokoll').open && !protokoll.geladen) ladeProtokoll();
}

start();
