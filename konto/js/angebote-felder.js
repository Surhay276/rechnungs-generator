// Phase F (TP19): reine Logik ohne DOM und ohne fetch für Angebote, wiederkehrende Rechnungen und die Prüf-Ampel.
// Läuft im Browser (konto/js/angebote.js, serien.js, bruecke-plus.js) und in Node (Tests).
//
// HIER und nur hier steht, wie die Felder der Server-API heißen (Vertrag: server/plus/README.md).
// Weicht der Server ab, reicht es, ROUTEN und die map…/…ZuBody-Funktionen unten anzupassen.

// ---------- Routen ----------
const e = encodeURIComponent;
export const ROUTEN = Object.freeze({
  ich: '/api/konto/ich',
  angebote: '/api/angebote',
  angebot: (id) => `/api/angebote/${e(id)}`,
  angebotStatus: (id) => `/api/angebote/${e(id)}/status`,
  angebotPdf: (id) => `/api/angebote/${e(id)}/pdf`,
  angebotVersand: (id) => `/api/angebote/${e(id)}/versand`,
  angebotVersandVorlage: (id) => `/api/angebote/${e(id)}/versand-vorlage`,
  angebotUmwandeln: (id) => `/api/angebote/${e(id)}/umwandeln`,
  serien: '/api/serien',
  serie: (id) => `/api/serien/${e(id)}`,
  serieJetzt: (id) => `/api/serien/${e(id)}/jetzt`,
  ampel: '/api/ampel',
  // Editor: Rechnung bzw. Angebot öffnen (wertet die Cloud-Brücke aus)
  editorRechnung: (id) => `/?rechnung=${e(id)}`,
  // Nach „Zur Rechnung machen“: die Brücke zeigt im Editor kurz, woher Rechnung und Nummer kommen
  editorRechnungAusAngebot: (id) => `/?rechnung=${e(id)}&aus=angebot`,
  editorAngebot: (id) => `/?angebot=${e(id)}`,
  seiteAngebote: '/konto/angebote.html',
  seiteSerien: '/konto/serien.html',
  seiteUebersicht: '/konto/',
});

export const PREISE_URL = '/konto/abo.html';

/** Erster vorhandener Wert unter mehreren möglichen Namen. */
function feld(obj, ...namen) {
  for (const n of namen) if (obj?.[n] != null && obj[n] !== '') return obj[n];
  return null;
}

const text = (w) => (w == null ? '' : String(w));
const ganzzahl = (w) => {
  if (typeof w === 'number' && Number.isInteger(w)) return w;
  if (typeof w === 'string' && /^-?\d+$/.test(w.trim())) return Number(w.trim());
  return null;
};
/** Nur das Datum (YYYY-MM-DD) aus einem Datums- oder Zeittext. */
const nurDatum = (w) => /^(\d{4}-\d{2}-\d{2})/.exec(text(w))?.[1] ?? '';

/** Antwort als Liste: direkt ein Array oder unter einem der Schlüssel. */
export function alsListe(daten, ...schluessel) {
  if (Array.isArray(daten)) return daten;
  for (const s of schluessel) if (Array.isArray(daten?.[s])) return daten[s];
  return [];
}

// ---------- Datum ----------
const berlinTag = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Heutiger Kalendertag in Berlin als YYYY-MM-DD. */
export const heuteBerlin = (jetzt = new Date()) => berlinTag.format(jetzt);

/** YYYY-MM-DD plus n Monate (Monatsende bleibt erhalten: 31.01. + 1 Monat = 28./29.02.). */
export function plusMonate(datum, n) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(datum));
  if (!m) return '';
  const j = Number(m[1]);
  const mo = Number(m[2]) - 1 + n;
  const zielJahr = j + Math.floor(mo / 12);
  const zielMonat = ((mo % 12) + 12) % 12;
  const letzter = new Date(Date.UTC(zielJahr, zielMonat + 1, 0)).getUTCDate();
  const tag = Math.min(Number(m[3]), letzter);
  return `${String(zielJahr).padStart(4, '0')}-${String(zielMonat + 1).padStart(2, '0')}-${String(tag).padStart(2, '0')}`;
}

