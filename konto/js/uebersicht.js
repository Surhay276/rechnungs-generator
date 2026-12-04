// Konto-Übersicht: Nutzung im Monat, Rechnungen in der Cloud, Umzug (Sicherung, Kunden-CSV).
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { api, ApiFehler } from './api.js';
import { centZuText } from './sync-logik.js';

const $ = (id) => document.getElementById(id);

function el(tag, eigenschaften = {}, kinder = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(eigenschaften)) {
    if (k === 'text') e.textContent = v;
    else if (k === 'klasse') e.className = v;
    else e.setAttribute(k, v);
  }
  for (const kind of kinder) if (kind != null) e.append(kind);
  return e;
}

const datumFormat = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
/** 'YYYY-MM-DD' als TT.MM.JJJJ (ohne Zeitzonen-Verschiebung). */
function datum(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(text ?? ''));
  if (!m) return '';
  return datumFormat.format(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

const zahl = (n) => new Intl.NumberFormat('de-DE').format(n);

function zurAnmeldung() {
  location.replace('/konto/anmelden.html?weiter=/konto/');
}

function zeigeFehler(text) {
  const f = $('fehler');
  f.textContent = text;
  f.hidden = false;
}

// ---------- Kopf ----------
$('abmelden').addEventListener('click', async () => {
  $('abmelden').setAttribute('aria-busy', 'true');
  try { await api('POST', '/api/konto/abmelden'); } catch { /* trotzdem weiter */ }
  // Den gemerkten Cloud-Abgleich vergessen: der nächste Nutzer fängt neu an
  try { localStorage.removeItem('saldwell:cloud:v1'); localStorage.removeItem('saldwell-archiv-hochgeladen'); } catch { /* egal */ }
  location.replace('/konto/anmelden.html');
});

$('erneut-senden').addEventListener('click', async () => {
  const knopf = $('erneut-senden');
  const meldung = $('erneut-meldung');
  knopf.setAttribute('aria-busy', 'true');
  knopf.disabled = true;
  try {
    await api('POST', '/api/konto/bestaetigung-erneut');
    meldung.textContent = 'Wir haben dir eine neue Bestätigungsmail geschickt. Schau auch im Spam-Ordner nach.';
  } catch (err) {
    meldung.textContent = err instanceof ApiFehler && err.status === 429
      ? 'Du hast gerade erst eine Mail angefordert. Bitte warte ein paar Minuten.'
      : 'Das hat nicht geklappt. Bitte versuch es gleich noch einmal.';
    knopf.disabled = false;
  } finally {
    knopf.removeAttribute('aria-busy');
  }
});

// ---------- Nutzung ----------
// Tarife mit ihrer Monatsgrenze (wie server/daten/grenze.js) für Namen und Upgrade-Hinweis
const TARIFE = { free: { name: 'Free', grenze: 3 }, plus: { name: 'Plus', grenze: 200 }, pro: { name: 'Pro', grenze: 800 } };
const NAECHSTER = { free: 'plus', plus: 'pro' };
const PREISE_URL = 'https://saldwell.de/preise';

/** Anzeigename des Tarifs, leer bei unbekanntem Tarif. */
const planName = (plan) => TARIFE[plan]?.name ?? '';

/** Kurze Zeile zu Entwürfen und Kunden, null wenn die Angaben fehlen. */
function bestandText(n) {
  const teile = [];
  const e = n.entwuerfe;
  const k = n.kunden;
  if (Number.isInteger(e?.anzahl) && Number.isInteger(e?.grenze)) {
    teile.push(`${zahl(e.anzahl)} von ${zahl(e.grenze)} offenen Entwürfen`);
  }
  if (Number.isInteger(k?.anzahl) && Number.isInteger(k?.grenze)) {
    teile.push(`${zahl(k.anzahl)} von ${zahl(k.grenze)} Kunden`);
  }
  return teile.length ? `In der Cloud: ${teile.join(', ')}.` : null;
}

/** Upgrade-Kasten je Tarif; bei Pro ausgeblendet. */
function zeigeUpgrade(plan, erreicht) {
  const box = $('upgrade');
  const naechster = TARIFE[NAECHSTER[plan]];
  if (!naechster) { box.hidden = true; return; }
  const text = erreicht
    ? [el('strong', { text: 'Deine Rechnungen sind sicher.' }),
      ` Du hast dein Monatskontingent genutzt. Neue Rechnungen speichert der Editor weiter in deinem Browser. Mit ${naechster.name} landen bis zu ${zahl(naechster.grenze)} Rechnungen im Monat in der Cloud.`]
    : [el('strong', { text: 'Mehr Rechnungen im Monat?' }),
      ` Mit ${naechster.name} speicherst du bis zu ${zahl(naechster.grenze)} Rechnungen im Monat in der Cloud.`];
  box.replaceChildren(
    el('p', {}, text),
    el('a', { klasse: 'k-knopf k-knopf--klein', href: PREISE_URL, rel: 'noopener', target: '_blank', text: `${naechster.name} ansehen` }),
  );
  box.hidden = false;
}

function zeigeNutzung(n) {
  $('nutzung-karte').hidden = false;
  const plan = TARIFE[n.plan] ? n.plan : 'free';
  const name = TARIFE[plan].name;
  const grenze = Number.isInteger(n.grenze) ? n.grenze : TARIFE[plan].grenze;
  const erstellt = Number(n.erstellt) || 0;
  const balken = $('nutzung-balken');
  const genutzt = Math.min(erstellt, grenze);
  $('nutzung-text').textContent = `${zahl(erstellt)} von ${zahl(grenze)} Rechnungen diesen Monat`;
  balken.hidden = false;
  balken.setAttribute('aria-valuemax', String(grenze));
  balken.setAttribute('aria-valuenow', String(genutzt));
  // Breite in ganzen Prozent; Ganzzahl-Rechnung, kein Geld
  $('nutzung-fuellung').style.width = `${Math.round((genutzt * 100) / Math.max(grenze, 1))}%`;
  const erreicht = erstellt >= grenze;
  balken.classList.toggle('ist-voll', erreicht);
  const monat = /^(\d{4})-(\d{2})$/.exec(n.monat ?? '');
  const naechster = monat ? new Date(Number(monat[1]), Number(monat[2]), 1) : null;
  const ab = naechster ? ` Am ${datumFormat.format(naechster)} geht es wieder bei null los.` : '';
  let hinweis = erreicht
    ? `Plan ${name}.${ab}`
    : `Plan ${name}: noch ${zahl(grenze - erstellt)} in diesem Monat frei. Entwürfe zählen nicht mit.`;
  if (erreicht && plan === 'pro') hinweis += ' Wenn du mehr brauchst, schreib uns an kontakt@saldwell.com.';
  $('nutzung-hinweis').textContent = hinweis;
  // Entwürfe und Kunden dezent in einer eigenen Zeile unter dem Hinweis
  const bestand = bestandText(n);
  let zeile = $('nutzung-bestand');
  if (!zeile && bestand) {
    zeile = el('p', { klasse: 'k-klein', id: 'nutzung-bestand' });
    $('nutzung-hinweis').after(zeile);
  }
  if (zeile) { zeile.textContent = bestand ?? ''; zeile.hidden = !bestand; }
  zeigeUpgrade(plan, erreicht);
}

// ---------- Rechnungen ----------
function statusEtikett(status) {
  const erstellt = status === 'erstellt';
  return el('span', { klasse: `u-status ${erstellt ? 'u-status--erstellt' : 'u-status--entwurf'}`, text: erstellt ? 'Erstellt' : 'Entwurf' });
}

function zeigeRechnungen(liste) {
  $('rechnungen-karte').hidden = false;
  const zeilen = [...liste].sort((a, b) => String(b.issueDate ?? '').localeCompare(String(a.issueDate ?? ''))
    || String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
  $('rechnungen-anzahl').textContent = zeilen.length ? `${zahl(zeilen.length)} insgesamt` : '';
  $('rechnungen-leer').hidden = zeilen.length > 0;
  $('rechnungen-tabelle').hidden = zeilen.length === 0;
  $('rechnungen-liste').replaceChildren(...zeilen.map((r) => {
    const betrag = r.totalGrossCents == null ? '' : centZuText(r.totalGrossCents, r.currency || 'EUR');
    const link = el('a', { klasse: 'k-link u-oeffnen', href: `/?rechnung=${encodeURIComponent(r.clientId)}`, text: 'Im Editor öffnen', 'data-schreibt': '' });
    link.setAttribute('aria-label', `Rechnung ${r.number || 'ohne Nummer'} im Editor öffnen`);
    return el('tr', {}, [
      el('td', { klasse: r.number ? 'u-nummer' : 'u-nummer u-nummer--leer', 'data-label': 'Nummer', text: r.number || 'ohne Nummer' }),
      el('td', { klasse: 'u-kunde', 'data-label': 'Kunde', text: r.customerName || 'Kein Kunde' }),
      el('td', { 'data-label': 'Datum', text: datum(r.issueDate) }),
      el('td', { 'data-label': 'Status' }, [statusEtikett(r.status)]),
      el('td', { klasse: 'u-zahl', 'data-label': 'Betrag', text: betrag }),
      el('td', { klasse: 'u-aktion' }, [link]),
    ]);
  }));
}

async function ladeRechnungen() {
  try {
    const { rechnungen } = await api('GET', '/api/rechnungen');
    zeigeRechnungen(Array.isArray(rechnungen) ? rechnungen : []);
  } catch {
    $('rechnungen-karte').hidden = false;
    $('rechnungen-leer').hidden = false;
    $('rechnungen-leer').textContent = 'Die Rechnungen konnten gerade nicht geladen werden. Lade die Seite gleich noch einmal.';
  }
}

async function ladeNutzung() {
  try {
    zeigeNutzung(await api('GET', '/api/nutzung'));
  } catch { /* ohne Nutzung weiter */ }
}

// ---------- Umzug ----------
function meldungsBox(art, text) {
  return el('p', { klasse: `k-${art}`, text });
}

function zahlenListe(paare) {
  return el('dl', { klasse: 'u-zahlen' }, paare.flatMap(([titel, wert]) => [el('dt', { text: titel }), el('dd', { text: wert })]));
}

function fehlerListe(fehler) {
  if (!Array.isArray(fehler) || !fehler.length) return null;
  const teile = fehler.slice(0, 8).map((f) => el('li', { text: `${f.zeile ? `Zeile ${f.zeile}: ` : ''}${f.grund ?? f.text ?? 'nicht lesbar'}` }));
  const box = el('div', { klasse: 'u-fehlerliste' }, [
    el('p', { klasse: 'k-klein', text: `${zahl(fehler.length)} ${fehler.length === 1 ? 'Zeile wird' : 'Zeilen werden'} übersprungen:` }),
    el('ul', {}, teile),
  ]);
  return box;
}

function knopfReihe(bestaetigen, abbrechen) {
  return el('div', { klasse: 'k-aktionen' }, [bestaetigen, abbrechen]);
}

function knopf(text, klasse = 'k-knopf k-knopf--klein') {
  return el('button', { type: 'button', klasse, text });
}

/** Liest eine Datei als ArrayBuffer (Rohbytes, damit Windows-1252 erhalten bleibt). */
const leseRoh = (datei) => datei.arrayBuffer();

async function sendeCsv(roh, vorschau) {
  // Direkt mit fetch: Rohbytes als Blob, der Server erkennt UTF-8 oder Windows-1252 selbst
  let antwort;
  try {
    antwort = await fetch(`/api/import/kunden${vorschau ? '?vorschau=1' : ''}`, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'text/csv', Accept: 'application/json' },
      body: new Blob([roh], { type: 'text/csv' }),
    });
  } catch {
    throw new ApiFehler('Keine Verbindung zum Server.', 0, 'network');
  }
  const daten = await antwort.json().catch(() => null);
  if (!antwort.ok) throw new ApiFehler(daten?.error || `Fehler ${antwort.status}`, antwort.status, daten?.code || `http_${antwort.status}`, daten);
  return daten;
}

