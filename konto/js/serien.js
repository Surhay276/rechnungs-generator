// Wiederkehrende Rechnungen im Konto (konto/serien.html): Liste, pausieren/fortsetzen, bearbeiten,
// „Jetzt erstellen“, löschen, Verlauf. Felder der API: nur über angebote-felder.js.
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api, ApiFehler } from './api.js';
import {
  ROUTEN, INTERVALLE, MODI, PLATZHALTER_TIPP, mapSerienListe, serieZuBody, pruefeSerie, platzhalterVorschau,
  laufText, rechnungIdAus, heuteBerlin, fehlerText,
} from './angebote-felder.js';
import {
  $, el, ikon, IKON, datum, zeit, istAbgemeldet, zurAnmeldung, menue, frage, meldung, zeigeFehlerMeldung, planBlock,
  oeffneDialog, mitLadekreis, infoKnopf,
} from './angebote-ui.js';
import { einblendenFolge } from './bewegung.js';
import { zeigeFehler, versteckeFehler, freundlicherFehler, zeigeNurLesenHinweis, nurLesenHinweisAutomatisch } from './zustaende.js';

const SEITE = ROUTEN.seiteSerien;
let serien = [];

// ---------- Liste ----------
function beschreibung(s) {
  const teile = [INTERVALLE[s.intervall]];
  if (s.aktiv && s.naechstesDatum) teile.push(`nächste am ${datum(s.naechstesDatum)}`);
  if (s.endDatum) teile.push(`endet am ${datum(s.endDatum)}`);
  // Teile einzeln, damit „nächste am“ und das Datum auf dem Handy zusammen umbrechen
  return teile.flatMap((t, i) => [i ? ' · ' : null, el('span', { klasse: 'an-meta-teil', text: t })]).filter(Boolean);
}

function modusZeile(s) {
  const text = s.modus === 'senden' && s.empfaenger ? `${MODI.senden.text} an ${s.empfaenger}` : MODI[s.modus].text;
  return el('p', { klasse: 'k-klein an-meta an-modus-zeile' }, [el('span', { text }), infoKnopf(MODI[s.modus].text, MODI[s.modus].tipp)]);
}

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
  // Ein klarer Knopf je Serie (läuft: Bearbeiten, pausiert: Fortsetzen), der Rest im Menü
  const bearbeiten = el('button', { type: 'button', klasse: 'k-knopf k-knopf--zweit k-knopf--klein', 'aria-label': `${s.name} bearbeiten`, 'data-schreibt': '' }, [ikon(IKON.editor), el('span', { text: 'Bearbeiten' })]);
  bearbeiten.addEventListener('click', () => oeffneBearbeiten(s));
  const fortsetzen = el('button', { type: 'button', klasse: 'k-knopf k-knopf--zweit k-knopf--klein', 'aria-label': `${s.name} fortsetzen`, 'data-schreibt': '' }, [ikon(IKON.weiter), el('span', { text: 'Fortsetzen' })]);
  fortsetzen.addEventListener('click', () => umschalten(s, fortsetzen));
  const haupt = s.aktiv ? bearbeiten : fortsetzen;
  const mehr = menue(`Mehr zu ${s.name}`, [
    { text: 'Jetzt erstellen', ikon: IKON.jetzt, aktion: () => jetztErstellen(s, haupt), schreibt: true },
    s.aktiv
      ? { text: 'Pausieren', ikon: IKON.pause, aktion: () => umschalten(s, haupt), schreibt: true }
      : { text: 'Bearbeiten', ikon: IKON.editor, aktion: () => oeffneBearbeiten(s), schreibt: true },
    { text: 'Löschen', ikon: IKON.muell, gefahr: true, aktion: () => loeschen(s), schreibt: true },
  ]);
  mehr.setAttribute('data-schreibt', ''); // nur schreibende Punkte darin

  return el('li', { klasse: `an-eintrag an-eintrag--zeile${s.aktiv ? '' : ' ist-pausiert'}`, 'data-id': s.id }, [
    el('div', { klasse: 'an-eintrag-info' }, [
      el('div', { klasse: 'an-eintrag-kopf' }, [
        el('span', { klasse: 'an-name', text: s.name || 'Ohne Namen' }),
        el('span', { klasse: `an-chip an-chip--${s.aktiv ? 'aktiv' : 'pausiert'}`, text: s.aktiv ? 'Läuft' : 'Pausiert' }),
      ]),
      s.kunde ? el('p', { klasse: 'an-kunde', text: s.kunde }) : null,
      el('p', { klasse: 'k-klein an-meta' }, beschreibung(s)),
      modusZeile(s),
      verlauf(s),
      s.letzterFehler ? el('p', { klasse: 'an-ruhig-fehler' }, [ikon(IKON.hinweis), el('span', { text: `Beim letzten Mal hat es nicht geklappt: ${s.letzterFehler}` })]) : null,
    ]),
    el('div', { klasse: 'an-eintrag-aktionen' }, [haupt, mehr]),
  ]);
}