// ---------- Angebote ----------
export const ANGEBOT_STATUS = Object.freeze({
  entwurf: 'Entwurf',
  gesendet: 'Gesendet',
  angenommen: 'Angenommen',
  abgelehnt: 'Abgelehnt',
  umgewandelt: 'Zur Rechnung gemacht',
  abgelaufen: 'Abgelaufen',
});

/** Zeile aus GET /api/angebote in die Form der Oberfläche. */
export function mapAngebot(z) {
  const status = text(feld(z, 'status')).toLowerCase();
  return {
    id: text(feld(z, 'clientId', 'id')),
    nummer: text(feld(z, 'number', 'nummer')),
    status: Object.hasOwn(ANGEBOT_STATUS, status) && status !== 'abgelaufen' ? status : 'entwurf',
    datum: nurDatum(feld(z, 'issueDate', 'datum', 'date')),
    gueltigBis: nurDatum(feld(z, 'validUntil', 'gueltigBis')),
    kunde: text(feld(z, 'customerName', 'kunde')),
    email: text(feld(z, 'customerEmail', 'email')),
    bruttoCent: ganzzahl(feld(z, 'totalGrossCents', 'bruttoCents')),
    waehrung: text(feld(z, 'currency', 'waehrung')) || 'EUR',
    rechnungId: feld(z, 'invoiceClientId', 'rechnungId') == null ? null : text(feld(z, 'invoiceClientId', 'rechnungId')),
    version: feld(z, 'version'),
    geaendert: text(feld(z, 'updatedAt', 'geaendert')),
  };
}

/** GET /api/angebote → sortierte Liste (neueste zuerst). */
export function mapAngebotsListe(antwort) {
  return alsListe(antwort, 'angebote').map(mapAngebot).filter((a) => a.id)
    .sort((a, b) => b.datum.localeCompare(a.datum) || b.geaendert.localeCompare(a.geaendert)
      || b.nummer.localeCompare(a.nummer, 'de', { numeric: true }));
}

/**
 * Abgelaufen: Gültigkeit vorbei und weder angenommen, umgewandelt noch abgelehnt.
 * (Abgelehnt bleibt abgelehnt: das sagt mehr als „abgelaufen“.)
 */
export function istAbgelaufen(a, heute = heuteBerlin()) {
  if (!a?.gueltigBis) return false;
  if (['angenommen', 'umgewandelt', 'abgelehnt'].includes(a.status)) return false;
  return a.gueltigBis < heute;
}

/** Status zur Anzeige: { schluessel, text }. */
export function angebotAnzeige(a, heute = heuteBerlin()) {
  const schluessel = istAbgelaufen(a, heute) ? 'abgelaufen' : a.status;
  return { schluessel, text: ANGEBOT_STATUS[schluessel] ?? ANGEBOT_STATUS.entwurf };
}

/** GET /api/angebote/:id → { clientId, data, version, status } (data = Rechnungsdaten wie im Editor). */
export function mapAngebotDetail(antwort, id = null) {
  const data = feld(antwort, 'data', 'daten');
  return {
    clientId: text(feld(antwort, 'clientId', 'id') ?? id),
    data: data && typeof data === 'object' ? data : null,
    version: feld(antwort, 'version'),
    status: text(feld(antwort, 'status')) || 'entwurf',
  };
}

/** Antwort von PUT /api/angebote/:id: neue Version. */
export const versionAus = (antwort) => feld(antwort, 'version');

/**
 * Welche Aktionen passen zum Status? sichtbar = höchstens zwei Knöpfe direkt am Angebot
 * (der nächste sinnvolle Schritt), alles andere steht im Menü.
 */
