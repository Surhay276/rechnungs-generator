// Angebote im Konto (konto/angebote.html): Liste mit Status, Senden, Angenommen/Abgelehnt,
// „Zur Rechnung machen“, PDF, Löschen. Felder der API: nur über angebote-felder.js.
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api, ApiFehler } from './api.js';
import { centZuText } from './sync-logik.js';
import {
  ROUTEN, mapAngebotsListe, angebotAnzeige, angebotAktionen, angebotZusammenfassung, versandZuBody, rechnungIdAus,
  heuteBerlin, fehlerText,
} from './angebote-felder.js';
import {
  $, el, ikon, IKON, datum, istAbgemeldet, zurAnmeldung, menue, frage, meldung, zeigeFehlerMeldung, planBlock,
  oeffneDialog, mitLadekreis,
} from './angebote-ui.js';
import { einblendenFolge } from './bewegung.js';
import { zeigeFehler, versteckeFehler, freundlicherFehler, zeigeNurLesenHinweis, nurLesenHinweisAutomatisch } from './zustaende.js';

const SEITE = ROUTEN.seiteAngebote;
// Nach „Zur Rechnung machen“: kurz bestätigen, dann in den Editor
const WEITER_MS = 600;
const WEITER_RUHIG_MS = 250;
let angebote = [];

// ---------- Liste ----------
function chip(a) {
  const { schluessel, text } = angebotAnzeige(a, heuteBerlin());
  return el('span', { klasse: `k-chip k-chip--${schluessel}`, text });
}

function eintrag(a) {
  const ak = angebotAktionen(a, heuteBerlin());
  const nummer = a.nummer || 'Ohne Nummer';
  const betrag = a.bruttoCent == null ? '' : centZuText(a.bruttoCent, a.waehrung);
  // Teile einzeln, damit „gültig bis“ und das Datum auf dem Handy zusammen umbrechen
  const metaTeile = [nummer, a.datum ? `vom ${datum(a.datum)}` : '', a.gueltigBis ? `gültig bis ${datum(a.gueltigBis)}` : ''].filter(Boolean);
  const meta = metaTeile.flatMap((t, i) => [i ? ' · ' : null, el('span', { klasse: 'an-meta-teil', text: t })]).filter(Boolean);

  const knopf = {
    rechnungOeffnen: (haupt) => el('a', { klasse: `k-knopf k-knopf--klein${haupt ? '' : ' k-knopf--zweit'}`, href: ROUTEN.editorRechnung(a.rechnungId), 'data-schreibt': true }, [ikon(IKON.rechnung), el('span', { text: 'Rechnung öffnen' })]),
    oeffnen: (haupt) => el('a', { klasse: `k-knopf k-knopf--klein${haupt ? '' : ' k-knopf--zweit'}`, href: ROUTEN.editorAngebot(a.id), 'aria-label': `${nummer} bearbeiten`, 'data-schreibt': true }, [ikon(IKON.editor), el('span', { text: 'Bearbeiten' })]),
    senden: (haupt) => {
      const k = el('button', { type: 'button', klasse: `k-knopf k-knopf--klein${haupt ? '' : ' k-knopf--zweit'}`, 'aria-label': `${nummer} senden`, 'data-schreibt': true }, [ikon(IKON.senden), el('span', { text: 'Senden' })]);
      k.addEventListener('click', () => oeffneVersand(a));
      return k;
    },
    umwandeln: (haupt) => {
      const k = el('button', { type: 'button', klasse: `k-knopf k-knopf--klein${haupt ? '' : ' k-knopf--zweit'}`, 'aria-label': `${nummer} zur Rechnung machen`, 'data-schreibt': true }, [ikon(IKON.pfeil), el('span', { text: 'Zur Rechnung machen' })]);
      k.addEventListener('click', () => umwandeln(a, k));
      return k;
    },
  };
  // Ein Knopf je Zeile: der nächste Schritt (Senden, zur Rechnung machen), sonst Bearbeiten; der Rest im Menü.
  // Farbig nur, wenn der Schritt klar ist (angenommen: zur Rechnung machen).
  const naechster = ak.sichtbar.find((name) => name !== 'oeffnen') ?? ak.sichtbar[0];
  const knoepfe = naechster ? [knopf[naechster](a.status === 'angenommen' && naechster === 'umwandeln')] : [];
  const imMenue = (name) => ak[name] && name !== naechster;
  const mehr = menue(`Mehr zu ${nummer}`, [
    imMenue('oeffnen') ? { text: 'Bearbeiten', ikon: IKON.editor, href: ROUTEN.editorAngebot(a.id), schreibt: true } : null,
    imMenue('senden') ? { text: 'Senden', ikon: IKON.senden, aktion: () => oeffneVersand(a), schreibt: true } : null,
    imMenue('umwandeln') ? { text: 'Zur Rechnung machen', ikon: IKON.pfeil, aktion: () => umwandeln(a, null), schreibt: true } : null,
    { text: 'PDF herunterladen', ikon: IKON.pdf, href: ROUTEN.angebotPdf(a.id), download: true },
    ak.angenommen ? { text: 'Als angenommen markieren', ikon: IKON.haken, aktion: () => setzeStatus(a, 'angenommen'), schreibt: true } : null,
    ak.abgelehnt ? { text: 'Als abgelehnt markieren', ikon: IKON.x, aktion: () => setzeStatus(a, 'abgelehnt'), schreibt: true } : null,
    ak.loeschen ? { text: 'Löschen', ikon: IKON.muell, gefahr: true, aktion: () => loeschen(a), schreibt: true } : null,
  ]);

  return el('li', { klasse: 'an-eintrag an-eintrag--zeile', 'data-id': a.id }, [
    el('div', { klasse: 'an-eintrag-info' }, [
      // Wie bei Rechnungen: Kunde als Titel, darunter Nummer und Daten, dann der Status
      el('div', { klasse: 'an-eintrag-kopf' }, [el('span', { klasse: 'an-name', text: a.kunde || 'Noch kein Kunde' }), chip(a)]),
      meta.length ? el('p', { klasse: 'k-klein an-meta' }, meta) : null,
    ]),
    el('span', { klasse: 'an-betrag', text: betrag }),
    el('div', { klasse: 'an-eintrag-aktionen' }, [...knoepfe, mehr]),
  ]);
}

