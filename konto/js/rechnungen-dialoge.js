// Dialoge der Seite konto/rechnungen.html: Zahlung erfassen, Rückfragen (als bezahlt markieren, Erinnerung senden)
// und Verlauf. Senden ist eine eigene Seite (konto/senden.html, konto/js/senden.js).
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api } from './api.js';
import {
  PFADE, mapVerlauf, mapZahlungen,
  zahlungKoerper, bezahltKoerper, fehlerArt, fehlerText, upgradeUrl, centAusText, centAlsEingabe,
  geld, datumText, heuteBerlin, istTag,
} from './rechnungen-logik.js';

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
  zeigeRestKnopf(false);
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
    $('zahlung-hinweis').textContent = 'Bitte gib einen Betrag ein, z. B. 1.234,56.';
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
    // Inzwischen ist weniger offen (z. B. Zahlung aus einem anderen Tab): neuen Rest merken und anbieten
    const offen = Number(err?.daten?.offenCents);
    if (err?.code === 'amount_too_high' && Number.isSafeInteger(offen) && offen > 0) {
      r.offenCent = offen;
      betragHinweis();
    }
    behandleFehler(err, 'zahlung');
  } finally {
    beschaeftigt(knopf, false);
  }
}

/** „Offenen Rest übernehmen“ zeigen oder verstecken (Platz bleibt reserviert, siehe rechnungen.css). */
function zeigeRestKnopf(an) {
  const k = $('zahlung-rest');
  k.classList.toggle('ist-sichtbar', an);
  if (an) { k.removeAttribute('aria-hidden'); k.removeAttribute('tabindex'); }
  else { k.setAttribute('aria-hidden', 'true'); k.setAttribute('tabindex', '-1'); }
}

// Live-Hinweis zum Betrag: zeigt, was erkannt wurde, und ob mehr als offen eingegeben ist
function betragHinweis() {
  const r = zahlung.r;
  if (!r) return;
  const cent = centAusText($('zahlung-betrag').value);
  const hinweis = $('zahlung-hinweis');
  hinweis.className = 'k-feld-hinweis';
  zeigeRestKnopf(cent != null && cent > r.offenCent && r.offenCent > 0);
  if (cent == null || cent <= 0) { hinweis.textContent = `Offen: ${geld(r.offenCent, r.waehrung)}`; return; }
  if (cent > r.offenCent) hinweis.textContent = `Mehr als offen (${geld(r.offenCent, r.waehrung)})`;
  else if (cent === r.offenCent) hinweis.textContent = 'Damit ist die Rechnung bezahlt.';
  else hinweis.textContent = `Danach offen: ${geld(r.offenCent - cent, r.waehrung)}`;
}

/** Betrag auf den offenen Rest setzen (Knopf neben dem Hinweis). */
function uebernimmRest() {
  const r = zahlung.r;
  if (!r || !(r.offenCent > 0)) return;
  $('zahlung-betrag').value = centAlsEingabe(r.offenCent);
  $('zahlung-betrag').removeAttribute('aria-invalid');
  zeigeFehlerIn('zahlung-fehler', '');
  betragHinweis();
  $('zahlung-betrag').focus();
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
    text: `Offen: ${geld(r.offenCent, r.waehrung)}`,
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
  oeffneFrage({
    titel: 'Erinnerung senden',
    text: `${r.kunde || 'Dein Kunde'} bekommt eine freundliche Erinnerung über ${geld(r.offenCent, r.waehrung)}.`,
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
  $('verlauf-status').dataset.laedt = '1';
  $('verlauf-zahlungen').replaceChildren();
  $('verlauf-versand').replaceChildren();
  $('verlauf-zahlungen-leer').hidden = true;
  $('verlauf-versand-leer').hidden = true;
  $('verlauf-zahlungen-leer').textContent = 'Noch keine Zahlung erfasst.';
  $('verlauf-versand-leer').textContent = 'Noch nichts versendet.';
  oeffne($('dlg-verlauf'));
  await ladeVerlauf(r);
  // Vergleich über Merker statt Text: die Sprachwahl (sprache.js) übersetzt den Text
  if ($('verlauf-status').dataset.laedt === '1') $('verlauf-status').textContent = '';
  delete $('verlauf-status').dataset.laedt;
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
  $('zahlung-form').addEventListener('submit', speichereZahlung);
  $('zahlung-betrag').addEventListener('input', betragHinweis);
  $('zahlung-rest').addEventListener('click', uebernimmRest);
  $('frage-form').addEventListener('submit', bestaetige);
}
