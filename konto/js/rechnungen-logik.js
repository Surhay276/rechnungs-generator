// Reine Hilfsfunktionen für konto/rechnungen.html (ohne DOM, auch in Node testbar):
// API-Pfade, Mapping der API-Antworten, Geld (Cent) und Datum, Filter und Texte.
//
// Alle Feldzugriffe auf Antworten der Server-API stehen NUR hier (map…-Funktionen).
// Weicht der Server ab, wird nur dieser Teil angepasst; die Oberfläche nutzt die
// gemappten Objekte mit festen deutschen Feldnamen.

export const UPGRADE_URL_STANDARD = '/konto/abo.html';

// ---------- API-Pfade ----------
const id = (clientId) => encodeURIComponent(String(clientId ?? ''));
export const PFADE = Object.freeze({
  ich: '/api/konto/ich',
  zahlstatus: '/api/zahlstatus',
  zahlungen: (clientId) => `/api/zahlstatus/${id(clientId)}/zahlungen`,
  zahlung: (clientId, zahlungId) => `/api/zahlstatus/${id(clientId)}/zahlungen/${encodeURIComponent(String(zahlungId ?? ''))}`,
  bezahlt: (clientId) => `/api/zahlstatus/${id(clientId)}/bezahlt`,
  pausieren: (clientId) => `/api/zahlstatus/${id(clientId)}/erinnerungen`,
  erinnerung: (clientId) => `/api/zahlstatus/${id(clientId)}/erinnerung`,
  einstellungen: '/api/erinnerungen/einstellungen',
  ampel: (clientId) => `/api/ampel/rechnung/${id(clientId)}`,
  vorlage: (clientId) => `/api/versand/vorlage/${id(clientId)}`,
  versand: (clientId) => `/api/versand/rechnung/${id(clientId)}`,
  // Kein API-Pfad: die Rechnung im Editor öffnen (dort PDF und XML)
  editor: (clientId) => `/?rechnung=${id(clientId)}`,
  // Startet im Editor den vorhandenen Storno-Ablauf (cloud-bruecke.js, ?storno=)
  storno: (clientId) => `/?storno=${id(clientId)}`,
});

// ---------- kleine Helfer ----------
const text = (v) => (v == null ? '' : String(v));
/** Ganze Zahl (auch aus Text oder BigInt), sonst Ersatz. */
function ganz(v, ersatz = 0) {
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return Number(v.trim());
  return Number.isInteger(v) ? v : ersatz;
}
const ja = (v) => v === true || v === 1 || v === '1' || v === 'true';

// ---------- Mapping: Zahlstatus ----------
// storniert: eine abgeschlossene Stornorechnung verweist auf die Rechnung, nichts mehr zu zahlen
export const STATUS = Object.freeze(['offen', 'teilweise', 'bezahlt', 'ueberfaellig', 'storniert', 'keiner']);

/** Eine Rechnung aus GET /api/zahlstatus. */
export function mapRechnung(r) {
  const brutto = ganz(r?.totalGrossCents);
  const bezahlt = ganz(r?.paidCents);
  const offen = r?.offenCents != null ? ganz(r.offenCents) : Math.max(0, brutto - bezahlt);
  const status = STATUS.includes(r?.zahlstatus) ? r.zahlstatus : 'keiner';
  const e = r?.erinnerungen ?? {};
  return {
    clientId: text(r?.clientId),
    // Art der Rechnung (invoice, storno, …): Stornorechnungen lassen sich nicht noch einmal stornieren
    art: text(r?.kind) || 'invoice',
    nummer: text(r?.number),
    kunde: text(r?.customerName),
    datum: text(r?.issueDate),
    faellig: text(r?.dueDate),
    bruttoCent: brutto,
    bezahltCent: bezahlt,
    offenCent: offen,
    waehrung: text(r?.currency) || 'EUR',
    status,
    tageUeberfaellig: Math.max(0, ganz(r?.tageUeberfaellig)),
    erinnerungen: {
      anzahl: Math.max(0, ganz(e.anzahl)),
      letzte: e.letzte ? text(e.letzte) : '',
      naechste: e.naechste ? text(e.naechste) : '',
      pausiert: ja(e.pausiert),
    },
    versendetAm: r?.sentAt ? text(r.sentAt) : '',
    // Mahnungen (Pro): zuletzt verschickte Stufe 0 bis 3, automatische Mahnungen pausiert?
    mahnstufe: Math.min(3, Math.max(0, ganz(r?.mahnstufe ?? r?.dunningLevel))),
    mahnungPausiert: ja(r?.mahnungPausiert ?? r?.mahnungen?.pausiert ?? r?.dunningPaused),
  };
}

