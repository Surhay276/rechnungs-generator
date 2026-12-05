// Mahnungen in konto/rechnungen.html (Pro): Mahnung senden, Verlauf der Mahnungen,
// automatische Mahnungen je Rechnung pausieren und Einstellungen der Mahnungen.
// Ausgabe ins DOM nur über textContent (strenge CSP). Feldnamen der API: nur in mahnung-logik.js.
import { api } from './api.js';
import { fehlerArt, fehlerText, upgradeUrl, geld, datumText, heuteBerlin } from './rechnungen-logik.js';
import {
  PFADE, mapMahnung, sendenKoerper, pauseKoerper, mapEinstellungen, einstellungenKoerper, pruefeEinstellungen,
  gebuehrAlsEingabe, einstellungenKurz, stufeText, zinsText,
} from './mahnung-logik.js';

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
const seite = { nachAenderung: async () => {}, melde: () => {}, abgemeldet: () => {}, nurLesen: false };

const kopf = (r) => [r.nummer || 'Ohne Nummer', r.kunde].filter(Boolean).join(' · ');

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

function zeigePlan(praefix, err) {
  const box = $(`${praefix}-plan`);
  if (!err) { box.hidden = true; return; }
  const meldung = err.message && /Saldwell/.test(err.message) ? err.message : 'Das geht mit Saldwell Pro.';
  $(`${praefix}-plan-text`).textContent = meldung;
  $(`${praefix}-plan-link`).href = upgradeUrl(err.daten);
  box.hidden = false;
}

// ---------- Mahnung senden ----------
const mahnung = { r: null, daten: null, lauf: 0 };

function setzeBetrag(id, cent, waehrung) { $(id).textContent = geld(cent, waehrung); }

function zeigeMahnung(d) {
  mahnung.daten = d;
  $('mahnung-laden').hidden = true;
  const n = d.naechste;
  $('mahnung-ende').hidden = Boolean(n);
  $('mahnung-aufstellung').hidden = !n;
  $('mahnung-felder').hidden = !n;
  $('mahnung-knopf').hidden = !n;
  $('mahnung-abbrechen').textContent = n ? 'Abbrechen' : 'Schließen';
  if (!n) return;
  const w = n.waehrung;
  $('mahnung-titel').textContent = `${stufeText(n.stufe)} senden`;
  setzeBetrag('mahnung-offen', n.offen, w);
  setzeBetrag('mahnung-zinsen', n.zinsen, w);
  $('mahnung-zinssatz').textContent = zinsText(n);
  $('mahnung-zinsen-zeile').hidden = n.zinsen <= 0 && n.satzBp <= 0;
  if (n.zinsHinweis) {
    $('mahnung-zinsen-info').dataset.tip = `${$('mahnung-zinsen-info').dataset.tipStandard} ${n.zinsHinweis}`;
  }
  setzeBetrag('mahnung-pauschale', n.pauschale, w);
  $('mahnung-pauschale-zeile').hidden = n.pauschale <= 0;
  setzeBetrag('mahnung-gebuehr', n.gebuehr, w);
  $('mahnung-gebuehr-zeile').hidden = n.gebuehr <= 0;
  setzeBetrag('mahnung-summe', n.summe, w);
  $('mahnung-bis').textContent = n.zahlbarBis ? datumText(n.zahlbarBis) : 'nach Zahlungsziel';
  const heute = heuteBerlin();
  $('mahnung-ab').hidden = !(n.ab && n.ab > heute);
  $('mahnung-ab').textContent = n.ab && n.ab > heute ? `Automatisch wäre sie ab ${datumText(n.ab)} dran.` : '';
  if (!$('mahnung-an').value) $('mahnung-an').value = d.an;
  if (!$('mahnung-nachricht').value) $('mahnung-nachricht').value = d.nachricht;
  $('mahnung-knopf').disabled = seite.nurLesen;
}