export function angebotAktionen(a, heute = heuteBerlin()) {
  const umgewandelt = a.status === 'umgewandelt';
  const s = angebotAnzeige(a, heute).schluessel;
  const sichtbar = umgewandelt ? (a.rechnungId ? ['rechnungOeffnen'] : [])
    : s === 'angenommen' ? ['umwandeln', 'oeffnen']
      : s === 'entwurf' ? ['oeffnen', 'senden']
        : s === 'gesendet' ? ['oeffnen', 'umwandeln']
          : ['oeffnen'];
  return {
    sichtbar,
    oeffnen: !umgewandelt,
    rechnungOeffnen: umgewandelt && Boolean(a.rechnungId),
    umwandeln: !umgewandelt && a.status !== 'abgelehnt',
    senden: !umgewandelt,
    angenommen: !umgewandelt && a.status !== 'angenommen',
    abgelehnt: !umgewandelt && a.status !== 'abgelehnt',
    loeschen: !umgewandelt,
  };
}

/** Kurze Zusammenfassung über der Liste, z. B. „2 offen · 1 angenommen“. */
export function angebotZusammenfassung(liste, heute = heuteBerlin()) {
  const z = { offen: 0, angenommen: 0, abgelaufen: 0 };
  for (const a of liste) {
    const s = angebotAnzeige(a, heute).schluessel;
    if (s === 'entwurf' || s === 'gesendet') z.offen++;
    else if (s === 'angenommen') z.angenommen++;
    else if (s === 'abgelaufen') z.abgelaufen++;
  }
  const teile = [];
  if (z.offen) teile.push(`${z.offen} offen`);
  if (z.angenommen) teile.push(`${z.angenommen} angenommen`);
  if (z.abgelaufen) teile.push(`${z.abgelaufen} abgelaufen`);
  return teile.join(' · ');
}

/** Body für POST /api/angebote/:id/versand. */
export function versandZuBody({ an, betreff, nachricht, kopieAnMich }) {
  const body = { an: text(an).trim() };
  if (text(betreff).trim()) body.betreff = text(betreff).trim();
  if (text(nachricht).trim()) body.nachricht = text(nachricht);
  if (kopieAnMich) body.kopieAnMich = true;
  return body;
}

/** Antwort von POST …/umwandeln oder 409 already_converted: id der Rechnung. */
export const rechnungIdAus = (daten) => {
  const id = feld(daten, 'invoiceClientId', 'rechnungId', 'clientId');
  return id == null ? null : text(id);
};

/** Vorschlag für eine Angebotsnummer: AN-<Jahr>-<laufend>, nach den vorhandenen Nummern. */
export function naechsteAngebotsnummer(nummern, jahr) {
  const praefix = `AN-${jahr}-`;
  let max = 0;
  for (const n of nummern ?? []) {
    const t = text(n);
    if (!t.startsWith(praefix)) continue;
    const zahl = ganzzahl(t.slice(praefix.length));
    if (zahl != null && zahl > max) max = zahl;
  }
  return `${praefix}${String(max + 1).padStart(3, '0')}`;
}

/**
 * Daten der Rechnung aus dem Editor als neues Angebot: Entwurf, nicht festgeschrieben, neue id und Nummer.
 * Verändert die Eingabe nicht.
 */
export function alsAngebotDaten(inv, { id, nummer, jetzt = Date.now() }) {
  const { snapshot, lockedAt, ...rest } = structuredClone(inv ?? {});
  return { ...rest, id, number: nummer, kind: 'invoice', status: 'entwurf', prepayments: [], updatedAt: jetzt };
}

// ---------- Wiederkehrende Rechnungen ----------
export const INTERVALLE = Object.freeze({ monat: 'Monatlich', quartal: 'Vierteljährlich', jahr: 'Jährlich' });
export const INTERVALL_MONATE = Object.freeze({ monat: 1, quartal: 3, jahr: 12 });
// text: Auswahl im Dialog, tipp: ein kurzer Satz dazu, kurz: Teil der Zeile in der Liste
export const MODI = Object.freeze({
  entwurf: {
    text: 'Als Entwurf anlegen',
    tipp: 'Du prüfst die Rechnung und schließt sie selbst ab.',
    kurz: 'als Entwurf',
  },
  abschliessen: {
    text: 'Automatisch abschließen',
    tipp: 'Wird abgeschlossen. Senden machst du selbst.',
    kurz: 'wird abgeschlossen',
  },
  senden: {
    text: 'Abschließen und per E-Mail senden',
    tipp: 'Wird abgeschlossen und mit PDF an den Empfänger gesendet.',
    kurz: 'wird gesendet',
  },
});
export const PLATZHALTER_TIPP = 'Schreib {monat}, {jahr} oder {zeitraum} in eine Position. Saldwell setzt bei jeder Rechnung den passenden Wert ein.';