function fehlerText(err) {
  if (err instanceof ApiFehler) {
    if (err.status === 401) { zurAnmeldung(); return 'Bitte melde dich erneut an.'; }
    if (err.status === 0) return 'Keine Verbindung. Bitte prüf dein Internet und versuch es noch einmal.';
    if (err.status < 500 && err.message) return err.message;
  }
  return 'Das hat nicht geklappt. Bitte versuch es gleich noch einmal.';
}

function setzeBeschaeftigt(knoepfe, an) {
  for (const k of knoepfe) {
    k.disabled = an;
    if (an) k.setAttribute('aria-busy', 'true'); else k.removeAttribute('aria-busy');
  }
}

$('sicherung-datei').addEventListener('change', async (e) => {
  const datei = e.target.files?.[0];
  e.target.value = '';
  const ziel = $('sicherung-ergebnis');
  if (!datei) return;
  ziel.replaceChildren(el('p', { klasse: 'k-laden', text: `„${datei.name}“ wird geprüft …` }));
  let sicherung;
  try {
    sicherung = JSON.parse(await datei.text());
  } catch {
    ziel.replaceChildren(meldungsBox('fehler', 'Die Datei ist keine lesbare Sicherung. Wähle die JSON-Datei aus der Gratis-App.'));
    return;
  }
  try {
    const v = await api('POST', '/api/import/sicherung?vorschau=1', sicherung);
    const neu = (v.rechnungen?.neu ?? 0) + (v.kunden?.neu ?? 0);
    const ja = knopf(neu ? 'Jetzt übernehmen' : 'Nichts Neues');
    ja.disabled = !neu && v.einstellungen !== 'uebernommen';
    const nein = knopf('Abbrechen', 'k-knopf k-knopf--geist k-knopf--klein');
    nein.addEventListener('click', () => ziel.replaceChildren());
    ja.addEventListener('click', async () => {
      setzeBeschaeftigt([ja, nein], true);
      try {
        const r = await api('POST', '/api/import/sicherung', sicherung);
        ziel.replaceChildren(meldungsBox('erfolg',
          `Fertig. ${zahl(r.rechnungen?.neu ?? 0)} Rechnungen und ${zahl(r.kunden?.neu ?? 0)} Kunden sind jetzt in deinem Konto.`));
        ladeRechnungen();
        ladeNutzung();
      } catch (err) {
        setzeBeschaeftigt([ja, nein], false);
        ziel.append(meldungsBox('fehler', fehlerText(err)));
      }
    });
    ziel.replaceChildren(
      el('p', { klasse: 'k-text', text: 'Das kommt dazu:' }),
      zahlenListe([
        ['Rechnungen neu', `${zahl(v.rechnungen?.neu ?? 0)} (${zahl(v.rechnungen?.entwuerfe ?? 0)} Entwürfe, ${zahl(v.rechnungen?.erstellt ?? 0)} erstellt)`],
        ['Schon vorhanden', zahl(v.rechnungen?.vorhanden ?? 0)],
        ['Kunden neu', zahl(v.kunden?.neu ?? 0)],
        ['Einstellungen', v.einstellungen === 'uebernommen' ? 'werden übernommen' : 'deine bleiben'],
      ]),
      v.originaleUebersprungen ? el('p', { klasse: 'k-klein', text: `${zahl(v.originaleUebersprungen)} abgelegte PDF-Originale bleiben in deinem Browser.` }) : null,
      fehlerListe(v.fehler),
      knopfReihe(ja, nein),
    );
  } catch (err) {
    ziel.replaceChildren(meldungsBox('fehler', fehlerText(err)));
  }
});