export async function oeffneMahnung(r) {
  const lauf = ++mahnung.lauf;
  mahnung.r = r;
  mahnung.daten = null;
  const info = $('mahnung-zinsen-info');
  info.dataset.tipStandard ??= info.dataset.tip;
  info.dataset.tip = info.dataset.tipStandard;
  $('mahnung-titel').textContent = r.mahnstufe ? `${stufeText(Math.min(3, r.mahnstufe + 1))} senden` : 'Mahnung senden';
  $('mahnung-unter').textContent = kopf(r);
  $('mahnung-laden').hidden = false;
  $('mahnung-ende').hidden = true;
  $('mahnung-aufstellung').hidden = true;
  $('mahnung-felder').hidden = true;
  $('mahnung-ab').hidden = true;
  $('mahnung-knopf').hidden = false;
  $('mahnung-knopf').disabled = true;
  $('mahnung-abbrechen').textContent = 'Abbrechen';
  $('mahnung-an').value = '';
  $('mahnung-an').removeAttribute('aria-invalid');
  $('mahnung-nachricht').value = '';
  $('mahnung-vorschau').href = PFADE.vorschau(r.clientId);
  zeigePlan('mahnung', null);
  zeigeFehlerIn('mahnung-fehler', '');
  if (!$('dlg-mahnung').open) $('dlg-mahnung').showModal();
  try {
    const d = mapMahnung(await api('GET', PFADE.mahnung(r.clientId)), { heute: heuteBerlin(), faellig: r.faellig });
    if (lauf !== mahnung.lauf) return;
    zeigeMahnung(d);
    if (d.naechste) await fuelleVorlage(r, lauf);
  } catch (err) {
    if (lauf !== mahnung.lauf) return;
    $('mahnung-laden').hidden = true;
    const art = fehlerArt(err);
    if (art === 'abgemeldet') { seite.abgemeldet(); return; }
    $('mahnung-knopf').hidden = true;
    $('mahnung-abbrechen').textContent = 'Schließen';
    if (art === 'plan') { zeigePlan('mahnung', err); return; }
    zeigeFehlerIn('mahnung-fehler', err?.status === 404 ? 'Für diese Rechnung gibt es gerade nichts zu mahnen.' : fehlerText(err));
  }
}

// Mail-Vorlage der nächsten Stufe ins Nachrichtenfeld (wie beim Rechnungsversand): Der Text steht sichtbar
// im Feld, unverändert gesendet ergibt er dieselbe Mail. Ohne Vorlage bleibt das Feld leer (Standardtext).
async function fuelleVorlage(r, lauf) {
  try {
    const v = await api('GET', `${PFADE.mahnung(r.clientId)}/vorlage`);
    if (lauf !== mahnung.lauf) return;
    if (typeof v?.nachricht === 'string' && !$('mahnung-nachricht').value) $('mahnung-nachricht').value = v.nachricht;
    if (typeof v?.an === 'string' && v.an && !$('mahnung-an').value) $('mahnung-an').value = v.an;
  } catch {
    // Vorlage ist nur Komfort: Senden geht auch mit leerem Feld (dann Standardtext)
  }
}

async function sendeMahnung(e) {
  e.preventDefault();
  const r = mahnung.r;
  const n = mahnung.daten?.naechste;
  if (!r || !n || seite.nurLesen) return;
  zeigeFehlerIn('mahnung-fehler', '');
  const an = $('mahnung-an');
  if (an.value.trim() && !an.checkValidity()) {
    an.setAttribute('aria-invalid', 'true');
    zeigeFehlerIn('mahnung-fehler', 'Bitte trag eine gültige E-Mail-Adresse ein oder lass das Feld leer.');
    an.focus();
    return;
  }
  an.removeAttribute('aria-invalid');
  const knopf = $('mahnung-knopf');
  beschaeftigt(knopf, true);
  try {
    await api('POST', PFADE.mahnung(r.clientId), sendenKoerper({ an: an.value, nachricht: $('mahnung-nachricht').value }));
    $('dlg-mahnung').close();
    seite.melde(`${stufeText(n.stufe)} für ${r.nummer || 'die Rechnung'} gesendet.`);
    await seite.nachAenderung();
  } catch (err) {
    const art = fehlerArt(err);
    if (art === 'abgemeldet') { seite.abgemeldet(); return; }
    if (art === 'plan') zeigePlan('mahnung', err);
    else zeigeFehlerIn('mahnung-fehler', fehlerText(err));
  } finally {
    beschaeftigt(knopf, false);
  }
}

