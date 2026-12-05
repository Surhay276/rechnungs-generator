// Dialoge der Seite konto/rechnungen.html: Senden mit Prüf-Ampel, Zahlung erfassen,
// Rückfragen (als bezahlt markieren, Erinnerung senden) und Verlauf.
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api } from './api.js';
import {
  PFADE, mapAmpel, ampelAusFehler, mapVorlage, versandKoerper, mapVerlauf, mapZahlungen,
  zahlungKoerper, bezahltKoerper, fehlerArt, fehlerText, upgradeUrl, centAusText, centAlsEingabe,
  geld, datumText, heuteBerlin, istTag,
} from './rechnungen-logik.js';
import { infoKnopf } from './rechnungen-tipp.js';

const $ = (id) => document.getElementById(id);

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

// Rückrufe der Seite (setzt rechnungen.js über einrichten)
const seite = {
  nachAenderung: async () => {},
  melde: () => {},
  abgemeldet: () => {},
};

const kopf = (r) => [r.nummer || 'Ohne Nummer', r.kunde].filter(Boolean).join(' · ');

// ---------- gemeinsame Bausteine ----------
function oeffne(dlg) {
  if (!dlg.open) dlg.showModal();
}

function schliesse(dlg) {
  if (dlg.open) dlg.close();
}

function beschaeftigt(knopf, an) {
  knopf.disabled = an;
  if (an) knopf.setAttribute('aria-busy', 'true');
  else knopf.removeAttribute('aria-busy');
}

function zeigeFehlerIn(id, textInhalt) {
  const f = $(id);
  f.textContent = textInhalt ?? '';
  f.hidden = !textInhalt;
}

/** Plan-Hinweis (402) ruhig im Dialog zeigen. */
function zeigePlan(praefix, err) {
  const box = $(`${praefix}-plan`);
  if (!err) { box.hidden = true; return; }
  const meldung = err.message && /Saldwell/.test(err.message) ? err.message : 'Das geht mit Saldwell Plus.';
  $(`${praefix}-plan-text`).textContent = meldung;
  $(`${praefix}-plan-link`).href = upgradeUrl(err.daten);
  box.hidden = false;
}

/** Gemeinsame Fehlerbehandlung: true, wenn der Fehler hier erledigt ist. */
function behandleFehler(err, praefix) {
  const art = fehlerArt(err);
  if (art === 'abgemeldet') { seite.abgemeldet(); return true; }
  if (art === 'plan') { zeigePlan(praefix, err); zeigeFehlerIn(`${praefix}-fehler`, ''); return true; }
  zeigeFehlerIn(`${praefix}-fehler`, fehlerText(err));
  return true;
}

// ---------- Senden ----------
const senden = { r: null, ampel: null, lauf: 0 };

// Die Prüfung läuft still im Hintergrund. Sichtbar wird sie nur, wenn Pflichtangaben fehlen und Senden deshalb nicht geht.
function zeigeAmpel(ampel) {
  senden.ampel = ampel;
  const box = $('ampel');
  box.dataset.stufe = ampel ? ampel.stufe : 'laeuft';
  box.hidden = ampel?.stufe !== 'rot';
  if (!ampel) {
    $('ampel-titel').textContent = 'Wird geprüft …';
    $('ampel-unter').textContent = '';
    $('ampel-punkte').hidden = true;
    $('ampel-sperre').hidden = true;
    return;
  }
  const rot = ampel.punkte.filter((p) => p.stufe === 'rot').length;
  const gelb = ampel.punkte.length - rot;
  $('ampel-titel').textContent = ampel.titel;
  const teile = [];
  if (rot) teile.push(`${rot} ${rot === 1 ? 'Pflichtangabe fehlt' : 'Pflichtangaben fehlen'}`);
  if (gelb) teile.push(`${gelb} ${gelb === 1 ? 'Hinweis' : 'Hinweise'}`);
  $('ampel-unter').textContent = ampel.stufe === 'gruen' ? 'Pflichtangaben und E-Rechnung sind geprüft.' : teile.join(', ');
  const liste = $('ampel-punkte');
  liste.replaceChildren(...ampel.punkte.map((p) => {
    const tipp = [p.erklaerung, p.regel ? `Grundlage: ${p.regel}` : ''].filter(Boolean).join(' ');
    return el('li', { klasse: `r-punkt r-punkt--${p.stufe}` }, [
      el('span', { klasse: 'r-punkt-zeichen', 'aria-hidden': 'true' }),
      el('span', { klasse: 'k-nur-sr', text: p.stufe === 'rot' ? 'Muss: ' : 'Hinweis: ' }),
      el('span', { klasse: 'r-punkt-text', text: p.titel || p.feld }),
      tipp ? infoKnopf(p.titel || p.feld, tipp) : null,
    ]);
  }));
  liste.hidden = ampel.punkte.length === 0;
  const gesperrt = ampel.stufe === 'rot';
  $('ampel-sperre').hidden = !gesperrt;
  $('senden-felder').hidden = gesperrt;
  $('senden-knopf').hidden = gesperrt;
  $('senden-knopf').disabled = gesperrt;
  $('senden-abbrechen').textContent = gesperrt ? 'Schließen' : 'Abbrechen';
}

