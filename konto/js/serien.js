// Wiederkehrende Rechnungen im Konto (konto/serien.html): Liste, pausieren/fortsetzen, bearbeiten,
// „Jetzt erstellen“, löschen, Verlauf. Felder der API: nur über angebote-felder.js.
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api, ApiFehler } from './api.js';
import {
  ROUTEN, INTERVALLE, MODI, PLATZHALTER_TIPP, mapSerienListe, serieZuBody, pruefeSerie, platzhalterVorschau,
  laufText, rechnungIdAus, heuteBerlin, fehlerText, serieZeile,
} from './angebote-felder.js';
import { serienVorschlag } from './angebote-editor.js';
import { vorlagenAus, filterVorlagen, istBeendet, ersetztTermin } from './serien-logik.js';
import { geld } from './rechnungen-logik.js';
import {
  $, el, ikon, IKON, datum, zeit, istAbgemeldet, zurAnmeldung, menue, frage, meldung, zeigeFehlerMeldung, planBlock,
  oeffneDialog, mitLadekreis, infoKnopf, metaTeile,
} from './angebote-ui.js';
import { einblendenFolge } from './bewegung.js';
import { zeigeFehler, versteckeFehler, freundlicherFehler, zeigeNurLesenHinweis, nurLesenHinweisAutomatisch } from './zustaende.js';

const SEITE = ROUTEN.seiteSerien;
let serien = [];

// ---------- Liste ----------
function verlauf(s) {
  if (!s.laeufe.length && !s.anzahlLaeufe) return null;
  const zusammen = s.anzahlLaeufe === 1 ? '1 Rechnung erstellt' : `${s.anzahlLaeufe} Rechnungen erstellt`;
  const zuletzt = s.letzterLauf ? `, zuletzt am ${zeit(s.letzterLauf).slice(0, 10)}` : '';
  if (!s.laeufe.length) return el('p', { klasse: 'k-klein an-meta', text: `${zusammen}${zuletzt}` });
  return el('details', { klasse: 'an-verlauf' }, [
    el('summary', { klasse: 'an-verlauf-kopf' }, [el('span', { text: `${zusammen}${zuletzt}` })]),
    el('ol', { klasse: 'an-laeufe' }, s.laeufe.slice(0, 24).map((l) => el('li', { klasse: 'an-lauf' }, [
      el('span', { klasse: 'an-lauf-datum', text: datum(l.datum) }),
      el('span', { klasse: `an-lauf-status${l.fehler ? ' ist-fehler' : ''}`, text: l.fehler ? `${laufText(l)}: ${l.fehler}` : laufText(l) }),
      l.rechnungId ? el('a', { klasse: 'k-link an-lauf-link', href: ROUTEN.editorRechnung(l.rechnungId), text: 'Öffnen' }) : null,
    ]))),
  ]);
}