/** Summen je Währung: { EUR: cent } → [{ waehrung, cent }] (nur Beträge ungleich 0). */
function mapSummeJeWaehrung(obj) {
  if (!obj || typeof obj !== 'object') return [];
  return Object.entries(obj)
    .map(([waehrung, cent]) => ({ waehrung, cent: ganz(cent) }))
    .filter((s) => s.cent !== 0)
    .sort((a, b) => (a.waehrung === 'EUR' ? -1 : b.waehrung === 'EUR' ? 1 : a.waehrung.localeCompare(b.waehrung)));
}

/** Ganze Antwort von GET /api/zahlstatus. */
export function mapZahlstatus(antwort) {
  const liste = Array.isArray(antwort?.rechnungen) ? antwort.rechnungen : [];
  return {
    rechnungen: liste.map(mapRechnung),
    summen: {
      offen: mapSummeJeWaehrung(antwort?.summen?.offen),
      ueberfaellig: mapSummeJeWaehrung(antwort?.summen?.ueberfaellig),
    },
  };
}

/** GET /api/zahlstatus/:clientId/zahlungen. */
export function mapZahlungen(antwort) {
  const liste = (Array.isArray(antwort?.zahlungen) ? antwort.zahlungen : []).filter((z) => !z?.deletedAt);
  return liste.map((z) => ({ id: text(z?.id), cent: ganz(z?.betragCent), datum: text(z?.datum), notiz: text(z?.notiz) }))
    .sort((a, b) => b.datum.localeCompare(a.datum));
}

/** Körper für POST /api/zahlstatus/:clientId/zahlungen. */
export const zahlungKoerper = ({ cent, datum, notiz }) => {
  const k = { betragCent: cent, datum };
  if (notiz) k.notiz = notiz;
  return k;
};
/** Körper für POST /api/zahlstatus/:clientId/bezahlt. */
export const bezahltKoerper = (datum) => (datum ? { datum } : {});
/** Körper für PUT /api/zahlstatus/:clientId/erinnerungen. */
export const pausierenKoerper = (pausiert) => ({ pausiert: Boolean(pausiert) });

// ---------- Mapping: Einstellungen der Erinnerungen ----------
export const EINSTELLUNG_GRENZEN = Object.freeze({
  tageNachFaelligkeit: { min: 1, max: 90, standard: 7 },
  abstandTage: { min: 1, max: 60, standard: 7 },
  maxAnzahl: { min: 1, max: 10, standard: 3 },
});

const inGrenzen = (wert, { min, max, standard }) => {
  const n = ganz(wert, standard);
  return Math.min(max, Math.max(min, n));
};

/** GET|PUT /api/erinnerungen/einstellungen. Fehlt funktionen, gilt alles als erlaubt. */
export function mapEinstellungen(antwort) {
  const e = antwort?.erinnerungen ?? {};
  const f = antwort?.funktionen ?? {};
  const g = EINSTELLUNG_GRENZEN;
  return {
    aktiv: ja(e.aktiv),
    tageNachFaelligkeit: inGrenzen(e.tageNachFaelligkeit, g.tageNachFaelligkeit),
    abstandTage: inGrenzen(e.abstandTage, g.abstandTage),
    maxAnzahl: inGrenzen(e.maxAnzahl, g.maxAnzahl),
    kopieAnMich: ja(e.kopieAnMich),
    funktionen: {
      versand: f.versand !== false,
      zahlstatus: f.zahlstatus !== false,
      erinnerungen: f.erinnerungen !== false,
    },
  };
}