function zeige() {
  versteckeFehler($('liste-fehler'));
  const leer = angebote.length === 0;
  $('leer').hidden = !leer;
  $('liste').hidden = leer;
  $('neu').hidden = leer; // leer: nur der Knopf im Leerzustand
  $('liste').replaceChildren(...angebote.map(eintrag));
  const zus = angebotZusammenfassung(angebote, heuteBerlin());
  // Teile einzeln, damit „1 abgelaufen“ auf dem Handy nicht auseinanderbricht
  if (zus) $('zusammenfassung').replaceChildren(...zus.split(' · ').flatMap((t, i) => [i ? ' · ' : null, el('span', { klasse: 'an-meta-teil', text: t })]).filter(Boolean));
}

async function lade() {
  try {
    angebote = mapAngebotsListe(await api('GET', ROUTEN.angebote));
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
      $('leer-titel').textContent = 'Angebote kommen bald';
      $('leer-text').textContent = 'Sobald es so weit ist, findest du sie hier.';
      $('leer-neu').hidden = true;
    } else {
      $('leer').hidden = true;
      zeigeFehler($('liste-fehler'), { text: freundlicherFehler(err, 'Deine Angebote konnten gerade nicht geladen werden.'), nochmal: lade });
    }
  }
}

/** Eine Zeile nach einer Änderung kurz hervorheben (dezent). */
function hebeHervor(id) {
  const li = document.querySelector(`.an-eintrag[data-id="${CSS.escape(id)}"]`);
  li?.classList.add('ist-neu');
}

// ---------- Aktionen ----------
async function setzeStatus(a, status) {
  try {
    await api('POST', ROUTEN.angebotStatus(a.id), { status });
    await lade();
    hebeHervor(a.id);
    meldung(status === 'angenommen' ? 'Als angenommen markiert.' : 'Als abgelehnt markiert.');
  } catch (err) {
    if (!istAbgemeldet(err, SEITE)) zeigeFehlerMeldung(err);
  }
}

async function loeschen(a) {
  const ok = await frage({
    titel: 'Angebot löschen?',
    text: `${a.nummer || 'Dieses Angebot'}${a.kunde ? ` für ${a.kunde}` : ''} ist danach weg.`,
    ja: 'Löschen',
    gefahr: true,
  });
  if (!ok) return;
  try {
    await api('DELETE', ROUTEN.angebot(a.id));
    angebote = angebote.filter((x) => x.id !== a.id);
    zeige();
    meldung('Angebot gelöscht.');
  } catch (err) {
    if (!istAbgemeldet(err, SEITE)) zeigeFehlerMeldung(err);
  }
}