export async function oeffneSenden(r) {
  const lauf = ++senden.lauf;
  senden.r = r;
  $('senden-titel').textContent = r.versendetAm ? 'Rechnung erneut senden' : 'Rechnung senden';
  $('senden-unter').textContent = kopf(r);
  zeigeAmpel(null);
  zeigePlan('senden', null);
  zeigeFehlerIn('senden-fehler', '');
  $('senden-felder').hidden = false;
  $('senden-knopf').hidden = false;
  $('senden-knopf').disabled = true;
  $('senden-abbrechen').textContent = 'Abbrechen';
  for (const id of ['senden-an', 'senden-betreff', 'senden-nachricht']) {
    $(id).value = '';
    $(id).removeAttribute('aria-invalid');
  }
  $('anhang-pdf').checked = true;
  $('senden-kopie').checked = false;
  oeffne($('dlg-senden'));

  const [ampel, vorlage] = await Promise.allSettled([api('GET', PFADE.ampel(r.clientId)), api('GET', PFADE.vorlage(r.clientId))]);
  if (lauf !== senden.lauf) return; // inzwischen eine andere Rechnung geöffnet
  for (const ergebnis of [ampel, vorlage]) {
    if (ergebnis.status === 'rejected' && fehlerArt(ergebnis.reason) === 'abgemeldet') { seite.abgemeldet(); return; }
  }
  if (vorlage.status === 'fulfilled') {
    const v = mapVorlage(vorlage.value);
    $('senden-an').value = v.an;
    $('senden-betreff').value = v.betreff;
    $('senden-nachricht').value = v.nachricht;
  } else if (fehlerArt(vorlage.reason) === 'plan') {
    zeigePlan('senden', vorlage.reason);
  }
  if (ampel.status === 'fulfilled') {
    zeigeAmpel(mapAmpel(ampel.value));
  } else if (fehlerArt(ampel.reason) === 'plan') {
    zeigePlan('senden', ampel.reason);
    $('ampel').dataset.stufe = 'unbekannt';
    $('ampel-titel').textContent = 'Prüfung nicht verfügbar';
  } else {
    // Ohne Ampel trotzdem senden lassen: der Server prüft beim Senden noch einmal
    $('ampel').dataset.stufe = 'unbekannt';
    $('ampel-titel').textContent = 'Die Prüfung hat gerade nicht geklappt';
    $('ampel-unter').textContent = 'Der Server prüft beim Senden noch einmal.';
  }
  if (senden.ampel?.stufe !== 'rot') $('senden-knopf').disabled = false;
  const erstes = senden.ampel?.stufe === 'rot' ? null : (!$('senden-an').value ? $('senden-an') : null);
  erstes?.focus();
}

function pruefeSendenFelder() {
  const an = $('senden-an');
  const betreff = $('senden-betreff');
  let ok = true;
  for (const feld of [betreff, an]) {
    const gueltig = feld.value.trim() !== '' && feld.checkValidity();
    if (gueltig) feld.removeAttribute('aria-invalid');
    else { feld.setAttribute('aria-invalid', 'true'); feld.focus(); ok = false; }
  }
  if (!ok) zeigeFehlerIn('senden-fehler', !an.value.trim() || !an.checkValidity() ? 'Bitte trag eine gültige E-Mail-Adresse ein.' : 'Bitte trag einen Betreff ein.');
  return ok;
}

