// Konto-Seite „Export für den Steuerberater“ (konto/export.html): Zeitraum wählen, Vorschau,
// DATEV-Export laden, DATEV-Daten (Dialog) und letzte Exporte (TP21).
// Ausgabe ins DOM nur über textContent (strenge CSP). Feldnamen der API: nur in export-logik.js.
// Rolle accountant: Vorschau und Export ja, Einstellungen nur lesen (schreibende Knöpfe mit data-schreibt).
import { api, ApiFehler } from './api.js';
import { geld, fehlerArt, fehlerText, upgradeUrl, heuteBerlin, nurLesen } from './rechnungen-logik.js';
import {
  PFADE, MONATE, zeitraumAus, zeitraumText, letzterMonat, quartalVon, jahreFuer, mapVorschau,
  mapEinstellungen, einstellungenKoerper, pruefeNummern, nurZiffern, mapExporte, dateiname, exportFehlerArt, datumText, datenKurz,
} from './export-logik.js';
import { tippsAktivieren } from './rechnungen-tipp.js';

import { zaehleHoch, einblendenFolge } from './bewegung.js';
import { ikon } from './ikonen.js';
import { zeigeFehler, versteckeFehler, freundlicherFehler, nurLesenHinweisAutomatisch } from './zustaende.js';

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

const zustand = { zeitraum: null, einstellungen: null, nurLesen: false, vorschauLauf: 0 };

function zurAnmeldung() {
  location.replace('/konto/anmelden.html?weiter=/konto/export.html');
}

let meldungZeit;
function melde(textInhalt) {
  const m = $('meldung');
  m.textContent = textInhalt;
  m.hidden = false;
  m.classList.remove('ist-weg');
  clearTimeout(meldungZeit);
  meldungZeit = setTimeout(() => {
    m.classList.add('ist-weg');
    meldungZeit = setTimeout(() => { m.hidden = true; m.textContent = ''; }, 250);
  }, 3600);
}

function zeigePlan(err) {
  $('plan-text').textContent = err?.message && /Saldwell/.test(err.message) ? err.message : 'Der DATEV-Export geht mit Saldwell Pro.';
  $('plan-link').href = upgradeUrl(err?.daten);
  $('plan').hidden = false;
}

// ---------- Zeitraum ----------
function fuelleAuswahl() {
  const heute = heuteBerlin();
  const vor = letzterMonat(heute);
  $('monat').replaceChildren(...MONATE.map((name, i) => el('option', { value: String(i + 1), text: name })));
  const jahre = jahreFuer(heute);
  if (!jahre.includes(vor.jahr)) jahre.push(vor.jahr);
  $('jahr').replaceChildren(...jahre.map((j) => el('option', { value: String(j), text: String(j) })));
  $('monat').value = String(vor.monat);
  $('quartal').value = String(quartalVon(vor.monat));
  $('jahr').value = String(vor.jahr);
  const start = zeitraumAus({ art: 'monat', jahr: vor.jahr, monat: vor.monat });
  $('von').value = start.von;
  $('bis').value = start.bis;
  $('von').max = heute;
  $('bis').max = heute;
}

const art = () => document.querySelector('input[name="art"]:checked')?.value ?? 'monat';

function zeigeFelder() {
  const a = art();
  $('feld-monat').hidden = a !== 'monat';
  $('feld-quartal').hidden = a !== 'quartal';
  $('feld-jahr').hidden = a === 'frei';
  $('feld-von').hidden = a !== 'frei';
  $('feld-bis').hidden = a !== 'frei';
}

let vorschauZeit;
function zeitraumGeaendert({ sofort = false } = {}) {
  zeigeFelder();
  const z = zeitraumAus({ art: art(), jahr: $('jahr').value, monat: $('monat').value, quartal: $('quartal').value, von: $('von').value, bis: $('bis').value });
  for (const id of ['von', 'bis']) $(id).removeAttribute('aria-invalid');
  const knopf = $('export-laden');
  if (!z.ok) {
    zustand.zeitraum = null;
    $('spanne').textContent = z.fehler;
    if (art() === 'frei') for (const id of ['von', 'bis']) if (!$(id).value || z.fehler.includes('Enddatum')) $(id).setAttribute('aria-invalid', 'true');
    knopf.setAttribute('aria-disabled', 'true');
    knopf.removeAttribute('href');
    zeigeVorschauLeer();
    return;
  }
  zustand.zeitraum = { von: z.von, bis: z.bis };
  $('spanne').textContent = zeitraumText(z);
  knopf.removeAttribute('aria-disabled');
  knopf.href = PFADE.export(z.von, z.bis);
  clearTimeout(vorschauZeit);
  vorschauZeit = setTimeout(ladeVorschau, sofort ? 0 : 250);
}