/** Körper für PUT /api/erinnerungen/einstellungen. */
export function einstellungenKoerper(e) {
  const g = EINSTELLUNG_GRENZEN;
  return {
    erinnerungen: {
      aktiv: Boolean(e.aktiv),
      tageNachFaelligkeit: inGrenzen(e.tageNachFaelligkeit, g.tageNachFaelligkeit),
      abstandTage: inGrenzen(e.abstandTage, g.abstandTage),
      maxAnzahl: inGrenzen(e.maxAnzahl, g.maxAnzahl),
      kopieAnMich: Boolean(e.kopieAnMich),
    },
  };
}

// ---------- Mapping: Prüf-Ampel ----------
const STUFEN = ['gruen', 'gelb', 'rot'];
const AMPEL_TITEL = { gruen: 'Alles bereit zum Senden', gelb: 'Bereit, mit Hinweisen', rot: 'Senden geht noch nicht' };

/** GET /api/ampel/rechnung/:clientId (oder das Ampel-Ergebnis aus einem 422). */
export function mapAmpel(antwort) {
  const punkte = (Array.isArray(antwort?.punkte) ? antwort.punkte : []).map((p) => ({
    stufe: p?.stufe === 'rot' ? 'rot' : 'gelb',
    feld: text(p?.feld),
    titel: text(p?.titel),
    erklaerung: text(p?.erklaerung),
    regel: p?.regel ? text(p.regel) : '',
  }));
  // Reihenfolge: zuerst rot, dann gelb
  punkte.sort((a, b) => (a.stufe === b.stufe ? 0 : a.stufe === 'rot' ? -1 : 1));
  let stufe = STUFEN.includes(antwort?.stufe) ? antwort.stufe : null;
  if (!stufe) stufe = punkte.some((p) => p.stufe === 'rot') ? 'rot' : punkte.length ? 'gelb' : 'gruen';
  return { stufe, titel: text(antwort?.titel) || AMPEL_TITEL[stufe], punkte };
}

/** Ampel aus dem Fehlerkörper von 422 ampel_rot: { ..., ampel } oder direkt { stufe, punkte }. */
export function ampelAusFehler(daten) {
  if (daten?.ampel && typeof daten.ampel === 'object') return mapAmpel(daten.ampel);
  if (daten && (daten.stufe || Array.isArray(daten.punkte))) return mapAmpel({ stufe: 'rot', ...daten, titel: daten.titel });
  return mapAmpel({ stufe: 'rot', punkte: [] });
}

// ---------- Mapping: Versand ----------
export const ANHAENGE = Object.freeze(['pdf', 'xml', 'beide']);

/** GET /api/versand/vorlage/:clientId. */
export const mapVorlage = (antwort) => ({
  an: text(antwort?.an),
  betreff: text(antwort?.betreff),
  nachricht: text(antwort?.nachricht),
});

/** Körper für POST /api/versand/rechnung/:clientId. */
export function versandKoerper({ an, kopieAnMich, betreff, nachricht, anhang }) {
  return {
    an: text(an).trim(),
    kopieAnMich: Boolean(kopieAnMich),
    betreff: text(betreff).trim(),
    nachricht: text(nachricht),
    anhang: ANHAENGE.includes(anhang) ? anhang : 'pdf',
  };
}

/** GET /api/versand/rechnung/:clientId → Verlauf, neueste zuerst. */
export function mapVerlauf(antwort) {
  // Server: { versand: [{ id, art, an, cc, betreff, ampel, status, fehler, automatisch, zeit }] }
  const liste = Array.isArray(antwort?.versand) ? antwort.versand : (Array.isArray(antwort?.verlauf) ? antwort.verlauf : []);
  const arten = ['erinnerung', 'mahnung'];
  return liste.map((v) => ({
    id: text(v?.id),
    art: arten.includes(v?.art ?? v?.kind) ? (v?.art ?? v?.kind) : 'rechnung',
    an: text(v?.an ?? v?.recipient),
    betreff: text(v?.betreff ?? v?.subject),
    ok: v?.status !== 'fehler',
    zeit: text(v?.zeit ?? v?.createdAt),
    automatisch: ja(v?.automatisch ?? v?.automatic),
  })).sort((a, b) => b.zeit.localeCompare(a.zeit));
}