async function sendeAb(e) {
  e.preventDefault();
  const r = senden.r;
  if (!r || senden.ampel?.stufe === 'rot') return;
  zeigeFehlerIn('senden-fehler', '');
  zeigePlan('senden', null);
  if (!pruefeSendenFelder()) return;
  const knopf = $('senden-knopf');
  const koerper = versandKoerper({
    an: $('senden-an').value,
    kopieAnMich: $('senden-kopie').checked,
    betreff: $('senden-betreff').value,
    nachricht: $('senden-nachricht').value,
    anhang: document.querySelector('input[name="anhang"]:checked')?.value,
  });
  beschaeftigt(knopf, true);
  try {
    await api('POST', PFADE.versand(r.clientId), koerper);
    schliesse($('dlg-senden'));
    seite.melde(`Gesendet an ${koerper.an}.`);
    await seite.nachAenderung();
  } catch (err) {
    if (fehlerArt(err) === 'ampel') {
      zeigeAmpel(ampelAusFehler(err.daten));
      $('ampel').scrollIntoView({ block: 'nearest' });
    } else {
      behandleFehler(err, 'senden');
    }
  } finally {
    beschaeftigt(knopf, false);
    if (senden.ampel?.stufe === 'rot') knopf.disabled = true;
  }
}

// ---------- Zahlung erfassen ----------
const zahlung = { r: null };

export function oeffneZahlung(r) {
  zahlung.r = r;
  $('zahlung-unter').textContent = kopf(r);
  $('zahlung-betrag').value = centAlsEingabe(r.offenCent);
  $('zahlung-betrag').removeAttribute('aria-invalid');
  $('zahlung-waehrung').textContent = waehrungsZeichen(r.waehrung);
  $('zahlung-hinweis').textContent = `Offen: ${geld(r.offenCent, r.waehrung)}`;
  $('zahlung-hinweis').className = 'k-feld-hinweis';
  const heute = heuteBerlin();
  $('zahlung-datum').value = heute;
  $('zahlung-datum').max = heute;
  $('zahlung-datum').removeAttribute('aria-invalid');
  $('zahlung-notiz').value = '';
  zeigeFehlerIn('zahlung-fehler', '');
  oeffne($('dlg-zahlung'));
  $('zahlung-betrag').select();
}

function waehrungsZeichen(waehrung) {
  try {
    const teil = new Intl.NumberFormat('de-DE', { style: 'currency', currency: waehrung }).formatToParts(0).find((t) => t.type === 'currency');
    return teil?.value ?? waehrung;
  } catch {
    return waehrung;
  }
}

async function speichereZahlung(e) {
  e.preventDefault();
  const r = zahlung.r;
  if (!r) return;
  const betrag = $('zahlung-betrag');
  const datum = $('zahlung-datum');
  const cent = centAusText(betrag.value);
  zeigeFehlerIn('zahlung-fehler', '');
  if (cent == null || cent <= 0) {
    betrag.setAttribute('aria-invalid', 'true');
    $('zahlung-hinweis').textContent = 'Bitte gib einen Betrag ein, zum Beispiel 1.234,56.';
    $('zahlung-hinweis').className = 'k-feld-hinweis ist-fehler';
    betrag.focus();
    return;
  }
  betrag.removeAttribute('aria-invalid');
  if (!istTag(datum.value)) {
    datum.setAttribute('aria-invalid', 'true');
    zeigeFehlerIn('zahlung-fehler', 'Bitte wähl ein Datum.');
    datum.focus();
    return;
  }
  datum.removeAttribute('aria-invalid');
  const knopf = $('zahlung-knopf');
  beschaeftigt(knopf, true);
  try {
    await api('POST', PFADE.zahlungen(r.clientId), zahlungKoerper({ cent, datum: datum.value, notiz: $('zahlung-notiz').value.trim() }));
    schliesse($('dlg-zahlung'));
    seite.melde(`Zahlung über ${geld(cent, r.waehrung)} gespeichert.`);
    await seite.nachAenderung();
  } catch (err) {
    behandleFehler(err, 'zahlung');
  } finally {
    beschaeftigt(knopf, false);
  }
}

// Live-Hinweis zum Betrag: zeigt, was erkannt wurde, und ob mehr als offen eingegeben ist
function betragHinweis() {
  const r = zahlung.r;
  if (!r) return;
  const cent = centAusText($('zahlung-betrag').value);
  const hinweis = $('zahlung-hinweis');
  hinweis.className = 'k-feld-hinweis';
  if (cent == null || cent <= 0) { hinweis.textContent = `Offen: ${geld(r.offenCent, r.waehrung)}`; return; }
  if (cent > r.offenCent) hinweis.textContent = `Mehr als offen (${geld(r.offenCent, r.waehrung)}). Das ist in Ordnung, wenn der Kunde zu viel gezahlt hat.`;
  else if (cent === r.offenCent) hinweis.textContent = 'Damit ist die Rechnung bezahlt.';
  else hinweis.textContent = `Danach noch offen: ${geld(r.offenCent - cent, r.waehrung)}`;
}