const FORMAT_NAMEN = { sevdesk: 'sevdesk', lexware: 'Lexware', allgemein: 'allgemeine Tabelle' };

function kundenTabelle(kunden) {
  if (!Array.isArray(kunden) || !kunden.length) return null;
  return el('div', { klasse: 'u-tabelle-huelle' }, [
    el('table', { klasse: 'u-tabelle u-tabelle--klein' }, [
      el('thead', {}, [el('tr', {}, ['Name', 'Ort', 'E-Mail'].map((t) => el('th', { scope: 'col', text: t })))]),
      el('tbody', {}, kunden.slice(0, 20).map((k) => el('tr', {}, [
        el('td', { 'data-label': 'Name', text: k.name || '' }),
        el('td', { 'data-label': 'Ort', text: [k.zip, k.city].filter(Boolean).join(' ') }),
        el('td', { 'data-label': 'E-Mail', text: k.email || '' }),
      ]))),
    ]),
  ]);
}

$('csv-datei').addEventListener('change', async (e) => {
  const datei = e.target.files?.[0];
  e.target.value = '';
  const ziel = $('csv-ergebnis');
  if (!datei) return;
  ziel.replaceChildren(el('p', { klasse: 'k-laden', text: `„${datei.name}“ wird gelesen …` }));
  try {
    const roh = await leseRoh(datei);
    const v = await sendeCsv(roh, true);
    const ja = knopf(v.neu ? `${zahl(v.neu)} Kunden übernehmen` : 'Nichts Neues');
    ja.disabled = !v.neu;
    const nein = knopf('Abbrechen', 'k-knopf k-knopf--geist k-knopf--klein');
    nein.addEventListener('click', () => ziel.replaceChildren());
    ja.addEventListener('click', async () => {
      setzeBeschaeftigt([ja, nein], true);
      try {
        const r = await sendeCsv(roh, false);
        ziel.replaceChildren(meldungsBox('erfolg', `Fertig. ${zahl(r.neu ?? 0)} Kunden sind jetzt in deinem Konto und im Editor auswählbar.`));
      } catch (err) {
        setzeBeschaeftigt([ja, nein], false);
        ziel.append(meldungsBox('fehler', fehlerText(err)));
      }
    });
    ziel.replaceChildren(
      el('p', { klasse: 'k-text', text: `Erkannt: ${FORMAT_NAMEN[v.format] ?? 'Tabelle'}, ${zahl(v.zeilen ?? 0)} Zeilen. ${zahl(v.neu ?? 0)} neu, ${zahl(v.vorhanden ?? 0)} schon vorhanden.` }),
      kundenTabelle(v.kunden),
      fehlerListe(v.fehler),
      knopfReihe(ja, nein),
    );
  } catch (err) {
    ziel.replaceChildren(meldungsBox('fehler', fehlerText(err)));
  }
});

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
  $('email').textContent = ich.user?.email ?? '';
  $('firma').textContent = ich.company?.name || 'Deine Firma';
  $('plan').textContent = planName(ich.company?.plan);
  $('plan').hidden = !planName(ich.company?.plan);
  // Steuerberater: Export ist der Hauptweg (schreibende Knöpfe blendet konto.css über data-schreibt aus)
  if (ich.company?.role === 'accountant') $('export-link').classList.remove('k-knopf--zweit');
  $('laden').hidden = true;
  $('bereiche').hidden = false;
  $('inhalt').removeAttribute('aria-busy');

  if (!ich.user?.emailVerified) {
    $('bestaetigen').hidden = false;
    return;
  }
  try {
    const n = await api('GET', '/api/nutzung');
    zeigeNutzung(n);
  } catch (err) {
    if (err instanceof ApiFehler && err.code === 'email_unverified') { $('bestaetigen').hidden = false; return; }
  }
  $('umzug-karte').hidden = false;
  await ladeRechnungen();
}

start();