function zeige() {
  versteckeFehler($('liste-fehler'));
  const leer = serien.length === 0;
  $('leer').hidden = !leer;
  $('liste').hidden = leer;
  $('liste').replaceChildren(...serien.map(eintrag));
  const aktiv = serien.filter((s) => s.aktiv).length;
  if (serien.length) {
    $('zusammenfassung').textContent = aktiv === serien.length
      ? `${aktiv} ${aktiv === 1 ? 'läuft' : 'laufen'}`
      : `${aktiv} ${aktiv === 1 ? 'läuft' : 'laufen'} · ${serien.length - aktiv} pausiert`;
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
      $('leer-knopf').hidden = true;
    } else {
      $('leer').hidden = true;
      zeigeFehler($('liste-fehler'), { text: freundlicherFehler(err, 'Deine wiederkehrenden Rechnungen konnten gerade nicht geladen werden.'), nochmal: lade });
    }
  }
}

const hebeHervor = (id) => document.querySelector(`.an-eintrag[data-id="${CSS.escape(id)}"]`)?.classList.add('ist-neu');

// ---------- Aktionen ----------
async function jetztErstellen(s, knopf) {
  await mitLadekreis(knopf, async () => {
    try {
      const antwort = await api('POST', ROUTEN.serieJetzt(s.id));
      const id = rechnungIdAus(antwort);
      await lade();
      hebeHervor(s.id);
      meldung('Rechnung erstellt.', id ? { href: ROUTEN.editorRechnung(id), text: 'Im Editor öffnen' } : null, 7000);
    } catch (err) {
      if (!istAbgemeldet(err, SEITE)) zeigeFehlerMeldung(err);
    }
  });
}

async function umschalten(s, knopf) {
  await mitLadekreis(knopf, async () => {
    try {
      await api('PUT', ROUTEN.serie(s.id), serieZuBody(s, { aktiv: !s.aktiv, version: s.version }));
      await lade();
      hebeHervor(s.id);
      meldung(s.aktiv ? 'Pausiert. Bis du fortsetzt, entsteht keine Rechnung.' : 'Läuft wieder.');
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

// ---------- Bearbeiten ----------
let aktuelle = null;

// Modus-Auswahl mit „i“ je Modus (einmal aufbauen)
$('serie-modi').append(...Object.entries(MODI).map(([wert, m]) => el('div', { klasse: 'an-modus' }, [
  el('label', { klasse: 'an-modus-wahl' }, [
    el('input', { type: 'radio', name: 'modus', value: wert }),
    el('span', { text: m.text }),
  ]),
  infoKnopf(m.text, m.tipp),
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
  $('serie-platzhalter-text').textContent = platzhalterVorschau(w.naechstesDatum, w.intervall) || 'Platzhalter in Positionstexten: {monat}, {jahr}, {zeitraum}.';
}
for (const id of ['serie-intervall', 'serie-naechstes']) $(id).addEventListener('input', aktualisiereFormular);
$('serie-modi').addEventListener('change', aktualisiereFormular);

const HINWEISE = { name: 'serie-name', naechstesDatum: 'serie-naechstes', endDatum: 'serie-ende', empfaenger: 'serie-empfaenger' };
const STANDARD_HINWEIS = { endDatum: 'Leer lassen, wenn sie einfach weiterläuft.' };

function oeffneBearbeiten(s) {
  aktuelle = s;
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
  if (!aktuelle) return;
  const w = werte();
  const fehler = pruefeSerie(w, heuteBerlin());
  // Ein Datum in der Vergangenheit, das schon so gespeichert war (z. B. pausiert), nicht blockieren
  if (fehler.naechstesDatum && w.naechstesDatum === aktuelle.naechstesDatum && w.naechstesDatum) delete fehler.naechstesDatum;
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
      await api('PUT', ROUTEN.serie(aktuelle.id), serieZuBody(w, { aktiv: aktuelle.aktiv, version: aktuelle.version }));
      const id = aktuelle.id;
      $('bearbeiten').close();
      await lade();
      hebeHervor(id);
      meldung('Gespeichert.');
    } catch (err) {
      if (istAbgemeldet(err, SEITE)) return;
      if (err instanceof ApiFehler && err.status === 402) { $('bearbeiten').close(); zeigeFehlerMeldung(err); return; }
      $('serie-meldung').textContent = fehlerText(err);
    }
  });
});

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
}

start();