// ---------- Mapping: Fehler ----------
/**
 * Fehler einer Anfrage (ApiFehler aus api.js) für die Oberfläche einordnen.
 * art: 'abgemeldet' | 'plan' | 'ampel' | 'mail' | 'netz' | 'sonst'
 */
export function fehlerArt(err) {
  const status = err?.status;
  const code = err?.code;
  if (status === 401) return 'abgemeldet';
  if (status === 402 || code === 'plan_required' || code === 'plan_limit') return 'plan';
  if (status === 422 && code === 'ampel_rot') return 'ampel';
  if (status === 502 || code === 'mail_failed') return 'mail';
  if (status === 0 || code === 'network') return 'netz';
  if (status === 403 && code === 'read_only') return 'nurLesen';
  if (status === 429) return 'zuViele';
  return 'sonst';
}

/** Link zum Upgrade aus dem Fehlerkörper (/konto/abo.html mit ?plan= oder https), sonst „Tarif und Abo“. */
export function upgradeUrl(daten) {
  const u = text(daten?.upgradeUrl);
  if (/^\/konto\/abo\.html(\?plan=(plus|pro))?$/.test(u)) return u;
  return /^https:\/\/[^\s/]+\.[^\s]+$/.test(u) ? u : UPGRADE_URL_STANDARD;
}

/** Kurzer Text für einen Fehler (ohne Plan und Ampel, die zeigt die Oberfläche eigens). */
export function fehlerText(err) {
  switch (fehlerArt(err)) {
    case 'mail': return 'Die E-Mail konnte gerade nicht verschickt werden. Versuch es gleich noch einmal.';
    case 'netz': return 'Keine Verbindung zum Server. Prüf deine Verbindung und versuch es noch einmal.';
    case 'plan': return 'Das geht mit Saldwell Plus.';
    case 'nurLesen': return 'Als Steuerberater siehst du hier alles, änderst aber nichts.';
    case 'zuViele': return 'Das waren gerade viele Anfragen. Warte einen Moment und versuch es nochmal.';
    default: {
      const s = err?.status;
      if (s >= 400 && s < 500 && err?.message) return String(err.message);
      return 'Das hat nicht geklappt. Bitte versuch es gleich noch einmal.';
    }
  }
}

// ---------- Geld ----------
/**
 * Betrag aus einer Eingabe wie „1.234,56“, „1234,5“, „1234“, „1.234“ oder „12.50“ in Cent.
 * Nur String-Verarbeitung, kein Gleitkomma. Ungültig oder negativ: null.
 */
export function centAusText(eingabe) {
  let s = text(eingabe).replace(/[\s  €]/g, '').replace(/EUR$/i, '');
  if (!s || s.startsWith('-')) return null;
  if (s.startsWith('+')) s = s.slice(1);
  let ganzTeil;
  let bruch = '';
  if (s.includes(',')) {
    // deutsches Format: Punkte trennen Tausender, Komma die Cent
    const teile = s.split(',');
    if (teile.length !== 2) return null;
    [ganzTeil, bruch] = teile;
    if (ganzTeil.includes('.')) {
      if (!/^\d{1,3}(\.\d{3})+$/.test(ganzTeil)) return null;
      ganzTeil = ganzTeil.replace(/\./g, '');
    }
  } else if (/^\d+\.\d{1,2}$/.test(s)) {
    // „12.50“: Punkt als Dezimalzeichen (kein Tausenderblock aus drei Ziffern)
    [ganzTeil, bruch] = s.split('.');
  } else if (s.includes('.')) {
    if (!/^\d{1,3}(\.\d{3})+$/.test(s)) return null;
    ganzTeil = s.replace(/\./g, '');
  } else {
    ganzTeil = s;
  }
  if (ganzTeil === '') ganzTeil = '0';
  if (!/^\d+$/.test(ganzTeil) || !/^\d{0,2}$/.test(bruch)) return null;
  ganzTeil = ganzTeil.replace(/^0+(?=\d)/, '');
  if (ganzTeil.length > 12) return null;
  return Number(ganzTeil) * 100 + Number(bruch.padEnd(2, '0'));
}

