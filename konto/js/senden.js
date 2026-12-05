// Seite „Rechnung senden“ (konto/senden.html?id=<clientId>&zurueck=<Pfad>): E-Mail mit Vorlage an den Kunden.
// Ersetzt den früheren Dialog der Rechnungsliste. Die Prüfung (Ampel) läuft still im Hintergrund und erscheint
// nur, wenn Pflichtangaben fehlen. Nach dem Senden geht es zurück, die Zielseite zeigt „Gesendet an …“.
// Ausgabe ins DOM nur über textContent (strenge CSP). Feldnamen der API: rechnungen-logik.js.
import { api } from './api.js';
import { zurAnmeldung as geheZurAnmeldung } from './anmelde-weg.js';
import {
  PFADE, mapZahlstatus, mapAmpel, ampelAusFehler, mapVorlage, versandKoerper, fehlerArt, fehlerText, upgradeUrl,
  geld, datumText, nurLesen,
} from './rechnungen-logik.js';
import { leseAdresse, pruefeFelder, anhangDateien, kopfZeile, merkeHinweis, FRISCH_WARTEN_MS, stornoEditorUrl } from './senden-logik.js';
import { infoKnopf, tippsAktivieren } from './rechnungen-tipp.js';
import { pdfFileName } from '../../shared/view.js';
import { ikon } from './ikonen.js';
import { markiere } from './formular.js';
import { zeigeFehler, freundlicherFehler, zeigeNurLesenHinweis, nurLesenHinweisAutomatisch } from './zustaende.js';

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

const adresse = leseAdresse(location.search);
const zustand = { r: null, ampel: null, nurLesen: false, sendet: false };

const sitzung = () => { try { return globalThis.sessionStorage ?? null; } catch { return null; } };
const zurAnmeldung = () => geheZurAnmeldung();
const warte = (ms) => new Promise((r) => { setTimeout(r, ms); });

for (const id of ['zurueck', 'abbrechen', 'nicht-da-link']) $(id).href = adresse.zurueck;

// ---------- Bausteine ----------
function zeigeFehlerText(textInhalt) {
  const f = $('senden-fehler');
  f.textContent = textInhalt ?? '';
  f.hidden = !textInhalt;
}

/** Plan-Hinweis (402) ruhig unter dem Formular. */
function zeigePlan(err) {
  const box = $('senden-plan');
  if (!err) { box.hidden = true; return; }
  $('senden-plan-text').textContent = err.message && /Saldwell/.test(err.message) ? err.message : 'Das geht mit Saldwell Plus.';
  $('senden-plan-link').href = upgradeUrl(err.daten);
  box.hidden = false;
}

function beschaeftigt(an) {
  const knopf = $('senden-knopf');
  knopf.disabled = an;
  if (an) knopf.setAttribute('aria-busy', 'true');
  else knopf.removeAttribute('aria-busy');
  $('senden-knopf-text').textContent = an ? 'Wird gesendet …' : 'Senden';
}

function zeigeNichtDa(titel, textInhalt, link) {
  $('laden').hidden = true;
  $('senden-form').hidden = true;
  $('nicht-da-titel').textContent = titel;
  $('nicht-da-text').textContent = textInhalt;
  if (link) { $('nicht-da-link').href = link.href; $('nicht-da-link').textContent = link.text; }
  $('nicht-da').hidden = false;
  $('inhalt').removeAttribute('aria-busy');
}