// ---------- Pausieren ----------
export async function pausiereMahnungen(r, pausiert) {
  try {
    await api('PUT', PFADE.pause(r.clientId), pauseKoerper(pausiert));
    seite.melde(pausiert ? `Mahnungen für ${r.nummer || 'die Rechnung'} pausiert.` : `Mahnungen für ${r.nummer || 'die Rechnung'} laufen wieder.`);
    await seite.nachAenderung();
  } catch (err) {
    if (fehlerArt(err) === 'abgemeldet') { seite.abgemeldet(); return; }
    seite.melde(fehlerArt(err) === 'plan' ? 'Mahnungen gibt es mit Saldwell Pro.' : fehlerText(err));
  }
}

// ---------- Verlauf der Mahnungen (im Verlauf-Dialog) ----------
function zeitText(iso) {
  const d = new Date(String(iso ?? ''));
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
}

/** Lädt die Mahnungen einer Rechnung in den Verlauf-Dialog. Ohne Mahnungen bleibt der Teil verborgen. */
export async function ladeMahnVerlauf(r) {
  const teil = $('verlauf-mahnungen-teil');
  teil.hidden = true;
  $('verlauf-mahnungen').replaceChildren();
  if (!r.mahnstufe) return;
  try {
    const d = mapMahnung(await api('GET', PFADE.mahnung(r.clientId)));
    const eintraege = d.verlauf.map((v) => el('li', { klasse: 'r-verlauf-eintrag' }, [
      el('span', { klasse: 'r-verlauf-haupt' }, [
        el('span', { klasse: 'r-verlauf-was' }, [
          document.createTextNode([stufeText(v.stufe) || 'Mahnung', v.automatisch ? 'automatisch' : ''].filter(Boolean).join(', ')),
          v.ok ? null : el('span', { klasse: 'r-verlauf-fehler', text: 'nicht zugestellt' }),
        ]),
        el('span', { klasse: 'k-klein', text: [zeitText(v.zeit), v.summe ? geld(v.summe, r.waehrung) : ''].filter(Boolean).join(' · ') }),
      ]),
      v.id ? el('a', { klasse: 'r-mini-knopf r-mini-link', href: PFADE.pdf(r.clientId, v.id), download: '', text: 'PDF', 'aria-label': `${stufeText(v.stufe) || 'Mahnung'} als PDF` }) : null,
    ]));
    $('verlauf-mahnungen').replaceChildren(...eintraege);
    teil.hidden = eintraege.length === 0;
  } catch (err) {
    if (fehlerArt(err) === 'abgemeldet') seite.abgemeldet();
  }
}

// ---------- Einstellungen ----------
const einst = { werte: null, lauf: 0 };
const ME_SCHALTER = ['me-aktiv', 'me-zinsen', 'me-pauschale', 'me-kopie'];
const meFelder = () => [...ME_SCHALTER, 'me-ziel', ...[1, 2, 3].flatMap((i) => [`me-tage-${i}`, `me-gebuehr-${i}`])];

/** Kurzer Stand auf der Karte („Automatisch nach 14, 28 und 42 Tagen.“). */
export async function ladeKurz() {
  try {
    const e = mapEinstellungen(await api('GET', PFADE.einstellungen));
    einst.werte = e;
    $('mahn-kurz').textContent = e.erlaubt ? einstellungenKurz(e) : 'Mit Saldwell Pro';
  } catch (err) {
    const art = fehlerArt(err);
    if (art === 'abgemeldet') { seite.abgemeldet(); return; }
    $('mahn-kurz').textContent = art === 'plan' ? 'Mit Saldwell Pro' : 'Mahnstufen mit Zinsen und Gebühren';
  }
}

function fuelleEinstellungen(e) {
  $('me-aktiv').checked = e.aktiv;
  e.stufen.forEach((s, i) => {
    $(`me-tage-${i + 1}`).value = String(s.tage);
    $(`me-gebuehr-${i + 1}`).value = gebuehrAlsEingabe(s.gebuehrCents);
  });
  $('me-zinsen').checked = e.zinsen;
  $('me-pauschale').checked = e.pauschale;
  $('me-kopie').checked = e.kopieAnMich;
  $('me-ziel').value = String(e.zahlungszielTage);
  for (const id of meFelder()) {
    $(id).disabled = seite.nurLesen;
    $(id).removeAttribute('aria-invalid');
  }
}