// ---------- Rückfrage ----------
const frage = { aktion: null };

function oeffneFrage({ titel, text, knopf, mitDatum = false, aktion }) {
  frage.aktion = aktion;
  $('frage-titel').textContent = titel;
  $('frage-text').textContent = text;
  $('frage-knopf').textContent = knopf;
  $('frage-datum-feld').hidden = !mitDatum;
  if (mitDatum) {
    const heute = heuteBerlin();
    $('frage-datum').value = heute;
    $('frage-datum').max = heute;
  }
  zeigePlan('frage', null);
  zeigeFehlerIn('frage-fehler', '');
  $('frage-knopf').disabled = false;
  oeffne($('dlg-frage'));
  $('frage-knopf').focus();
}

async function bestaetige(e) {
  e.preventDefault();
  if (!frage.aktion) return;
  const knopf = $('frage-knopf');
  zeigeFehlerIn('frage-fehler', '');
  zeigePlan('frage', null);
  beschaeftigt(knopf, true);
  try {
    const meldung = await frage.aktion();
    schliesse($('dlg-frage'));
    if (meldung) seite.melde(meldung);
    await seite.nachAenderung();
  } catch (err) {
    behandleFehler(err, 'frage');
  } finally {
    beschaeftigt(knopf, false);
  }
}

export function oeffneBezahlt(r) {
  oeffneFrage({
    titel: 'Als bezahlt markieren',
    text: `${kopf(r)}: Der offene Rest von ${geld(r.offenCent, r.waehrung)} wird als eine Zahlung erfasst.`,
    knopf: 'Als bezahlt markieren',
    mitDatum: true,
    aktion: async () => {
      const datum = $('frage-datum').value;
      await api('POST', PFADE.bezahlt(r.clientId), bezahltKoerper(istTag(datum) ? datum : ''));
      return `${r.nummer || 'Rechnung'} ist bezahlt.`;
    },
  });
}

export function oeffneErinnerung(r) {
  const anzahl = r.erinnerungen.anzahl;
  oeffneFrage({
    titel: 'Erinnerung senden',
    text: `${r.kunde || 'Dein Kunde'} bekommt jetzt eine freundliche Erinnerung an ${r.nummer || 'die Rechnung'} über ${geld(r.offenCent, r.waehrung)}.`
      + (anzahl ? ` Bisher ${anzahl === 1 ? 'eine Erinnerung' : `${anzahl} Erinnerungen`}.` : ''),
    knopf: 'Erinnerung senden',
    aktion: async () => {
      await api('POST', PFADE.erinnerung(r.clientId), {});
      return 'Erinnerung gesendet.';
    },
  });
}

// ---------- Verlauf ----------
const verlauf = { r: null, lauf: 0 };

function zeitText(iso) {
  const d = new Date(String(iso ?? ''));
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
}

function zahlungEintrag(r, z) {
  const loeschen = el('button', { type: 'button', klasse: 'r-mini-knopf', 'data-schreibt': true, text: 'Löschen', 'aria-label': `Zahlung vom ${datumText(z.datum)} über ${geld(z.cent, r.waehrung)} löschen` });
  let sicher = false;
  let zeitgeber;
  loeschen.addEventListener('click', async () => {
    // Zweiter Klick bestätigt: ruhiger als ein weiterer Dialog
    if (!sicher) {
      sicher = true;
      loeschen.textContent = 'Wirklich löschen?';
      loeschen.classList.add('ist-gefahr');
      clearTimeout(zeitgeber);
      zeitgeber = setTimeout(() => { sicher = false; loeschen.textContent = 'Löschen'; loeschen.classList.remove('ist-gefahr'); }, 4000);
      return;
    }
    clearTimeout(zeitgeber);
    beschaeftigt(loeschen, true);
    try {
      await api('DELETE', PFADE.zahlung(r.clientId, z.id));
      $('verlauf-status').textContent = 'Zahlung gelöscht.';
      await seite.nachAenderung();
      await ladeVerlauf(verlauf.r);
    } catch (err) {
      if (fehlerArt(err) === 'abgemeldet') { seite.abgemeldet(); return; }
      $('verlauf-status').textContent = fehlerText(err);
      beschaeftigt(loeschen, false);
    }
  });
  return el('li', { klasse: 'r-verlauf-eintrag' }, [
    el('span', { klasse: 'r-verlauf-haupt' }, [
      el('span', { klasse: 'r-verlauf-betrag', text: geld(z.cent, r.waehrung) }),
      el('span', { klasse: 'k-klein', text: [datumText(z.datum), z.notiz].filter(Boolean).join(' · ') }),
    ]),
    loeschen,
  ]);
}