/** Zeile aus GET /api/serien in die Form der Oberfläche. */
export function mapSerie(z) {
  const intervall = text(feld(z, 'intervall', 'interval'));
  const modus = text(feld(z, 'modus', 'mode'));
  const aktiv = feld(z, 'aktiv', 'active');
  return {
    id: text(feld(z, 'id')),
    name: text(feld(z, 'name')),
    kunde: text(feld(z, 'customerName', 'kunde')),
    intervall: Object.hasOwn(INTERVALLE, intervall) ? intervall : 'monat',
    anzahl: ganzzahl(feld(z, 'anzahl')) ?? 1,
    naechstesDatum: nurDatum(feld(z, 'naechstesDatum', 'nextDate')),
    endDatum: nurDatum(feld(z, 'endDatum', 'endDate')),
    modus: Object.hasOwn(MODI, modus) ? modus : 'entwurf',
    empfaenger: text(feld(z, 'empfaenger', 'recipient')),
    aktiv: aktiv == null ? true : aktiv === true || aktiv === 1 || aktiv === '1',
    anzahlLaeufe: ganzzahl(feld(z, 'runCount', 'anzahlLaeufe')) ?? 0,
    letzterLauf: text(feld(z, 'lastRunAt', 'letzterLauf')),
    letzterFehler: text(feld(z, 'letzterFehler', 'lastError')),
    laeufe: alsListe(feld(z, 'laeufe', 'runs')).map((l) => ({
      datum: nurDatum(feld(l, 'datum', 'date', 'runDate')),
      status: text(feld(l, 'status')),
      rechnungId: feld(l, 'invoiceClientId', 'rechnungId') == null ? null : text(feld(l, 'invoiceClientId', 'rechnungId')),
      fehler: text(feld(l, 'fehler', 'error')),
    })),
    version: feld(z, 'version'),
  };
}

/** GET /api/serien → Liste: aktive zuerst, dann nach nächstem Termin. */
export function mapSerienListe(antwort) {
  return alsListe(antwort, 'serien').map(mapSerie).filter((s) => s.id)
    .sort((a, b) => Number(b.aktiv) - Number(a.aktiv) || (a.naechstesDatum || '9999').localeCompare(b.naechstesDatum || '9999')
      || a.name.localeCompare(b.name, 'de'));
}

/**
 * Body für POST /api/serien bzw. PUT /api/serien/:id.
 * quelle: { vonRechnung } oder { data } (nur beim Anlegen); aktiv und version nur beim Ändern.
 */
export function serieZuBody(werte, { quelle = null, aktiv, version } = {}) {
  const body = {};
  if (quelle?.vonRechnung) body.vonRechnung = quelle.vonRechnung;
  else if (quelle?.data) body.data = quelle.data;
  body.name = text(werte.name).trim();
  body.intervall = Object.hasOwn(INTERVALLE, werte.intervall) ? werte.intervall : 'monat';
  if (ganzzahl(werte.anzahl) != null && ganzzahl(werte.anzahl) > 0) body.anzahl = ganzzahl(werte.anzahl);
  body.naechstesDatum = nurDatum(werte.naechstesDatum);
  body.endDatum = nurDatum(werte.endDatum) || null;
  body.modus = Object.hasOwn(MODI, werte.modus) ? werte.modus : 'entwurf';
  body.empfaenger = body.modus === 'senden' ? text(werte.empfaenger).trim() : null;
  if (aktiv !== undefined) body.aktiv = Boolean(aktiv);
  if (version !== undefined && version !== null) body.version = version;
  return body;
}