// ---------- Prüfung ----------
function zeigeAmpel(ampel) {
  zustand.ampel = ampel;
  const box = $('ampel');
  box.dataset.stufe = ampel ? ampel.stufe : 'laeuft';
  box.hidden = ampel?.stufe !== 'rot';
  if (!ampel) return;
  // Sichtbar ist die Box nur bei Rot: dann zählen nur die fehlenden Pflichtangaben
  const punkte = ampel.stufe === 'rot' ? ampel.punkte.filter((p) => p.stufe === 'rot') : ampel.punkte;
  const rot = punkte.filter((p) => p.stufe === 'rot').length;
  $('ampel-titel').textContent = ampel.stufe === 'rot' ? 'Senden geht noch nicht' : ampel.titel;
  $('ampel-unter').textContent = rot ? `${rot} ${rot === 1 ? 'Pflichtangabe fehlt' : 'Pflichtangaben fehlen'}` : '';
  const liste = $('ampel-punkte');
  liste.replaceChildren(...punkte.map((p) => {
    const tipp = [p.erklaerung, p.regel ? `Grundlage: ${p.regel}` : ''].filter(Boolean).join(' ');
    return el('li', { klasse: `r-punkt r-punkt--${p.stufe}` }, [
      el('span', { klasse: 'r-punkt-zeichen', 'aria-hidden': 'true' }),
      el('span', { klasse: 'k-nur-sr', text: p.stufe === 'rot' ? 'Muss: ' : 'Hinweis: ' }),
      el('span', { klasse: 'r-punkt-text', text: p.titel || p.feld }),
      tipp ? infoKnopf(p.titel || p.feld, tipp) : null,
    ]);
  }));
  liste.hidden = punkte.length === 0;
  const gesperrt = ampel.stufe === 'rot';
  $('ampel-sperre').hidden = !gesperrt;
  // Abgeschlossen und rot: der Weg ist Storno und eine neue Rechnung (startet den Storno im Editor)
  const storno = $('ampel-storno');
  if (storno) {
    storno.href = stornoEditorUrl(zustand.r?.clientId ?? adresse.id);
    storno.hidden = !gesperrt || zustand.nurLesen;
  }
  $('senden-felder').hidden = gesperrt;
  $('senden-knopf').hidden = gesperrt;
  $('senden-knopf').disabled = gesperrt;
  $('abbrechen').textContent = gesperrt ? 'Zurück' : 'Abbrechen';
  // Gesperrt: „Zurück“ wird zur einzigen Aktion (am Handy sonst eine leere Leiste)
  $('senden-form').classList.toggle('ist-gesperrt', gesperrt);
  $('abbrechen').toggleAttribute('data-hauptaktion', gesperrt);
}

// ---------- Anhang-Zeile ----------
const gewaehlterAnhang = () => document.querySelector('input[name="anhang"]:checked')?.value ?? 'pdf';

function zeigeAnhang() {
  const r = zustand.r;
  const nummer = r?.nummer || 'Rechnung';
  const dateien = anhangDateien(gewaehlterAnhang(), {
    pdfName: `${pdfFileName({ number: r?.nummer ?? '', customer: { name: r?.kunde ?? '' } })}.pdf`,
    xmlName: `${nummer}.xml`,
  });
  $('anhang-liste').replaceChildren(...dateien.map((d) => el('li', { klasse: 's-datei', title: d.art }, [
    ikon('file-text'),
    el('span', { klasse: 's-datei-name', text: d.name }),
    el('span', { klasse: 'k-nur-sr', text: `, ${d.art}` }),
  ])));
}

// ---------- Senden ----------
async function sendeAb(e) {
  e.preventDefault();
  const r = zustand.r;
  if (!r || zustand.sendet || zustand.ampel?.stufe === 'rot' || zustand.nurLesen) return;
  zeigeFehlerText('');
  zeigePlan(null);
  const an = $('senden-an');
  const betreff = $('senden-betreff');
  const pruefung = pruefeFelder({ an: an.value, betreff: betreff.value });
  // Jeder Fehler steht direkt unter seinem Feld (Untitled UI), der Kasten unten bleibt für Server-Fehler
  for (const [name, feld] of [['an', an], ['betreff', betreff]]) markiere(feld, Boolean(pruefung.texte[name]), pruefung.texte[name]);
  if (!pruefung.ok) {
    (pruefung.feld === 'an' ? an : betreff).focus();
    return;
  }
  const koerper = versandKoerper({
    an: an.value,
    kopieAnMich: $('senden-kopie').checked,
    betreff: betreff.value,
    nachricht: $('senden-nachricht').value,
    anhang: gewaehlterAnhang(),
  });
  zustand.sendet = true;
  beschaeftigt(true);
  try {
    await versendeMitWarten(r, koerper);
    merkeHinweis(sitzung(), `Gesendet an ${koerper.an}.`);
    location.assign(adresse.zurueck);
    return;
  } catch (err) {
    const art = fehlerArt(err);
    if (art === 'abgemeldet') { zurAnmeldung(); return; }
    if (art === 'ampel') {
      zeigeAmpel(ampelAusFehler(err.daten));
      $('ampel').scrollIntoView({ block: 'nearest' });
    } else if (art === 'plan') {
      zeigePlan(err);
    } else if (err?.code === 'invalid_recipient' || err?.code === 'invalid_subject') {
      const feld = err.code === 'invalid_recipient' ? an : betreff;
      markiere(feld, true, fehlerText(err));
      feld.focus();
    } else {
      zeigeFehlerText(fehlerText(err));
    }
  }
  zustand.sendet = false;
  beschaeftigt(false);
  if (zustand.ampel?.stufe === 'rot') $('senden-knopf').disabled = true;
}