// ---------- Vorschau ----------
function zeigeVorschauLeer(zeichen = '·') {
  for (const id of ['v-anzahl', 'v-brutto']) { $(id).textContent = zeichen; delete $(id).dataset.cent; }
  $('warnungen').hidden = true;
}

async function ladeVorschau() {
  const z = zustand.zeitraum;
  if (!z) return;
  const lauf = ++zustand.vorschauLauf;
  $('vorschau').setAttribute('aria-busy', 'true');
  versteckeFehler($('vorschau-fehler'));
  try {
    const v = mapVorschau(await api('GET', PFADE.vorschau(z.von, z.bis)));
    if (lauf !== zustand.vorschauLauf) return;
    $('plan').hidden = true;
    $('v-anzahl').textContent = String(v.anzahl);
    // Beträge zählen weich auf den neuen Wert (bei reduzierter Bewegung sofort)
    zaehleHoch($('v-brutto'), v.brutto, geld);
    $('warnungen').replaceChildren(...v.warnungen.map((w) => el('li', { klasse: 'x-warnung' }, [
      ikon('info', 'k-ikon x-warnung-zeichen'),
      el('span', { text: w }),
    ])));
    $('warnungen').hidden = v.warnungen.length === 0;
  } catch (err) {
    if (lauf !== zustand.vorschauLauf) return;
    const a = fehlerArt(err);
    if (a === 'abgemeldet') { zurAnmeldung(); return; }
    zeigeVorschauLeer();
    if (a === 'plan') { zeigePlan(err); return; }
    zeigeFehler($('vorschau-fehler'), { text: freundlicherFehler(err, 'Die Vorschau hat gerade nicht geklappt. Der Export geht trotzdem.'), nochmal: ladeVorschau });
  } finally {
    if (lauf === zustand.vorschauLauf) $('vorschau').removeAttribute('aria-busy');
  }
}

// ---------- Export laden ----------
/** Fehlen Berater- oder Mandantennummer: gleich den Dialog öffnen, das leere Feld im Fokus. */
function zuDenEinstellungen() {
  $('export-status').textContent = zustand.nurLesen
    ? 'Es fehlen Berater- und Mandantennummer. Dein Mandant trägt sie ein.'
    : 'Trag zuerst Berater- und Mandantennummer ein.';
  if (zustand.nurLesen) return;
  oeffneDaten();
  const leer = ['beraternummer', 'mandantennummer'].find((id) => !$(id).value.trim());
  if (leer) {
    $(leer).setAttribute('aria-invalid', 'true');
    $(leer).focus();
  }
}

async function ladeExport(e) {
  const knopf = $('export-laden');
  const z = zustand.zeitraum;
  if (!z) { e.preventDefault(); return; }
  if (zustand.einstellungen && !zustand.einstellungen.vollstaendig) { e.preventDefault(); zuDenEinstellungen(); return; }
  // Laden per fetch, damit ein Fehler (z. B. 422) als Hinweis erscheint und nicht als Datei
  if (typeof fetch !== 'function' || typeof URL.createObjectURL !== 'function') return;
  e.preventDefault();
  if (knopf.getAttribute('aria-busy') === 'true') return;
  knopf.setAttribute('aria-busy', 'true');
  $('export-status').textContent = 'Export wird erstellt …';
  try {
    const antwort = await fetch(PFADE.export(z.von, z.bis), { credentials: 'same-origin', cache: 'no-store' });
    if (!antwort.ok) {
      let daten = null;
      try { daten = await antwort.json(); } catch { daten = null; }
      throw new ApiFehler(daten?.error ?? `Fehler ${antwort.status}`, antwort.status, daten?.code ?? `http_${antwort.status}`, daten);
    }
    const blob = await antwort.blob();
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: dateiname(antwort.headers.get('Content-Disposition'), z), hidden: true });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    $('export-status').textContent = `Geladen: ${zeitraumText(z)}.`;
    ladeExporte();
  } catch (err) {
    const fa = exportFehlerArt(err);
    if (fa === 'abgemeldet') { zurAnmeldung(); return; }
    if (fa === 'einstellungen') { zuDenEinstellungen(); return; }
    if (fa === 'plan') { $('export-status').textContent = ''; zeigePlan(err); return; }
    $('export-status').textContent = err?.status === 0 || err instanceof TypeError ? fehlerText({ status: 0 }) : fehlerText(err);
  } finally {
    knopf.removeAttribute('aria-busy');
  }
}