/** Eingaben einer Serie prüfen: { feld: meldung } (leer = alles gut). */
export function pruefeSerie(werte, heute = heuteBerlin()) {
  const f = {};
  if (!text(werte.name).trim()) f.name = 'Gib der Serie einen Namen.';
  const start = nurDatum(werte.naechstesDatum);
  if (!start) f.naechstesDatum = 'Wähl ein Datum.';
  else if (start < heute) f.naechstesDatum = 'Das Datum liegt in der Vergangenheit.';
  const ende = nurDatum(werte.endDatum);
  if (ende && start && ende < start) f.endDatum = 'Das Ende liegt vor dem nächsten Termin.';
  if (werte.modus === 'senden' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text(werte.empfaenger).trim())) {
    f.empfaenger = 'Gib eine E-Mail-Adresse ein.';
  }
  return f;
}

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

/**
 * Werte der Platzhalter für einen Termin: {monat} = Monat des Termins, {jahr} = Jahr,
 * {zeitraum} = Leistungszeitraum, der mit dem Termin beginnt (Monat, Quartal oder Jahr).
 */
export function platzhalterWerte(datum, intervall = 'monat') {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(text(datum));
  if (!m) return null;
  const jahr = m[1];
  const monat = Number(m[2]) - 1;
  let zeitraum = `${MONATE[monat]} ${jahr}`;
  if (intervall === 'quartal') {
    const bis = plusMonate(`${jahr}-${m[2]}-01`, 2);
    const bisMonat = Number(bis.slice(5, 7)) - 1;
    const bisJahr = bis.slice(0, 4);
    zeitraum = bisJahr === jahr ? `${MONATE[monat]} bis ${MONATE[bisMonat]} ${jahr}` : `${MONATE[monat]} ${jahr} bis ${MONATE[bisMonat]} ${bisJahr}`;
  } else if (intervall === 'jahr') {
    zeitraum = monat === 0 ? jahr : `${MONATE[monat]} ${jahr} bis ${MONATE[(monat + 11) % 12]} ${Number(jahr) + 1}`;
  }
  return { monat: MONATE[monat], jahr, zeitraum };
}

/** Ersetzt {monat}, {jahr}, {zeitraum} in einem Text (unbekannte Platzhalter bleiben stehen). */
export function ersetzePlatzhalter(vorlage, werte) {
  if (!werte) return text(vorlage);
  return text(vorlage).replace(/\{(monat|jahr|zeitraum)\}/gi, (_, n) => werte[n.toLowerCase()]);
}

/** Kurze Vorschau für die Oberfläche: „{monat} wird Januar, {jahr} wird 2027, {zeitraum} wird Januar 2027“. */
export function platzhalterVorschau(datum, intervall) {
  const w = platzhalterWerte(datum, intervall);
  if (!w) return '';
  return `Am ${datum.slice(8, 10)}.${datum.slice(5, 7)}.${datum.slice(0, 4)} wird {monat} zu ${w.monat}, {jahr} zu ${w.jahr} und {zeitraum} zu ${w.zeitraum}.`;
}

/** Kommen in den Positionen Platzhalter vor? */
export const hatPlatzhalter = (data) => (data?.items ?? []).some((i) => /\{(monat|jahr|zeitraum)\}/i.test(`${i?.description ?? ''} ${i?.details ?? ''}`));

/** Eine Zeile zur Serie in der Liste: „Monatlich · nächste am 01.01.2027 · wird gesendet an a@b.de“ (Teile einzeln). */
export function serieZeile(s, datumText = (d) => d) {
  const teile = [INTERVALLE[s.intervall] ?? INTERVALLE.monat];
  if (s.aktiv && s.naechstesDatum) teile.push(`nächste am ${datumText(s.naechstesDatum)}`);
  if (s.endDatum) teile.push(`endet am ${datumText(s.endDatum)}`);
  const modus = MODI[s.modus] ?? MODI.entwurf;
  teile.push(s.modus === 'senden' && s.empfaenger ? `${modus.kurz} an ${s.empfaenger}` : modus.kurz);
  return teile;
}

/** Lauf-Status zur Anzeige. */
export function laufText(l) {
  if (l.fehler || l.status === 'fehler') return 'Hat nicht geklappt';
  return { entwurf: 'Entwurf angelegt', abgeschlossen: 'Abgeschlossen', erstellt: 'Abgeschlossen', gesendet: 'Gesendet', ok: 'Erstellt' }[l.status] ?? 'Erstellt';
}