/**
 * Direkt nach dem Abschluss im Editor kann die Cloud die Rechnung noch als Entwurf kennen (409 not_finalized,
 * der Abgleich läuft im Takt): dann kurz warten und noch einmal versuchen statt gleich einen Fehler zu zeigen.
 */
async function versendeMitWarten(r, koerper) {
  for (let i = 0; ; i += 1) {
    try {
      return await api('POST', PFADE.versand(r.clientId), koerper);
    } catch (err) {
      if (!(err?.status === 409 && err.code === 'not_finalized') || i >= FRISCH_WARTEN_MS.length) throw err;
      await warte(FRISCH_WARTEN_MS[i]);
    }
  }
}

/** Vorlage laden; nach frisch=1 (eben abgeschlossen) wartet die Seite kurz, bis die Cloud den Abschluss kennt. */
async function ladeVorlage() {
  const laden = () => api('GET', PFADE.vorlage(adresse.id));
  let ergebnis = await laden().then((value) => ({ status: 'fulfilled', value }), (reason) => ({ status: 'rejected', reason }));
  if (!adresse.frisch) return ergebnis;
  for (const ms of FRISCH_WARTEN_MS) {
    const nochNicht = ergebnis.status === 'fulfilled'
      ? ergebnis.value?.abgeschlossen === false
      : ergebnis.reason?.status === 404;
    if (!nochNicht) break;
    await warte(ms);
    ergebnis = await laden().then((value) => ({ status: 'fulfilled', value }), (reason) => ({ status: 'rejected', reason }));
  }
  return ergebnis;
}

// ---------- Nachrichtenvorlagen (optional, eigenes Modul) ----------
async function bindeVorlagen(firma) {
  const r = zustand.r;
  try {
    const m = await import('./nachrichtenvorlagen.js');
    m.bindeVorlagen($('s-vorlagen'), {
      betreff: $('senden-betreff'),
      nachricht: $('senden-nachricht'),
      werte: {
        nummer: r.nummer,
        kunde: r.kunde,
        betrag: r.bruttoCent ? geld(r.bruttoCent, r.waehrung) : '',
        faellig: r.faellig ? datumText(r.faellig) : '',
        firma: firma ?? '',
      },
    });
  } catch { /* ohne Vorlagen läuft die Seite normal */ }
}