// ---------- DATEV-Daten (Dialog) ----------
function fuelleFormular(e) {
  $('beraternummer').value = e.beraternummer;
  $('mandantennummer').value = e.mandantennummer;
  for (const r of document.querySelectorAll('input[name="kontenrahmen"]')) r.checked = r.value === e.kontenrahmen;
  for (const r of document.querySelectorAll('input[name="debitoren"]')) r.checked = r.value === e.debitoren;
  $('zahlungen').checked = e.zahlungen;
}

function zeigeEinstellungen(e) {
  zustand.einstellungen = e;
  $('ein-laden').hidden = true;
  $('ein-kurz').textContent = datenKurz(e);
  fuelleFormular(e);
  const nurL = zustand.nurLesen;
  for (const f of $('ein-form').querySelectorAll('input')) f.disabled = nurL;
  $('ein-lesen').hidden = !nurL;
  $('ein-oeffnen').disabled = false;
  $('ein-oeffnen').textContent = nurL ? 'Ansehen' : e.vollstaendig ? 'Ändern' : 'Eintragen';
}

function oeffneDaten() {
  if (zustand.einstellungen) fuelleFormular(zustand.einstellungen);
  $('ein-fehler').hidden = true;
  $('ein-status').textContent = '';
  for (const id of ['beraternummer', 'mandantennummer']) $(id).removeAttribute('aria-invalid');
  // Weitere Optionen nur offen, wenn dort schon etwas anders als üblich steht
  const e = zustand.einstellungen;
  $('ein-form').querySelector('.x-mehr').open = Boolean(e && (e.kontenrahmen !== 'SKR03' || e.debitoren !== 'sammelkonto' || e.zahlungen));
  if (!$('dlg-datev').open) $('dlg-datev').showModal();
}

async function ladeEinstellungen() {
  try {
    zeigeEinstellungen(mapEinstellungen(await api('GET', PFADE.einstellungen)));
  } catch (err) {
    const a = fehlerArt(err);
    if (a === 'abgemeldet') { zurAnmeldung(); return; }
    $('ein-laden').hidden = true;
    if (a === 'plan') { zeigePlan(err); $('einstellungen-karte').hidden = true; return; }
    $('einstellungen-karte').hidden = true;
    zeigeFehler($('ein-fehler-laden'), {
      text: freundlicherFehler(err, 'Die DATEV-Daten konnten gerade nicht geladen werden.'),
      nochmal: () => { versteckeFehler($('ein-fehler-laden')); $('einstellungen-karte').hidden = false; $('ein-laden').hidden = false; ladeEinstellungen(); },
    });
  }
}

async function speichereEinstellungen(e) {
  e.preventDefault();
  if (zustand.nurLesen) return;
  const f = $('ein-fehler');
  f.hidden = true;
  const werte = {
    beraternummer: $('beraternummer').value,
    mandantennummer: $('mandantennummer').value,
    kontenrahmen: document.querySelector('input[name="kontenrahmen"]:checked')?.value,
    debitoren: document.querySelector('input[name="debitoren"]:checked')?.value,
    zahlungen: $('zahlungen').checked,
  };
  const fehler = pruefeNummern(werte);
  for (const id of ['beraternummer', 'mandantennummer']) $(id).setAttribute('aria-invalid', fehler[id] ? 'true' : 'false');
  const erster = Object.keys(fehler)[0];
  if (erster) {
    f.textContent = fehler[erster];
    f.hidden = false;
    $(erster).focus();
    return;
  }
  const knopf = $('ein-knopf');
  knopf.disabled = true;
  knopf.setAttribute('aria-busy', 'true');
  $('ein-status').textContent = '';
  try {
    const antwort = await api('PUT', PFADE.einstellungen, einstellungenKoerper(zustand.einstellungen?.roh, werte));
    const neu = antwort ? mapEinstellungen(antwort) : mapEinstellungen(einstellungenKoerper(zustand.einstellungen?.roh, werte));
    zeigeEinstellungen(neu);
    $('dlg-datev').close();
    melde('Gespeichert.');
    if (neu.vollstaendig) $('export-status').textContent = '';
  } catch (err) {
    const a = fehlerArt(err);
    if (a === 'abgemeldet') { zurAnmeldung(); return; }
    if (a === 'plan') { zeigePlan(err); return; }
    f.textContent = freundlicherFehler(err, fehlerText(err));
    f.hidden = false;
  } finally {
    knopf.disabled = false;
    knopf.removeAttribute('aria-busy');
  }
}