/** Cent als Eingabetext „1.234,56“ (für vorausgefüllte Felder). */
export function centAlsEingabe(cent) {
  const n = ganz(cent, 0);
  const minus = n < 0;
  const s = String(Math.abs(n)).padStart(3, '0');
  const euro = s.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${minus ? '-' : ''}${euro},${s.slice(-2)}`;
}

/** Cent als Betrag mit Währung, z. B. 1.234,56 €. Division nur zur Anzeige. */
export function geld(cent, waehrung = 'EUR') {
  const n = ganz(cent, 0);
  try {
    return new Intl.NumberFormat('de-DE', { style: 'currency', currency: waehrung || 'EUR' }).format(n / 100);
  } catch {
    return `${centAlsEingabe(n)} ${waehrung}`;
  }
}

/** Summen je Währung als ein Text: „4.210,00 € · 300,00 $“, leer: „0,00 €“. */
export function summenText(summen) {
  if (!Array.isArray(summen) || summen.length === 0) return geld(0, 'EUR');
  return summen.map((s) => geld(s.cent, s.waehrung)).join(' · ');
}

// ---------- Datum ----------
const BERLIN_TAG = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });
const DE_DATUM = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });

/** Heutiger Kalendertag in Berlin als YYYY-MM-DD. */
export function heuteBerlin(jetzt = new Date()) {
  return BERLIN_TAG.format(jetzt);
}

/** Kalendertag (YYYY-MM-DD) oder Zeitpunkt (ISO) als YYYY-MM-DD in Berlin. */
export function tagVon(wert) {
  const s = text(wert);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? '' : BERLIN_TAG.format(d);
}

/** Als TT.MM.JJJJ (Kalendertag oder Zeitpunkt in Berlin). */
export function datumText(wert) {
  const tag = tagVon(wert);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tag);
  if (!m) return '';
  return DE_DATUM.format(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))));
}

/** Gültiger Kalendertag YYYY-MM-DD? */
export function istTag(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(s));
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

// ---------- Filter, Suche, Sortierung ----------
export const FILTER = Object.freeze(['alle', 'offen', 'ueberfaellig', 'bezahlt']);

/** Passt die Rechnung zum Filter? „Offen“ heißt: es ist noch etwas zu zahlen. */
export function passtFilter(r, filter) {
  switch (filter) {
    case 'offen': return ['offen', 'teilweise', 'ueberfaellig'].includes(r.status);
    case 'ueberfaellig': return r.status === 'ueberfaellig';
    case 'bezahlt': return r.status === 'bezahlt';
    default: return true;
  }
}

/** Suche ohne Groß-/Kleinschreibung und Akzente in Nummer und Kunde. */
const normal = (s) => text(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('de-DE').trim();
export function passtSuche(r, suche) {
  const woerter = normal(suche).split(/\s+/).filter(Boolean);
  if (!woerter.length) return true;
  const heu = `${normal(r.nummer)} ${normal(r.kunde)}`;
  return woerter.every((w) => heu.includes(w));
}

/** Überfällige zuerst (längste zuerst), dann nach Datum absteigend, dann Nummer. */
export function sortiere(liste) {
  return [...liste].sort((a, b) => {
    const ua = a.status === 'ueberfaellig' ? 1 : 0;
    const ub = b.status === 'ueberfaellig' ? 1 : 0;
    if (ua !== ub) return ub - ua;
    if (ua && a.tageUeberfaellig !== b.tageUeberfaellig) return b.tageUeberfaellig - a.tageUeberfaellig;
    return b.datum.localeCompare(a.datum) || b.nummer.localeCompare(a.nummer, 'de', { numeric: true });
  });
}

/** Filter, Suche und Sortierung in einem Schritt. */
export const filtere = (liste, filter, suche) => sortiere(liste.filter((r) => passtFilter(r, filter) && passtSuche(r, suche)));

/** Anzahl je Filter (für die Segmente). */
export function zaehle(liste) {
  return Object.fromEntries(FILTER.map((f) => [f, liste.filter((r) => passtFilter(r, f)).length]));
}

// ---------- Texte ----------
/** Text für den Status-Chip. */
export function statusText(r) {
  switch (r.status) {
    case 'ueberfaellig': {
      const t = r.tageUeberfaellig;
      if (t <= 0) return 'Überfällig';
      return `${t} ${t === 1 ? 'Tag' : 'Tage'} überfällig`;
    }
    case 'teilweise': return 'Teilweise bezahlt';
    case 'bezahlt': return 'Bezahlt';
    case 'offen': return 'Offen';
    case 'storniert': return 'Storniert';
    default: return 'Nichts zu zahlen';
  }
}

/** Kurzer Text für das Status-Badge in der Liste (Tage überfällig stehen nicht im Badge). */
export function badgeText(r) {
  switch (r.status) {
    case 'ueberfaellig': return 'Überfällig';
    case 'teilweise': return 'Teilweise';
    case 'bezahlt': return 'Bezahlt';
    case 'offen': return 'Offen';
    case 'storniert': return 'Storniert';
    default: return 'Nichts zu zahlen';
  }
}

/** Fälligkeit für die Unterzeile: „fällig 09.11.2026“, überfällig „seit 26 Tagen fällig“, sonst leer. */
export function faelligText(r) {
  if (r.status === 'ueberfaellig' && r.tageUeberfaellig > 0) {
    return `seit ${r.tageUeberfaellig} ${r.tageUeberfaellig === 1 ? 'Tag' : 'Tagen'} fällig`;
  }
  return r.faellig ? `fällig ${datumText(r.faellig)}` : '';
}

/** Zeile zum Versand: „Versendet am 01.12.2026“ oder „Noch nicht versendet“. */
export const versandText = (r) => (r.versendetAm ? `Versendet am ${datumText(r.versendetAm)}` : 'Noch nicht versendet');

/** Zeile zu den Erinnerungen, leer wenn nichts zu sagen ist. */
export function erinnerungText(r) {
  const e = r.erinnerungen;
  const teile = [];
  if (e.anzahl > 0) teile.push(`${e.anzahl} ${e.anzahl === 1 ? 'Erinnerung' : 'Erinnerungen'}`);
  if (r.status === 'bezahlt' || r.status === 'storniert' || r.status === 'keiner') return teile.join('');
  if (e.pausiert) teile.push('Erinnerungen pausiert');
  else if (e.naechste) teile.push(teile.length ? `nächste am ${datumText(e.naechste)}` : `nächste Erinnerung am ${datumText(e.naechste)}`);
  const s = teile.join(', ');
  return s ? s[0].toUpperCase() + s.slice(1) : '';
}

/** Kann man für diese Rechnung noch Zahlungen und Erinnerungen erfassen? */
export const hatOffenes = (r) => r.offenCent > 0 && ['offen', 'teilweise', 'ueberfaellig'].includes(r.status);

/**
 * Die eine Hauptaktion je Zeile (Rest steht im Menü): noch nicht versendet → 'senden',
 * versendet und offen → 'zahlung', sonst (bezahlt, storniert, nichts zu zahlen) keine.
 */
export function hauptAktion(r) {
  if (!hatOffenes(r)) return null;
  return r.versendetAm ? 'zahlung' : 'senden';
}

/** Höchstens ein kurzer Hinweis unter dem Status-Chip, leer wenn alles normal läuft. */
export function zeilenHinweis(r) {
  if (!hatOffenes(r)) return '';
  if (!r.versendetAm) return 'Nicht versendet';
  if (r.erinnerungen?.pausiert) return 'Erinnerungen pausiert';
  if (r.mahnungPausiert) return 'Mahnungen pausiert';
  return '';
}

/** „1 Rechnung“, „3 Rechnungen“. */
export const anzahlText = (n) => `${n} ${n === 1 ? 'Rechnung' : 'Rechnungen'}`;

// ---------- Rolle ----------
/**
 * Nur lesen (Steuerberater)? Aus GET /api/konto/ich: rechte.schreiben (Teil 1), sonst die Rolle der
 * aktiven Firma. Fehlt beides, darf geschrieben werden (wie bisher).
 */
export function nurLesen(ich) {
  if (ich?.rechte && typeof ich.rechte === 'object' && 'schreiben' in ich.rechte) return ich.rechte.schreiben === false;
  const firmaId = ich?.company?.id;
  const rolle = ich?.company?.role ?? ich?.rolle ?? (Array.isArray(ich?.firmen) ? ich.firmen.find((f) => f?.id === firmaId)?.role : undefined);
  return rolle === 'accountant';
}