// ---------- Start ----------
async function start() {
  tippsAktivieren();
  $('senden-form').addEventListener('submit', sendeAb);
  for (const id of ['senden-an', 'senden-betreff']) {
    $(id).addEventListener('input', () => { markiere($(id), false); zeigeFehlerText(''); });
  }
  // Enter in An oder Betreff springt weiter statt abzuschicken; Strg/Cmd + Enter sendet von überall
  $('senden-an').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('senden-betreff').focus(); } });
  $('senden-betreff').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('senden-nachricht').focus(); } });
  $('senden-form').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('senden-form').requestSubmit(); }
  });
  for (const radio of document.querySelectorAll('input[name="anhang"]')) radio.addEventListener('change', zeigeAnhang);

  if (!adresse.id) {
    zeigeNichtDa('Keine Rechnung gewählt', 'Wähl in der Liste die Rechnung, die du senden möchtest.');
    return;
  }

  const [ichE, listeE, vorlageE, ampelE] = await Promise.allSettled([
    api('GET', PFADE.ich),
    api('GET', PFADE.zahlstatus),
    ladeVorlage().then((e) => (e.status === 'fulfilled' ? e.value : Promise.reject(e.reason))),
    api('GET', PFADE.ampel(adresse.id)),
  ]);
  for (const e of [ichE, listeE, vorlageE, ampelE]) {
    if (e.status === 'rejected' && fehlerArt(e.reason) === 'abgemeldet') { zurAnmeldung(); return; }
  }
  if (ichE.status === 'rejected' || !ichE.value?.user) {
    if (ichE.status === 'fulfilled') { zurAnmeldung(); return; }
    $('laden').hidden = true;
    zeigeFehler($('fehler'), { text: freundlicherFehler(ichE.reason, 'Dein Konto konnte gerade nicht geladen werden.'), nochmal: () => location.reload() });
    return;
  }
  const ich = ichE.value;
  $('email').textContent = ich.user.email ?? '';
  zustand.nurLesen = nurLesen(ich) || document.documentElement.dataset.rolle === 'accountant';
  if (zustand.nurLesen) zeigeNurLesenHinweis(); else nurLesenHinweisAutomatisch();

  // Vorlage fehlt: Rechnung gibt es nicht (404) oder ein anderer Fehler
  if (vorlageE.status === 'rejected' && fehlerArt(vorlageE.reason) !== 'plan') {
    if (vorlageE.reason?.status === 404) {
      zeigeNichtDa('Rechnung nicht gefunden', 'Vielleicht wurde sie gelöscht oder gehört zu einer anderen Firma.');
    } else {
      $('laden').hidden = true;
      zeigeFehler($('fehler'), { text: freundlicherFehler(vorlageE.reason, 'Die Rechnung konnte gerade nicht geladen werden.'), nochmal: () => location.reload() });
    }
    return;
  }
  const roh = vorlageE.status === 'fulfilled' ? vorlageE.value : null;
  if (roh && roh.abgeschlossen === false) {
    zeigeNichtDa('Noch ein Entwurf', 'Schließ die Rechnung im Editor ab, dann kannst du sie senden.', { href: PFADE.editor(adresse.id), text: 'Rechnung öffnen' });
    return;
  }

  const ausListe = listeE.status === 'fulfilled' ? mapZahlstatus(listeE.value).rechnungen.find((x) => x.clientId === adresse.id) : null;
  zustand.r = ausListe ?? { clientId: adresse.id, nummer: '', kunde: '', bruttoCent: 0, waehrung: 'EUR', faellig: '', versendetAm: roh?.gesendetAm ?? '' };
  const r = zustand.r;
  const erneut = Boolean(r.versendetAm || roh?.gesendetAm);
  const titel = erneut ? 'Rechnung erneut senden' : 'Rechnung senden';
  $('titel').textContent = titel;
  document.title = `${titel} · Saldwell`;
  $('unter').textContent = ausListe ? [kopfZeile(r), r.bruttoCent ? geld(r.bruttoCent, r.waehrung) : ''].filter(Boolean).join(' · ') : '';

  if (roh) {
    const v = mapVorlage(roh);
    $('senden-an').value = v.an;
    $('senden-betreff').value = v.betreff;
    $('senden-nachricht').value = v.nachricht;
  } else {
    zeigePlan(vorlageE.reason);
  }
  zeigeAnhang();

  // Eben abgeschlossen: die erste Prüfung lief vielleicht noch gegen den Entwurf, also mit dem Stand danach
  const ampelStand = adresse.frisch && roh
    ? await api('GET', PFADE.ampel(adresse.id)).then((value) => ({ status: 'fulfilled', value }), (reason) => ({ status: 'rejected', reason }))
    : ampelE;
  if (ampelStand.status === 'fulfilled') {
    zeigeAmpel(mapAmpel(ampelStand.value));
  } else if (fehlerArt(ampelStand.reason) === 'plan') {
    zeigePlan(ampelStand.reason);
  }
  // Ohne Ampel trotzdem senden lassen: der Server prüft beim Senden noch einmal

  $('laden').hidden = true;
  $('senden-form').hidden = false;
  $('inhalt').removeAttribute('aria-busy');
  if (zustand.ampel?.stufe !== 'rot') {
    $('senden-knopf').disabled = false;
    // Fokus ins erste leere Pflichtfeld, sonst bleibt er oben (Handy: keine Tastatur ungefragt)
    if (!$('senden-an').value) $('senden-an').focus();
  }
  await bindeVorlagen(ich.company?.name);
}

start();