function versandEintrag(v) {
  const name = { erinnerung: 'Erinnerung', mahnung: 'Mahnung' }[v.art] ?? 'Rechnung';
  const was = v.art !== 'rechnung' && v.automatisch ? `${name}, automatisch` : name;
  return el('li', { klasse: 'r-verlauf-eintrag' }, [
    el('span', { klasse: 'r-verlauf-haupt' }, [
      el('span', { klasse: 'r-verlauf-was' }, [
        document.createTextNode(was),
        v.ok ? null : el('span', { klasse: 'r-verlauf-fehler', text: 'nicht zugestellt' }),
      ]),
      el('span', { klasse: 'k-klein', text: [zeitText(v.zeit), v.an].filter(Boolean).join(' · ') }),
    ]),
  ]);
}

async function ladeVerlauf(r) {
  const lauf = ++verlauf.lauf;
  $('verlauf-status').textContent = $('verlauf-status').textContent || '';
  const [zahlungen, versand] = await Promise.allSettled([api('GET', PFADE.zahlungen(r.clientId)), api('GET', PFADE.versand(r.clientId))]);
  if (lauf !== verlauf.lauf) return;
  for (const e of [zahlungen, versand]) {
    if (e.status === 'rejected' && fehlerArt(e.reason) === 'abgemeldet') { seite.abgemeldet(); return; }
  }
  const zl = zahlungen.status === 'fulfilled' ? mapZahlungen(zahlungen.value) : [];
  const vl = versand.status === 'fulfilled' ? mapVerlauf(versand.value) : [];
  $('verlauf-zahlungen').replaceChildren(...zl.map((z) => zahlungEintrag(r, z)));
  $('verlauf-versand').replaceChildren(...vl.map(versandEintrag));
  $('verlauf-zahlungen-leer').hidden = zl.length > 0;
  $('verlauf-versand-leer').hidden = vl.length > 0;
  if (zahlungen.status === 'rejected') $('verlauf-zahlungen-leer').textContent = 'Die Zahlungen konnten gerade nicht geladen werden.';
  if (versand.status === 'rejected') $('verlauf-versand-leer').textContent = 'Der Versand konnte gerade nicht geladen werden.';
}

export async function oeffneVerlauf(r) {
  verlauf.r = r;
  $('verlauf-unter').textContent = kopf(r);
  $('verlauf-status').textContent = 'Wird geladen …';
  $('verlauf-zahlungen').replaceChildren();
  $('verlauf-versand').replaceChildren();
  $('verlauf-zahlungen-leer').hidden = true;
  $('verlauf-versand-leer').hidden = true;
  $('verlauf-zahlungen-leer').textContent = 'Noch keine Zahlung erfasst.';
  $('verlauf-versand-leer').textContent = 'Noch nichts versendet.';
  oeffne($('dlg-verlauf'));
  await ladeVerlauf(r);
  if ($('verlauf-status').textContent === 'Wird geladen …') $('verlauf-status').textContent = '';
}

// ---------- Einrichten ----------
export function einrichten({ nachAenderung, melde, abgemeldet }) {
  Object.assign(seite, { nachAenderung, melde, abgemeldet });
  for (const knopf of document.querySelectorAll('dialog [data-schliessen]')) {
    knopf.addEventListener('click', () => schliesse(knopf.closest('dialog')));
  }
  // Klick auf den Hintergrund schließt (nur wenn Druck und Loslassen außerhalb des Inhalts)
  for (const dlg of document.querySelectorAll('dialog.r-dialog')) {
    let aussen = false;
    dlg.addEventListener('pointerdown', (e) => { aussen = e.target === dlg; });
    dlg.addEventListener('click', (e) => { if (aussen && e.target === dlg) schliesse(dlg); aussen = false; });
  }
  $('senden-form').addEventListener('submit', sendeAb);
  $('zahlung-form').addEventListener('submit', speichereZahlung);
  $('zahlung-betrag').addEventListener('input', betragHinweis);
  $('frage-form').addEventListener('submit', bestaetige);
  for (const id of ['senden-an', 'senden-betreff']) {
    $(id).addEventListener('input', () => { $(id).removeAttribute('aria-invalid'); zeigeFehlerIn('senden-fehler', ''); });
  }
}