/** Ein Klick: Rechnung anlegen, kurz bestätigen, dann im Editor öffnen. */
async function umwandeln(a, knopfOderNull) {
  let rechnungId = null;
  const knopf = knopfOderNull ?? document.createElement('button');
  await mitLadekreis(knopf, async () => {
    try {
      rechnungId = rechnungIdAus(await api('POST', ROUTEN.angebotUmwandeln(a.id)));
    } catch (err) {
      if (istAbgemeldet(err, SEITE)) return;
      if (err instanceof ApiFehler && err.status === 409 && err.code === 'already_converted') {
        rechnungId = rechnungIdAus(err.daten);
        if (rechnungId) { meldung('Daraus gibt es schon eine Rechnung. Sie öffnet sich gleich.'); }
        return;
      }
      zeigeFehlerMeldung(err);
    }
  });
  if (!rechnungId) return;
  const ziel = ROUTEN.editorRechnung(rechnungId);
  knopf.replaceChildren(ikon(IKON.haken), el('span', { text: 'Rechnung angelegt' }));
  knopf.classList.add('ist-fertig');
  knopf.disabled = true;
  meldung('Rechnung angelegt. Sie öffnet sich im Editor.', { href: ziel, text: 'Jetzt öffnen' });
  // Gleich weiter: nur so lange warten, bis Haken und Meldung zu sehen sind
  const ruhig = matchMedia('(prefers-reduced-motion: reduce)').matches;
  setTimeout(() => location.assign(ziel), ruhig ? WEITER_RUHIG_MS : WEITER_MS);
}

// ---------- Senden ----------
let versandAngebot = null;
const E_MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function oeffneVersand(a) {
  versandAngebot = a;
  $('versand-unter').textContent = [a.nummer, a.kunde].filter(Boolean).join(' · ');
  $('versand-an').value = a.email;
  $('versand-an').removeAttribute('aria-invalid');
  $('versand-an-hinweis').textContent = '';
  $('versand-betreff').value = a.nummer ? `Angebot ${a.nummer}` : 'Dein Angebot';
  $('versand-nachricht').value = '';
  $('versand-kopie').checked = false;
  $('versand-meldung').textContent = '';
  oeffneDialog($('versand'));
  (a.email ? $('versand-betreff') : $('versand-an')).focus();
  // Vorlage sichtbar vorbefüllen: Was im Feld steht, steht genau so in der Mail
  api('GET', ROUTEN.angebotVersandVorlage(a.id)).then((v) => {
    if (versandAngebot !== a) return;
    if (v?.betreff) $('versand-betreff').value = v.betreff;
    if (typeof v?.nachricht === 'string' && !$('versand-nachricht').value) $('versand-nachricht').value = v.nachricht;
  }).catch(() => { /* ohne Vorlage: leeres Feld, der Server nimmt dann den Standardtext */ });
}

$('versand-abbrechen').addEventListener('click', () => $('versand').close());
$('versand-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const a = versandAngebot;
  if (!a) return;
  const an = $('versand-an').value.trim();
  if (!E_MAIL.test(an)) {
    $('versand-an').setAttribute('aria-invalid', 'true');
    $('versand-an-hinweis').textContent = 'Gib eine E-Mail-Adresse ein.';
    $('versand-an').focus();
    return;
  }
  $('versand-an').removeAttribute('aria-invalid');
  $('versand-an-hinweis').textContent = '';
  $('versand-meldung').textContent = '';
  await mitLadekreis($('versand-los'), async () => {
    try {
      await api('POST', ROUTEN.angebotVersand(a.id), versandZuBody({
        an, betreff: $('versand-betreff').value, nachricht: $('versand-nachricht').value, kopieAnMich: $('versand-kopie').checked,
      }));
      $('versand').close();
      meldung(`Gesendet an ${an}.`);
      await lade();
      hebeHervor(a.id);
    } catch (err) {
      if (istAbgemeldet(err, SEITE)) return;
      if (err instanceof ApiFehler && err.status === 402) { $('versand').close(); zeigeFehlerMeldung(err); return; }
      $('versand-meldung').textContent = fehlerText(err);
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