export async function oeffneEinstellungen() {
  const lauf = ++einst.lauf;
  $('me-laden').hidden = false;
  $('me-felder').hidden = true;
  $('me-knopf').hidden = true;
  $('me-abbrechen').textContent = seite.nurLesen ? 'Schließen' : 'Abbrechen';
  zeigePlan('me', null);
  zeigeFehlerIn('me-fehler', '');
  if (!$('dlg-mahn-einst').open) $('dlg-mahn-einst').showModal();
  try {
    const e = mapEinstellungen(await api('GET', PFADE.einstellungen));
    if (lauf !== einst.lauf) return;
    einst.werte = e;
    $('me-laden').hidden = true;
    if (!e.erlaubt) { zeigePlan('me', { message: 'Mahnungen gibt es mit Saldwell Pro.' }); return; }
    fuelleEinstellungen(e);
    $('me-felder').hidden = false;
    $('me-knopf').hidden = seite.nurLesen;
  } catch (err) {
    if (lauf !== einst.lauf) return;
    $('me-laden').hidden = true;
    const art = fehlerArt(err);
    if (art === 'abgemeldet') { seite.abgemeldet(); return; }
    if (art === 'plan') { zeigePlan('me', err); return; }
    zeigeFehlerIn('me-fehler', 'Die Einstellungen konnten gerade nicht geladen werden.');
  }
}

async function speichereEinstellungen(e) {
  e.preventDefault();
  if (seite.nurLesen || !einst.werte) return;
  zeigeFehlerIn('me-fehler', '');
  for (const id of meFelder()) $(id).removeAttribute('aria-invalid');
  const pruefung = pruefeEinstellungen({
    aktiv: $('me-aktiv').checked,
    stufen: [1, 2, 3].map((i) => ({ tage: $(`me-tage-${i}`).value, gebuehr: $(`me-gebuehr-${i}`).value })),
    zinsen: $('me-zinsen').checked,
    pauschale: $('me-pauschale').checked,
    zahlungsziel: $('me-ziel').value,
    kopieAnMich: $('me-kopie').checked,
    sprache: einst.werte.sprache,
  });
  if (pruefung.fehler) {
    const feld = $(`me-${pruefung.feld}`);
    feld?.setAttribute('aria-invalid', 'true');
    feld?.focus();
    zeigeFehlerIn('me-fehler', pruefung.fehler);
    return;
  }
  const knopf = $('me-knopf');
  beschaeftigt(knopf, true);
  try {
    const antwort = await api('PUT', PFADE.einstellungen, einstellungenKoerper(pruefung.werte));
    einst.werte = antwort ? mapEinstellungen(antwort) : { ...einst.werte, ...pruefung.werte };
    $('mahn-kurz').textContent = einstellungenKurz(einst.werte);
    $('dlg-mahn-einst').close();
    seite.melde('Mahnungen gespeichert.');
  } catch (err) {
    const art = fehlerArt(err);
    if (art === 'abgemeldet') { seite.abgemeldet(); return; }
    if (art === 'plan') zeigePlan('me', err);
    else zeigeFehlerIn('me-fehler', fehlerText(err));
  } finally {
    beschaeftigt(knopf, false);
  }
}

// ---------- Einrichten ----------
export function einrichten({ nachAenderung, melde, abgemeldet, nurLesen = false }) {
  Object.assign(seite, { nachAenderung, melde, abgemeldet, nurLesen });
  $('mahnung-form').addEventListener('submit', sendeMahnung);
  $('mahnung-an').addEventListener('input', () => { $('mahnung-an').removeAttribute('aria-invalid'); zeigeFehlerIn('mahnung-fehler', ''); });
  $('me-form').addEventListener('submit', speichereEinstellungen);
  $('mahn-einst-oeffnen').addEventListener('click', oeffneEinstellungen);
  $('mahn-einst-oeffnen').textContent = nurLesen ? 'Ansehen' : 'Einstellen';
}

/** Rolle nachträglich setzen (z. B. wenn /api/konto/ich später kommt). */
export function setzeNurLesen(an) {
  seite.nurLesen = Boolean(an);
  $('mahn-einst-oeffnen').textContent = an ? 'Ansehen' : 'Einstellen';
}