function eintrag(s) {
  // Alle Aktionen im Menü „…“; während einer Anfrage dreht der Menü-Knopf
  let menueKnopf = null;
  const beendet = istBeendet(s, heuteBerlin());
  const mehr = menue(`Aktionen für ${s.name || 'diese Serie'}`, [
    { text: beendet ? 'Enddatum ändern' : 'Bearbeiten', ikon: IKON.editor, aktion: () => oeffneBearbeiten(s), schreibt: true },
    { text: 'Jetzt erstellen', ikon: IKON.jetzt, aktion: () => jetztErstellen(s, menueKnopf), schreibt: true },
    beendet ? null : s.aktiv
      ? { text: 'Pausieren', ikon: IKON.pause, aktion: () => umschalten(s, menueKnopf), schreibt: true }
      : { text: 'Fortsetzen', ikon: IKON.weiter, aktion: () => umschalten(s, menueKnopf), schreibt: true },
    { text: 'Löschen', ikon: IKON.muell, gefahr: true, aktion: () => loeschen(s), schreibt: true },
  ].filter(Boolean));
  menueKnopf = mehr.querySelector('.an-menue-knopf');
  mehr.setAttribute('data-schreibt', ''); // nur schreibende Punkte darin

  // Kurz: Kunde, wie oft, nächster Termin (der Modus steht im Bearbeiten-Dialog)
  const unter = [s.kunde, ...serieZeile(s, datum).slice(0, -1)].filter(Boolean);
  return el('li', { klasse: `an-eintrag an-zeile an-zeile--symbol${s.aktiv ? '' : ' ist-pausiert'}`, 'data-id': s.id }, [
    el('span', { klasse: 'an-zeile-symbol', 'aria-hidden': 'true' }, [ikon(s.aktiv ? IKON.serie : IKON.pause)]),
    el('div', { klasse: 'an-zeile-links' }, [
      el('span', { klasse: 'an-name', text: s.name || 'Ohne Namen' }),
      // Teile einzeln, damit „nächste am“ und das Datum auf dem Handy zusammen umbrechen
      el('p', { klasse: 'k-klein an-meta' }, metaTeile(unter)),
      verlauf(s),
      s.letzterFehler ? el('p', { klasse: 'an-ruhig-fehler' }, [ikon(IKON.hinweis), el('span', { text: `Letztes Mal nicht geklappt: ${s.letzterFehler}` })]) : null,
    ]),
    el('div', { klasse: 'an-zeile-rechts' }, [
      el('span', { klasse: `k-chip k-chip--${s.aktiv ? 'aktiv' : 'pausiert'}`, text: s.aktiv ? 'Läuft' : beendet ? 'Beendet' : 'Pausiert' }),
    ]),
    mehr,
  ]);
}

function zeige() {
  versteckeFehler($('liste-fehler'));
  const leer = serien.length === 0;
  $('leer').hidden = !leer;
  $('liste').hidden = leer;
  $('neu').hidden = leer; // leer: nur der Knopf im Leerzustand
  $('liste').replaceChildren(...serien.map(eintrag));
  const aktiv = serien.filter((s) => s.aktiv).length;
  const beendet = serien.filter((s) => istBeendet(s, heuteBerlin())).length;
  const pausiert = serien.length - aktiv - beendet;
  if (serien.length) {
    $('zusammenfassung').textContent = [
      `${aktiv} ${aktiv === 1 ? 'läuft' : 'laufen'}`,
      pausiert ? `${pausiert} pausiert` : '',
      beendet ? `${beendet} beendet` : '',
    ].filter(Boolean).join(' · ');
  }
}

async function lade() {
  try {
    serien = mapSerienListe(await api('GET', ROUTEN.serien));
    zeige();
  } catch (err) {
    if (istAbgemeldet(err, SEITE)) return;
    $('liste').replaceChildren();
    if (err instanceof ApiFehler && err.status === 402) {
      $('plan').replaceChildren(planBlock(err));
      $('plan').hidden = false;
      $('leer').hidden = true;
    } else if (err instanceof ApiFehler && err.status === 404) {
      $('leer').hidden = false;
      $('leer-titel').textContent = 'Wiederkehrende Rechnungen kommen bald';
      $('leer-text').textContent = 'Sobald es so weit ist, findest du sie hier.';
      $('leer-neu').hidden = true;
    } else {
      $('leer').hidden = true;
      zeigeFehler($('liste-fehler'), { text: freundlicherFehler(err, 'Deine wiederkehrenden Rechnungen konnten gerade nicht geladen werden.'), nochmal: lade });
    }
  }
}

const hebeHervor = (id) => document.querySelector(`.an-eintrag[data-id="${CSS.escape(id)}"]`)?.classList.add('ist-neu');

// ---------- Aktionen ----------
async function jetztErstellen(s, knopf) {
  // Liegt der nächste Termin innerhalb eines Intervalls, ersetzt die Rechnung ihn (sonst zwei Rechnungen für denselben Zeitraum)
  if (s.aktiv && ersetztTermin(s, heuteBerlin())) {
    const ok = await frage({
      titel: 'Jetzt eine Rechnung erstellen?',
      text: `Sie ersetzt die geplante Rechnung am ${datum(s.naechstesDatum)}. Danach geht es im gewohnten Abstand weiter.`,
      ja: 'Jetzt erstellen',
    });
    if (!ok) return;
  }
  await mitLadekreis(knopf, async () => {
    try {
      const antwort = await api('POST', ROUTEN.serieJetzt(s.id));
      const id = rechnungIdAus(antwort);
      await lade();
      hebeHervor(s.id);
      const link = id ? { href: ROUTEN.editorRechnung(id), text: 'Im Editor öffnen' } : null;
      if (antwort?.fehlt) meldung('Als Entwurf erstellt, weil noch etwas fehlt. Ergänz es im Editor.', link, 10000, 'warnung');
      else meldung('Rechnung erstellt.', link, 7000);
    } catch (err) {
      if (!istAbgemeldet(err, SEITE)) zeigeFehlerMeldung(err);
    }
  });
}