// ---------- Letzte Exporte ----------
function zeitText(iso) {
  const d = new Date(String(iso ?? ''));
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
}

async function ladeExporte() {
  try {
    const liste = mapExporte(await api('GET', PFADE.exporte));
    $('exporte-laden').hidden = true;
    versteckeFehler($('exporte-fehler'));
    $('exporte-leer').hidden = liste.length > 0;
    $('exporte').replaceChildren(...liste.slice(0, 10).map((x) => el('li', { klasse: 'r-verlauf-eintrag' }, [
      el('span', { klasse: 'r-verlauf-haupt' }, [
        el('span', { klasse: 'r-verlauf-was', text: x.von && x.bis ? `${datumText(x.von)} bis ${datumText(x.bis)}` : 'Export' }),
        el('span', { klasse: 'k-klein', text: [`${x.anzahl} ${x.anzahl === 1 ? 'Rechnung' : 'Rechnungen'}`, zeitText(x.zeit) ? `am ${zeitText(x.zeit).slice(0, 10)}` : '', x.wer].filter(Boolean).join(' · ') }),
      ]),
      // Erneut laden als ruhiger Symbol-Knopf (Beschriftung für Screenreader und als Tooltip)
      x.von && x.bis ? el('a', { klasse: 'x-erneut', href: PFADE.export(x.von, x.bis), download: true, title: 'Erneut laden', 'aria-label': `Export ${datumText(x.von)} bis ${datumText(x.bis)} erneut laden` }, [ikon('download')]) : null,
    ])));
    einblendenFolge($('exporte'));
  } catch (err) {
    const a = fehlerArt(err);
    if (a === 'abgemeldet') { zurAnmeldung(); return; }
    $('exporte-laden').hidden = true;
    if (a === 'plan') {
      $('exporte-leer').hidden = false;
      $('exporte-leer').querySelector('.k-leer-text').textContent = 'Mit Saldwell Pro siehst du hier deine Exporte.';
      return;
    }
    zeigeFehler($('exporte-fehler'), { text: freundlicherFehler(err, 'Die Liste konnte gerade nicht geladen werden.'), nochmal: ladeExporte });
  }
}

// ---------- Start ----------
for (const r of document.querySelectorAll('input[name="art"]')) r.addEventListener('change', () => zeitraumGeaendert({ sofort: true }));
for (const id of ['monat', 'quartal', 'jahr', 'von', 'bis']) $(id).addEventListener('change', () => zeitraumGeaendert());
$('export-laden').addEventListener('click', ladeExport);
$('ein-form').addEventListener('submit', speichereEinstellungen);
$('ein-oeffnen').addEventListener('click', oeffneDaten);
for (const knopf of document.querySelectorAll('#dlg-datev [data-schliessen]')) knopf.addEventListener('click', () => $('dlg-datev').close());
{
  // Klick auf den Hintergrund schließt (nur wenn er auch dort begann)
  let aussen = false;
  $('dlg-datev').addEventListener('pointerdown', (e) => { aussen = e.target === $('dlg-datev'); });
  $('dlg-datev').addEventListener('click', (e) => { if (aussen && e.target === $('dlg-datev')) $('dlg-datev').close(); aussen = false; });
}
for (const id of ['beraternummer', 'mandantennummer']) {
  $(id).addEventListener('input', () => {
    const sauber = nurZiffern($(id).value).replace(/\D/g, '');
    if (sauber !== $(id).value) $(id).value = sauber;
    $(id).removeAttribute('aria-invalid');
    $('ein-status').textContent = '';
  });
}

async function start() {
  tippsAktivieren();
  fuelleAuswahl();
  $('ein-oeffnen').disabled = true;
  let ich;
  try {
    ich = await api('GET', PFADE.ich);
  } catch (err) {
    if (fehlerArt(err) === 'abgemeldet') { zurAnmeldung(); return; }
    $('laden').hidden = true;
    zeigeFehler($('fehler'), { text: freundlicherFehler(err, 'Dein Konto konnte gerade nicht geladen werden.'), nochmal: () => location.reload() });
    return;
  }
  if (!ich?.user) { zurAnmeldung(); return; }
  $('email').textContent = ich.user.email ?? '';
  zustand.nurLesen = nurLesen(ich) || document.documentElement.dataset.rolle === 'accountant';
  nurLesenHinweisAutomatisch();
  $('laden').hidden = true;
  $('bereiche').hidden = false;
  $('inhalt').removeAttribute('aria-busy');
  zeitraumGeaendert({ sofort: true });
  await Promise.all([ladeEinstellungen(), ladeExporte()]);
}

start();