// ---------- Prüf-Ampel ----------
export const AMPEL_TEXT = Object.freeze({ gruen: 'Alles gut', gelb: 'Hinweise', rot: 'Pflichtangaben fehlen', leer: 'Noch leer', fehler: 'Prüfung gerade nicht möglich' });

/** Antwort von POST /api/ampel in die Form der Oberfläche. */
export function mapAmpel(antwort) {
  const stufe = ['gruen', 'gelb', 'rot'].includes(antwort?.stufe) ? antwort.stufe : 'gelb';
  const punkte = alsListe(antwort?.punkte).map((p) => ({
    stufe: p?.stufe === 'rot' ? 'rot' : 'gelb',
    feld: text(feld(p, 'feld', 'field')),
    titel: text(feld(p, 'titel', 'title')),
    erklaerung: text(feld(p, 'erklaerung', 'erklärung', 'text')),
    regel: feld(p, 'regel', 'rule') == null ? '' : text(feld(p, 'regel', 'rule')),
  })).sort((a, b) => (a.stufe === b.stufe ? 0 : a.stufe === 'rot' ? -1 : 1));
  return { stufe, titel: text(antwort?.titel) || AMPEL_TEXT[stufe], punkte };
}

/** Body für POST /api/ampel. */
export const ampelZuBody = (data, settings) => (settings ? { data, settings } : { data });

/**
 * Wohin springt ein Ampel-Punkt im Editor? punkt.feld ist ein Pfad wie 'customer.email', 'items.0.unitPrice',
 * 'items[0].unitPrice' oder 'company.vatId' (Firmendaten stehen in den Einstellungen).
 */
export function feldZiel(pfad) {
  const p = text(pfad).trim().replace(/\[(\d+)\]/g, '.$1').replace(/^\.+/, '');
  if (!p) return null;
  if (/^(company|settings)\./.test(p) || p === 'kleinunternehmer') {
    return { art: 'einstellungen', pfad: p.replace(/^settings\./, '') };
  }
  const pos = /^items\.(\d+)(?:\.([A-Za-z]+))?/.exec(p);
  if (pos) return { art: 'position', index: Number(pos[1]), schluessel: pos[2] ?? 'description' };
  if (p === 'items') return { art: 'anker', selektor: '#add-item' };
  return { art: 'feld', pfad: p };
}

// ---------- Fehler ----------
/** 402 plan_required (oder Tarifgrenze): { text, url } für den ruhigen Hinweis, sonst null. */
export function planHinweis(err) {
  if (err?.status !== 402) return null;
  const roh = typeof err.daten?.upgradeUrl === 'string' ? err.daten.upgradeUrl : '';
  const url = /^\/konto\/abo\.html(\?plan=(plus|pro))?$/.test(roh) || roh.startsWith('https://') ? roh : PREISE_URL;
  const plan = err.daten?.noetig === 'pro' ? 'Pro' : 'Plus';
  return { text: `Das geht mit Saldwell ${plan}.`, url, plan };
}

/** Meldung für einen Fehler, ohne Technik. */
export function fehlerText(err, standard = 'Das hat nicht geklappt. Bitte versuch es gleich noch einmal.') {
  if (!err) return standard;
  if (err.status === 0) return 'Keine Verbindung. Prüf dein Internet und versuch es noch einmal.';
  if (err.status === 402) return planHinweis(err).text;
  if (err.status === 403 && err.code === 'read_only') return 'Als Steuerberater siehst du hier alles, änderst aber nichts.';
  if (err.status === 404) return 'Das gibt es nicht mehr. Lade die Seite neu.';
  if (err.status === 409 && err.code === 'conflict') return 'Inzwischen hat sich etwas geändert. Lade die Seite neu und versuch es noch einmal.';
  if (err.status === 429) return 'Kurz durchatmen: zu viele Anfragen. Versuch es in einer Minute noch einmal.';
  if (err.status > 0 && err.status < 500 && err.message && !/^Fehler \d+$/.test(err.message)) return err.message;
  return standard;
}