async function umschalten(s, knopf) {
  await mitLadekreis(knopf, async () => {
    try {
      const neu = await api('PUT', ROUTEN.serie(s.id), serieZuBody(s, { aktiv: !s.aktiv, version: s.version }));
      await lade();
      hebeHervor(s.id);
      // Verpasste Termine überspringt der Server: den neuen Termin nennen
      const naechstes = typeof neu?.naechstesDatum === 'string' ? neu.naechstesDatum : '';
      meldung(s.aktiv ? 'Pausiert.' : naechstes ? `Läuft wieder. Nächste Rechnung am ${datum(naechstes)}.` : 'Läuft wieder.');
    } catch (err) {
      if (!istAbgemeldet(err, SEITE)) zeigeFehlerMeldung(err);
    }
  });
}

async function loeschen(s) {
  const ok = await frage({
    titel: 'Serie löschen?',
    text: `„${s.name || 'Ohne Namen'}“ erstellt danach keine Rechnungen mehr. Bereits erstellte Rechnungen bleiben.`,
    ja: 'Löschen',
    gefahr: true,
  });
  if (!ok) return;
  try {
    await api('DELETE', ROUTEN.serie(s.id));
    serien = serien.filter((x) => x.id !== s.id);
    zeige();
    meldung('Serie gelöscht.');
  } catch (err) {
    if (!istAbgemeldet(err, SEITE)) zeigeFehlerMeldung(err);
  }
}

// ---------- Bearbeiten und Anlegen ----------
let aktuelle = null; // bestehende Serie (Bearbeiten)
let vorlageId = null; // Rechnung als Vorlage (Anlegen)

// Modus-Auswahl als Karten mit einem kurzen Satz (einmal aufbauen)
$('serie-modi').append(...Object.entries(MODI).map(([wert, m]) => el('label', { klasse: 'an-wahl-karte' }, [
  el('input', { type: 'radio', name: 'modus', value: wert }),
  el('span', { klasse: 'an-wahl-text' }, [
    el('span', { klasse: 'an-wahl-name', text: m.text }),
    el('span', { klasse: 'an-wahl-was', text: m.tipp }),
  ]),
])));
$('serie-platzhalter').prepend(infoKnopf('Platzhalter', PLATZHALTER_TIPP));

const werte = () => ({
  name: $('serie-name').value,
  intervall: $('serie-intervall').value,
  naechstesDatum: $('serie-naechstes').value,
  endDatum: $('serie-ende').value,
  modus: document.querySelector('input[name="modus"]:checked')?.value ?? 'entwurf',
  empfaenger: $('serie-empfaenger').value,
});

function aktualisiereFormular() {
  const w = werte();
  $('serie-empfaenger-feld').hidden = w.modus !== 'senden';
  $('serie-platzhalter-text').textContent = platzhalterVorschau(w.naechstesDatum, w.intervall) || 'Platzhalter: {monat}, {jahr}, {zeitraum}.';
}
for (const id of ['serie-intervall', 'serie-naechstes']) $(id).addEventListener('input', aktualisiereFormular);
$('serie-modi').addEventListener('change', aktualisiereFormular);

const HINWEISE = { name: 'serie-name', naechstesDatum: 'serie-naechstes', endDatum: 'serie-ende', empfaenger: 'serie-empfaenger' };
const STANDARD_HINWEIS = { endDatum: 'Leer lassen, wenn sie einfach weiterläuft.' };

function oeffneBearbeiten(s, { neu = null } = {}) {
  aktuelle = neu ? null : s;
  vorlageId = neu?.id ?? null;
  $('bearbeiten-titel').textContent = neu ? 'Serie anlegen' : 'Serie bearbeiten';
  $('serie-speichern').textContent = neu ? 'Serie anlegen' : 'Speichern';
  $('serie-vorlage-info').hidden = !neu;
  $('serie-vorlage-info').textContent = neu ? `Vorlage: ${neu.beschreibung}` : '';
  $('serie-name').value = s.name;
  $('serie-intervall').value = s.intervall;
  $('serie-naechstes').value = s.naechstesDatum;
  $('serie-naechstes').min = heuteBerlin();
  $('serie-ende').value = s.endDatum;
  $('serie-empfaenger').value = s.empfaenger;
  for (const r of document.querySelectorAll('input[name="modus"]')) r.checked = r.value === s.modus;
  for (const [f, id] of Object.entries(HINWEISE)) {
    $(id).removeAttribute('aria-invalid');
    $(`${id}-hinweis`).textContent = STANDARD_HINWEIS[f] ?? '';
    $(`${id}-hinweis`).classList.remove('ist-fehler');
  }
  $('serie-meldung').textContent = '';
  aktualisiereFormular();
  oeffneDialog($('bearbeiten'));
  $('serie-name').focus();
}

$('serie-abbrechen').addEventListener('click', () => $('bearbeiten').close());
$('serie-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!aktuelle && !vorlageId) return;
  const w = werte();
  const fehler = pruefeSerie(w, heuteBerlin());
  // Ein Datum in der Vergangenheit, das schon so gespeichert war (z. B. pausiert), nicht blockieren
  if (aktuelle && fehler.naechstesDatum && w.naechstesDatum === aktuelle.naechstesDatum && w.naechstesDatum) delete fehler.naechstesDatum;
  for (const [f, id] of Object.entries(HINWEISE)) {
    const m = fehler[f];
    if (m) $(id).setAttribute('aria-invalid', 'true'); else $(id).removeAttribute('aria-invalid');
    $(`${id}-hinweis`).textContent = m ?? STANDARD_HINWEIS[f] ?? '';
    $(`${id}-hinweis`).classList.toggle('ist-fehler', Boolean(m));
  }
  const erstes = Object.keys(HINWEISE).find((f) => fehler[f]);
  if (erstes) { $(HINWEISE[erstes]).focus(); return; }
  await mitLadekreis($('serie-speichern'), async () => {
    try {
      let id;
      if (aktuelle) {
        await api('PUT', ROUTEN.serie(aktuelle.id), serieZuBody(w, { aktiv: aktuelle.aktiv, version: aktuelle.version }));
        id = aktuelle.id;
      } else {
        id = (await api('POST', ROUTEN.serien, serieZuBody(w, { quelle: { vonRechnung: vorlageId } })))?.id;
      }
      const angelegt = !aktuelle;
      $('bearbeiten').close();
      await lade();
      if (id) hebeHervor(id);
      meldung(angelegt ? 'Serie angelegt.' : 'Gespeichert.');
    } catch (err) {
      if (istAbgemeldet(err, SEITE)) return;
      if (err instanceof ApiFehler && err.status === 402) { $('bearbeiten').close(); zeigeFehlerMeldung(err); return; }
      $('serie-meldung').textContent = fehlerText(err);
    }
  });
});

// ---------- Neue Serie: bestehende Rechnung als Vorlage ----------
let vorlagen = null;

function zeigeVorlagen() {
  const liste = filterVorlagen(vorlagen ?? [], $('vorlage-suche').value);
  $('vorlage-suche-feld').hidden = !vorlagen || vorlagen.length < 6;
  if (!vorlagen?.length) {
    $('vorlage-status').textContent = 'Du hast noch keine Rechnung im Konto. Schreib die erste, danach legst du fest, wie oft sie kommt.';
  } else {
    $('vorlage-status').textContent = liste.length ? '' : 'Keine Rechnung passt zur Suche.';
  }
  $('vorlage-liste').replaceChildren(...liste.map((r) => {
    const knopf = el('button', { type: 'button', klasse: 'sv-wahl' }, [
      el('span', { klasse: 'sv-kunde', text: r.kunde || 'Ohne Kunde' }),
      el('span', { klasse: 'sv-betrag', text: r.bruttoCent == null ? '' : geld(r.bruttoCent, r.waehrung) }),
      el('span', { klasse: 'sv-meta', text: [r.nummer, r.datum ? datum(r.datum) : '', r.entwurf ? 'Entwurf' : ''].filter(Boolean).join(' · ') }),
    ]);
    knopf.addEventListener('click', () => waehleVorlage(r, knopf));
    return el('li', {}, [knopf]);
  }));
}

async function oeffneVorlagen() {
  $('vorlage-suche').value = '';
  oeffneDialog($('vorlage'));
  if (!vorlagen) {
    $('vorlage-status').textContent = 'Rechnungen werden geladen …';
    try {
      vorlagen = vorlagenAus(await api('GET', '/api/rechnungen'));
    } catch (err) {
      if (istAbgemeldet(err, SEITE)) return;
      $('vorlage-status').textContent = freundlicherFehler(err, 'Deine Rechnungen konnten gerade nicht geladen werden.');
      return;
    }
  }
  zeigeVorlagen();
  ($('vorlage-liste').querySelector('button') ?? $('vorlage-neu')).focus();
}

async function waehleVorlage(r, knopf) {
  const arbeit = async () => {
    let inv = null;
    try {
      inv = (await api('GET', `/api/rechnungen/${encodeURIComponent(r.clientId)}`))?.data ?? null;
    } catch (err) {
      if (istAbgemeldet(err, SEITE)) return;
      $('vorlage-status').textContent = freundlicherFehler(err, 'Diese Rechnung konnte gerade nicht geladen werden.');
      return;
    }
    $('vorlage').close();
    const v = serienVorschlag(inv ?? { customer: { name: r.kunde }, date: r.datum }, heuteBerlin());
    const beschreibung = [r.nummer, r.kunde].filter(Boolean).join(', ') || 'gewählte Rechnung';
    oeffneBearbeiten(v, { neu: { id: r.clientId, beschreibung } });
  };
  await (knopf ? mitLadekreis(knopf, arbeit) : arbeit());
}

$('vorlage-suche').addEventListener('input', zeigeVorlagen);
$('vorlage-abbrechen').addEventListener('click', () => $('vorlage').close());
for (const id of ['neu', 'leer-neu']) {
  $(id).addEventListener('click', (e) => {
    // Ohne JavaScript bleibt der Link auf den Editor; mit Auswahl zuerst die Vorlage
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
    e.preventDefault();
    oeffneVorlagen();
  });
}

/** /konto/serien.html?vorlage=<Rechnung>: direkt mit dieser Rechnung anlegen (aus „Rechnungen“). */
async function vorlageAusAdresse() {
  const id = new URLSearchParams(location.search).get('vorlage');
  if (!id) return;
  history.replaceState(null, '', location.pathname);
  try {
    vorlagen ??= vorlagenAus(await api('GET', '/api/rechnungen'));
  } catch { return; }
  const r = vorlagen.find((x) => x.clientId === id);
  if (r) await waehleVorlage(r, null);
}

// ---------- Start ----------
async function start() {
  let ich;
  try {
    ich = await api('GET', ROUTEN.ich);
  } catch (err) {
    if (err instanceof ApiFehler && err.status === 401) { zurAnmeldung(SEITE); return; }
    $('laden').hidden = true;
    zeigeFehler($('fehler'), { text: freundlicherFehler(err, 'Dein Konto konnte gerade nicht geladen werden.'), nochmal: () => location.reload() });
    return;
  }
  if (!ich?.user) { zurAnmeldung(SEITE); return; }
  $('email').textContent = ich.user.email ?? '';
  await lade();
  nurLesenHinweisAutomatisch();
  $('laden').hidden = true;
  $('bereich').hidden = false;
  einblendenFolge($('liste'));
  $('inhalt').removeAttribute('aria-busy');
  await vorlageAusAdresse();
}

start();
