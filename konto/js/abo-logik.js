// Seite „Tarif und Abo“ (konto/abo.html), Kündigen und Widerrufen (konto/kuendigen.html, konto/widerrufen.html)
// und der Hinweis zum Ende der Testphase: reine Logik ohne DOM. Läuft im Browser (abo.js, abo-banner.js,
// kuendigen.js, widerrufen.js) und in Node (server/test/abo-oberflaeche.test.js).
//
// Vertrag der API: server/abo/README.md (GET /api/abo, POST /api/abo/checkout, POST /api/abo/portal,
// POST /api/vertrag/kuendigung, POST /api/vertrag/widerruf). Geld nur in Cent (ganze Zahlen).
// Preisregeln: alle Preise brutto inkl. USt. für alle, Gründerpreis groß, Normalpreis durchgestrichen als
// Anker, keine Spar-Sätze. Reihenfolge Free, Plus (Mitte, „Beliebt“), Pro.
import { TARIFE } from './tarife.js';
import { datumText } from './rechnungen-logik.js';
import { ruhigeSeite, pausiert } from './upgrade-logik.js';

export const SEITE = '/konto/abo.html';
export const KUENDIGEN_SEITE = '/konto/kuendigen.html';
export const WIDERRUFEN_SEITE = '/konto/widerrufen.html';
export const AGB_URL = 'https://saldwell.com/nutzungsbedingungen.html';
export const WIDERRUFSBELEHRUNG_URL = 'https://saldwell.com/widerrufsbelehrung.html';

export const PFADE = Object.freeze({
  abo: '/api/abo',
  checkout: '/api/abo/checkout',
  portal: '/api/abo/portal',
  kuendigung: '/api/vertrag/kuendigung',
  widerruf: '/api/vertrag/widerruf',
});

/** Download einer eigenen Abo-Rechnung (art 'pdf' oder 'xml'). */
export function rechnungPfad(id, art) {
  return `/api/abo/rechnungen/${encodeURIComponent(String(id ?? ''))}/${art === 'xml' ? 'xml' : 'pdf'}`;
}

// Beschriftungen, die das Gesetz vorgibt (Button-Lösung § 312j, Kündigungsbutton § 312k, Widerrufsbutton § 356a BGB)
export const KNOPF_BESTELLEN = 'zahlungspflichtig bestellen';
export const KNOPF_KUENDIGEN = 'jetzt kündigen';
export const KNOPF_WIDERRUF = 'Widerruf bestätigen';
export const LINK_KUENDIGEN = 'Verträge hier kündigen';
export const LINK_WIDERRUF = 'Vertrag widerrufen';

/** Wie server/abo/preise.js (prüft der Test); nur Ersatz, falls GET /api/abo keine Preise mitschickt. */
export const PREISE_STANDARD = Object.freeze({
  plus: Object.freeze({ monat: Object.freeze({ normal: 899, gruender: 399 }), jahr: Object.freeze({ normal: 7199, gruender: 3599 }) }),
  pro: Object.freeze({ monat: Object.freeze({ normal: 1799, gruender: 499 }), jahr: Object.freeze({ normal: 14399, gruender: 4799 }) }),
});
export const UST_SATZ = 19;
/** Ab so vielen Tagen vor dem Ende der Testphase kommt der Hinweis (wie TESTPHASE_HINWEIS_TAGE in preise.js). */
export const TESTPHASE_HINWEIS_TAGE = 7;
/** Länge der Testphase in Tagen (wie TESTPHASE_TAGE in preise.js). */
export const TESTPHASE_TAGE = 30;
export const BANNER_PAUSE_SCHLUESSEL = 'saldwell:testphase:aus';

export const PLAENE = Object.freeze(['free', 'plus', 'pro']);
export const INTERVALLE = Object.freeze(['monat', 'jahr']);
const KAUFBAR = new Set(['plus', 'pro']);
const TAG_MS = 864e5;

/** Was jeder Tarif kann, knapp (Grenzen aus tarife.js, Funktionen wie server/plus/tarif.js). */
export const FUNKTIONEN = Object.freeze({
  free: Object.freeze([`${TARIFE.free.grenze} Rechnungen im Monat in der Cloud`, 'XRechnung und ZUGFeRD', 'Archiv und Export']),
  plus: Object.freeze([`${TARIFE.plus.grenze} Rechnungen im Monat in der Cloud`, 'Angebote', 'Serienrechnungen', 'Zahlungserinnerungen']),
  pro: Object.freeze([
    `${TARIFE.pro.grenze} Rechnungen im Monat in der Cloud`, 'Alles aus Plus', 'Team mit bis zu 3 Personen', 'Bis zu 3 Firmen',
    'Zugang für den Steuerberater', 'DATEV-Export', 'Mahnstufen mit Verzugszinsen',
  ]),
});
const UNTERZEILE = Object.freeze({ free: 'Zum Ausprobieren', plus: 'Für Selbstständige', pro: 'Für Firmen mit Team' });

const ganz = (n) => (Number.isSafeInteger(n) ? n : 0);
const text = (v) => (typeof v === 'string' ? v.trim() : '');
export const planVon = (p) => (PLAENE.includes(p) ? p : null);
export const intervallVon = (i) => (INTERVALLE.includes(i) ? i : 'monat');

/** Cent als Preis: 399 → „3,99 €“, 14399 → „143,99 €“, 0 → „0 €“. Nur ganze Zahlen, kein Gleitkomma. */
export function preisText(cent) {
  const n = Math.max(0, ganz(cent));
  if (n === 0) return '0 €';
  const s = String(n).padStart(3, '0');
  const euro = s.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${euro},${s.slice(-2)} €`;
}

/** Endet der Betrag auf ,99? (Preisregel für alle bezahlten Tarife) */
export const endetAuf99 = (cent) => ganz(cent) > 0 && ganz(cent) % 100 === 99;

export const zeitraumText = (intervall) => (intervall === 'jahr' ? 'pro Jahr' : 'pro Monat');

/** Preise aus der API, sonst die Standardpreise. Nur ganze, positive Cent werden übernommen. */
export function preiseAus(preise) {
  const raus = {};
  for (const plan of KAUFBAR) {
    raus[plan] = {};
    for (const i of INTERVALLE) {
      const q = preise?.[plan]?.[i];
      const s = PREISE_STANDARD[plan][i];
      const ok = (v) => Number.isSafeInteger(v) && v > 0;
      raus[plan][i] = { normal: ok(q?.normal) ? q.normal : s.normal, gruender: ok(q?.gruender) ? q.gruender : s.gruender };
    }
  }
  return raus;
}

/** Ganze Tage bis zu einem Zeitpunkt (aufgerundet, nie negativ); null ohne gültiges Datum. */
export function tageBis(zeitpunkt, jetzt = Date.now()) {
  const t = new Date(zeitpunkt ?? '').getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.ceil((t - jetzt) / TAG_MS));
}

/**
 * Antwort von GET /api/abo in eine sichere Form bringen.
 * @returns {{ plan: string, quelle: string, testEndetAm: string|null, testTageRest: number|null,
 *   abo: { plan: string, intervall: string, status: string, gruender: boolean, laeuftBis: string|null, kuendigungZumEnde: boolean }|null,
 *   darfVerwalten: boolean, kaufMoeglich: boolean, testmodus: boolean, gruenderFrei: boolean,
 *   preise: object, rechnungen: Array<{ id: string, nummer: string, art: string, datum: string, bruttoCents: number, waehrung: string }> }}
 */
export function mapAbo(antwort, jetzt = Date.now()) {
  const a = antwort ?? {};
  const testEndetAm = text(a.testEndetAm) || null;
  let rest = Number.isSafeInteger(a.testTageRest) ? Math.max(0, a.testTageRest) : null;
  if (rest == null && testEndetAm) rest = tageBis(testEndetAm, jetzt);
  const abo = a.abo && typeof a.abo === 'object' && planVon(a.abo.plan)
    ? {
      plan: a.abo.plan,
      intervall: intervallVon(a.abo.intervall),
      status: text(a.abo.status) || 'active',
      gruender: Boolean(a.abo.gruender),
      laeuftBis: text(a.abo.laeuftBis) || null,
      kuendigungZumEnde: Boolean(a.abo.kuendigungZumEnde),
    }
    : null;
  const rechnungen = (Array.isArray(a.rechnungen) ? a.rechnungen : [])
    .filter((r) => r && (typeof r.id === 'string' || Number.isSafeInteger(r.id)))
    .map((r) => ({
      id: String(r.id), nummer: text(r.nummer), art: text(r.art) || 'rechnung', datum: text(r.datum),
      bruttoCents: ganz(r.bruttoCents), waehrung: text(r.waehrung) || 'EUR',
    }));
  return {
    plan: planVon(a.plan) ?? 'free',
    quelle: ['manuell', 'abo', 'test', 'free'].includes(a.quelle) ? a.quelle : 'free',
    testEndetAm,
    testTageRest: rest,
    abo,
    darfVerwalten: a.darfVerwalten !== false,
    kaufMoeglich: Boolean(a.kaufMoeglich),
    testmodus: Boolean(a.testmodus),
    gruenderFrei: Boolean(a.gruenderFrei),
    preise: preiseAus(a.preise),
    rechnungen,
  };
}

/** Läuft ein Abo, das man verwalten kann (Stripe kassiert noch oder es läuft bis zum Ende)? */
export const aboLaeuft = (abo) => Boolean(abo) && ['active', 'trialing', 'past_due'].includes(abo.status);

/** Resttage als Satz: „Noch 1 Tag“, „Noch 12 Tage“, „Endet heute“. */
export function restText(tage) {
  if (!Number.isSafeInteger(tage)) return '';
  if (tage <= 0) return 'Endet heute';
  return tage === 1 ? 'Noch 1 Tag' : `Noch ${tage} Tage`;
}

/**
 * Kopf der Seite: aktueller Tarif mit einer kurzen Zeile.
 * @param {ReturnType<typeof mapAbo>} stand
 * @param {{ firma?: string }} [kontext] Name der aktiven Firma (Mitarbeiter sehen den Tarif des Inhabers)
 * @returns {{ plan: string, name: string, titel: string, zeilen: string[], portal: boolean, warnung: boolean }}
 */
export function statusInfo(stand, { firma = '' } = {}) {
  const plan = stand.plan;
  const name = TARIFE[plan].name;
  const zeilen = [];
  let titel = 'Dein Tarif';
  let warnung = false;
  if (!stand.darfVerwalten) {
    titel = firma ? `Tarif von ${firma}` : 'Tarif deiner Firma';
    zeilen.push('Den Tarif verwaltet der Inhaber.');
    return { plan, name, titel, zeilen, portal: false, warnung };
  }
  const abo = aboLaeuft(stand.abo) ? stand.abo : null;
  if (abo) {
    zeilen.push(abo.intervall === 'jahr' ? 'Jährlich' : 'Monatlich');
    const bis = datumText(abo.laeuftBis);
    if (abo.status === 'past_due') {
      warnung = true;
      zeilen.push('Die letzte Zahlung hat nicht geklappt. Prüf bitte deine Zahlungsart.');
    } else if (abo.kuendigungZumEnde) {
      if (bis) zeilen.push(`Gekündigt zum ${bis}`);
    } else if (bis) {
      const cent = stand.preise[abo.plan]?.[abo.intervall]?.[abo.gruender ? 'gruender' : 'normal'];
      zeilen.push(cent ? `Nächste Zahlung am ${bis}: ${preisText(cent)}` : `Nächste Zahlung am ${bis}`);
    }
  } else if (stand.quelle === 'test') {
    titel = 'Testphase';
    const bis = datumText(stand.testEndetAm);
    zeilen.push(bis ? `${restText(stand.testTageRest)}, bis ${bis}` : restText(stand.testTageRest));
    zeilen.push('Danach geht es mit Free weiter. Nichts wird gelöscht.');
  } else if (stand.quelle === 'manuell') {
    zeilen.push('Von Saldwell freigeschaltet');
  }
  return { plan, name, titel, zeilen: zeilen.filter(Boolean), portal: Boolean(abo), warnung };
}

/**
 * Karte „Dein Tarif“ oben links (Muster Untitled UI Billing): Name mit Chip, Preis rechts, eine Unterzeile,
 * in der Testphase ein Fortschrittsbalken „Tag 12 von 30“, unten der Link zu den Tarifen.
 * @param {ReturnType<typeof mapAbo>} stand
 * @param {{ firma?: string }} [kontext]
 * @returns {{ titel: string, name: string, chip: string|null, preis: string, zeitraum: string, unter: string,
 *   hinweis: string|null, warnung: boolean, fortschritt: { wert: number, max: number, text: string }|null, link: string|null }}
 */
export function planKarte(stand, { firma = '' } = {}) {
  const s = statusInfo(stand, { firma });
  const abo = aboLaeuft(stand.abo) ? stand.abo : null;
  const raus = {
    titel: s.titel, name: `Saldwell ${s.name}`, chip: null, preis: preisText(0), zeitraum: 'pro Monat',
    unter: UNTERZEILE[stand.plan], hinweis: null, warnung: s.warnung, fortschritt: null,
    link: stand.darfVerwalten ? (abo ? 'Tarif wechseln' : 'Tarif wählen') : null,
  };
  if (!stand.darfVerwalten) {
    raus.hinweis = s.zeilen[0] ?? null;
    return raus;
  }
  if (abo) {
    const cent = stand.preise[abo.plan]?.[abo.intervall]?.[abo.gruender ? 'gruender' : 'normal'];
    raus.preis = preisText(cent);
    raus.zeitraum = zeitraumText(abo.intervall);
    raus.chip = abo.kuendigungZumEnde ? 'Gekündigt' : (abo.intervall === 'jahr' ? 'Jährlich' : 'Monatlich');
    if (abo.gruender) raus.unter = 'Mit Gründerpreis';
    if (abo.kuendigungZumEnde) raus.hinweis = s.zeilen.find((z) => z.startsWith('Gekündigt')) ?? null;
    if (s.warnung) raus.hinweis = s.zeilen[s.zeilen.length - 1];
  } else if (stand.quelle === 'test') {
    raus.chip = 'Testphase';
    raus.zeitraum = 'in der Testphase';
    raus.hinweis = 'Danach geht es mit Free weiter. Nichts wird gelöscht.';
    const rest = stand.testTageRest;
    if (Number.isSafeInteger(rest)) {
      const max = TESTPHASE_TAGE;
      const wert = Math.min(max, Math.max(0, max - rest));
      raus.fortschritt = { wert, max, text: restText(rest) };
    }
  } else if (stand.quelle === 'manuell') {
    raus.chip = 'Freigeschaltet';
    raus.zeitraum = '';
    raus.preis = '';
    raus.hinweis = 'Von Saldwell freigeschaltet';
  }
  return raus;
}

/**
 * Karte „Zahlung“ oben rechts: nächste Zahlung und der Weg ins Kundenportal (Zahlungsart, Adresse, Wechsel).
 * Ohne Abo nur ein ruhiger Satz. Mitarbeiter sehen die Karte nicht.
 * @param {ReturnType<typeof mapAbo>} stand
 * @returns {{ zeilen: Array<{ name: string, wert: string }>, text: string, portal: boolean, warnung: boolean }|null}
 */
export function zahlungKarte(stand) {
  if (!stand.darfVerwalten) return null;
  const abo = aboLaeuft(stand.abo) ? stand.abo : null;
  if (!abo) {
    return { zeilen: [], text: 'Noch keine Zahlungsart hinterlegt. Du zahlst erst, wenn du einen Tarif bestellst.', portal: false, warnung: false };
  }
  const zeilen = [];
  const bis = datumText(abo.laeuftBis);
  const cent = stand.preise[abo.plan]?.[abo.intervall]?.[abo.gruender ? 'gruender' : 'normal'];
  if (abo.kuendigungZumEnde) {
    if (bis) zeilen.push({ name: 'Läuft bis', wert: bis });
  } else if (bis) {
    zeilen.push({ name: 'Nächste Zahlung', wert: bis });
    if (cent) zeilen.push({ name: 'Betrag', wert: `${preisText(cent)} inkl. USt.` });
  }
  const warnung = abo.status === 'past_due';
  return {
    zeilen,
    text: warnung
      ? 'Die letzte Zahlung hat nicht geklappt. Prüf bitte deine Zahlungsart.'
      : 'Zahlungsart, Rechnungsadresse und Tarifwechsel verwaltest du sicher im Kundenportal.',
    portal: true,
    warnung,
  };
}

/**
 * Die drei Karten Free, Plus (Mitte, „Beliebt“), Pro für den gewählten Zeitraum.
 * @param {ReturnType<typeof mapAbo>} stand
 * @param {'monat'|'jahr'} intervall
 * @param {{ vorgewaehlt?: string|null }} [optionen] ?plan= aus einem Upgrade-Link
 */
export function tarifKarten(stand, intervall, { vorgewaehlt = null } = {}) {
  const i = intervallVon(intervall);
  const abo = aboLaeuft(stand.abo) ? stand.abo : null;
  return PLAENE.map((plan) => {
    const kaufbar = KAUFBAR.has(plan);
    const p = kaufbar ? stand.preise[plan][i] : null;
    const gruender = kaufbar && (abo?.plan === plan ? abo.gruender : stand.gruenderFrei);
    const preis = kaufbar
      ? { haupt: preisText(gruender ? p.gruender : p.normal), anker: gruender ? preisText(p.normal) : null, gruender }
      : { haupt: preisText(0), anker: null, gruender: false };
    const imTest = !abo && stand.quelle === 'test' && plan === 'plus';
    const aktuell = abo ? abo.plan === plan : stand.plan === plan && !imTest;
    let aktion = null;
    if (stand.darfVerwalten && kaufbar) {
      if (abo) {
        aktion = abo.plan === plan ? null : { art: 'portal', text: 'Im Portal wechseln', aus: false };
      } else {
        aktion = { art: 'kaufen', text: `${TARIFE[plan].name} wählen`, aus: !stand.kaufMoeglich };
      }
    }
    return {
      plan,
      name: TARIFE[plan].name,
      unter: UNTERZEILE[plan],
      beliebt: plan === 'plus',
      preis: { ...preis, zeitraum: zeitraumText(i), steuer: 'inkl. USt.' },
      funktionen: [...FUNKTIONEN[plan]],
      // Chip oben rechts: „Dein Tarif“ bzw. in der Testphase „Testphase“ auf Plus
      chip: imTest ? 'Testphase' : (aktuell ? (stand.darfVerwalten ? 'Dein Tarif' : 'Aktuell') : null),
      aktion,
      bald: Boolean(aktion?.art === 'kaufen' && aktion.aus),
      vorgewaehlt: vorgewaehlt === plan && kaufbar,
    };
  });
}

/** Netto und USt. aus einem Bruttobetrag (ganze Cent, kaufmännisch gerundet, wie preise.js). */
export function nettoAusBrutto(bruttoCents, satz = UST_SATZ) {
  const b = BigInt(Math.max(0, ganz(bruttoCents)));
  const s = BigInt(satz);
  const netto = (b * 100n * 2n + (100n + s)) / ((100n + s) * 2n);
  return { nettoCents: Number(netto), steuerCents: Number(b - netto) };
}

/**
 * Bestellübersicht direkt über dem Knopf „zahlungspflichtig bestellen“ (§ 312j Abs. 2 BGB):
 * Tarif, Preis inkl. USt. pro Zeitraum, Laufzeit und Verlängerung, Kündigung, erste Zahlung, Zahlungsart.
 * @returns {{ plan: string, intervall: string, gruender: boolean, cent: number, zeilen: Array<{ name: string, wert: string }> }}
 */
export function bestellUebersicht(stand, plan, intervall, { ueberweisung = false } = {}) {
  if (!KAUFBAR.has(plan)) throw new Error(`Nicht bestellbar: ${plan}`);
  const i = intervallVon(intervall);
  const gruender = Boolean(stand.gruenderFrei);
  const cent = stand.preise[plan][i][gruender ? 'gruender' : 'normal'];
  const jahr = i === 'jahr';
  const zeilen = [
    { name: 'Tarif', wert: `Saldwell ${TARIFE[plan].name}` },
    { name: 'Preis', wert: jahr ? `${preisText(cent)} pro Jahr inkl. ${UST_SATZ} % USt.` : `${preisText(cent)} pro Monat inkl. ${UST_SATZ} % USt.` },
    { name: 'Laufzeit', wert: jahr ? '1 Jahr, verlängert sich jeweils um 1 Jahr' : '1 Monat, verlängert sich jeweils um 1 Monat' },
    { name: 'Kündigung', wert: jahr ? 'Jederzeit zum Ende des laufenden Jahres' : 'Jederzeit zum Ende des laufenden Monats' },
    ...(jahr && ueberweisung
      ? [{ name: 'Erste Zahlung', wert: 'Innerhalb von 14 Tagen' }, { name: 'Zahlungsart', wert: 'Überweisung, die Bankdaten bekommst du im nächsten Schritt' }]
      : [{ name: 'Erste Zahlung', wert: 'Heute' }, { name: 'Zahlungsart', wert: 'Wählst du im nächsten Schritt' }]),
  ];
  if (gruender) zeilen.splice(2, 0, { name: 'Gründerpreis', wert: 'Gilt für die ganze Laufzeit deines Abos' });
  return { plan, intervall: i, gruender, cent, zeilen };
}

/** Text des Häkchens „sofort starten“ (§ 356 Abs. 4 BGB, nicht vorangekreuzt, nicht Pflicht). */
export const sofortText = (plan) => `Ich möchte, dass Saldwell ${TARIFE[plan]?.name ?? ''} sofort startet. Mir ist bekannt, dass ich bei einem Widerruf für die Zeit bis dahin anteilig zahle.`;

/**
 * Formular der Bestellübersicht prüfen. Liefert { fehler: { feld: text } } oder { koerper } für POST /api/abo/checkout.
 * @param {{ plan: string, intervall: string, kaeufer: 'verbraucher'|'unternehmer'|'', agb: boolean, sofort: boolean, ueberweisung?: boolean }} f
 */
export function bestellung(f) {
  const fehler = {};
  if (!KAUFBAR.has(f?.plan)) fehler.plan = 'Wähl bitte einen Tarif.';
  if (f?.kaeufer !== 'verbraucher' && f?.kaeufer !== 'unternehmer') fehler.kaeufer = 'Wähl bitte, ob du privat oder für deine Firma bestellst.';
  if (f?.agb !== true) fehler.agb = 'Bitte stimm den Nutzungsbedingungen zu.';
  if (Object.keys(fehler).length) return { fehler };
  const unternehmer = f.kaeufer === 'unternehmer';
  return {
    koerper: {
      plan: f.plan, intervall: intervallVon(f.intervall), unternehmer,
      // Sofort-Beginn betrifft nur Verbraucher (Widerrufsrecht); Unternehmer starten ohnehin sofort
      sofortBeginn: unternehmer ? false : f.sofort === true,
      agb: true,
      // Überweisung gibt es nur beim Jahresabo (server/abo/index.js)
      ...(intervallVon(f.intervall) === 'jahr' && f.ueberweisung === true ? { ueberweisung: true } : {}),
    },
  };
}

/** Ziel aus POST /api/abo/checkout bzw. /portal: nur https (Stripe) oder ein eigener Pfad. */
export function sicheresZiel(url) {
  const u = text(url);
  if (/^https:\/\/[^\s/]+\.[^\s]+$/.test(u)) return u;
  if (/^\/(?!\/)[^\s]*$/.test(u)) return u;
  return null;
}

/** Freundliche Texte zu den Fehlercodes der Abo-Routen. */
export const FEHLER = Object.freeze({
  owner_only: 'Das Abo kann nur der Inhaber der Firma abschließen.',
  email_unverified: 'Bitte bestätige zuerst deine E-Mail-Adresse. Den Link findest du in deinem Postfach.',
  terms_required: 'Bitte stimm den Nutzungsbedingungen zu.',
  already_subscribed: 'Du hast schon ein Abo. Den Tarif wechselst du unter „Abo verwalten“.',
  stripe_error: 'Die Zahlung ist gerade nicht erreichbar. Versuch es bitte in ein paar Minuten noch einmal.',
  transfer_yearly_only: 'Per Überweisung zahlen geht nur beim Jahresabo.',
  address_required: 'Für die Überweisung brauchen wir die Anschrift deiner Firma. Trag sie bitte in den Einstellungen ein.',
  rate_limited: 'Zu viele Versuche. Warte bitte ein paar Minuten und versuch es dann noch einmal.',
  network: 'Keine Verbindung. Prüf dein Internet und versuch es noch einmal.',
});
const ALLGEMEIN = 'Das hat nicht geklappt. Versuch es bitte gleich noch einmal.';

/** Text für einen Fehler (ApiFehler) der Abo- und Vertragsrouten. */
export function aboFehlerText(err) {
  const code = typeof err?.code === 'string' ? err.code : '';
  if (Object.hasOwn(FEHLER, code)) return FEHLER[code];
  if (err?.status === 429) return FEHLER.rate_limited;
  if (err?.status === 0) return FEHLER.network;
  if (err?.status === 502) return FEHLER.stripe_error;
  if (err?.status >= 400 && err?.status < 500 && typeof err?.message === 'string' && err.message) return err.message;
  return ALLGEMEIN;
}

// ---------- Rückkehr von Stripe ----------
export const NACHLADEN_MAL = 6;
export const NACHLADEN_MS = 2000;

/** ?status=erfolg|abbruch und ?plan=plus|pro aus der Adresse. */
export function adresseLesen(suche = '') {
  const q = new URLSearchParams(suche);
  const status = q.get('status');
  const plan = q.get('plan');
  return {
    status: status === 'erfolg' || status === 'abbruch' ? status : null,
    plan: KAUFBAR.has(plan) ? plan : null,
    intervall: q.get('intervall') === 'jahr' ? 'jahr' : null,
  };
}

/** Nach ?status=erfolg: noch einmal nachladen? (bis das Abo da ist, höchstens NACHLADEN_MAL Mal) */
export const weiterNachladen = (stand, versuch) => !aboLaeuft(stand?.abo) && versuch < NACHLADEN_MAL;

// ---------- Rechnungen ----------
/** Zeile der Liste „Deine Rechnungen“. */
export function rechnungZeile(r) {
  const storno = r.art === 'storno';
  return {
    id: r.id,
    titel: r.nummer || 'Rechnung',
    unter: [datumText(r.datum), storno ? 'Storno' : ''].filter(Boolean).join(' · '),
    datum: datumText(r.datum),
    status: storno ? 'Storno' : 'Bezahlt',
    betrag: `${storno && r.bruttoCents > 0 ? '-' : ''}${preisText(r.bruttoCents)}`,
    pdf: rechnungPfad(r.id, 'pdf'),
    xml: rechnungPfad(r.id, 'xml'),
  };
}

// ---------- Hinweis zum Ende der Testphase ----------
/**
 * Hinweis „Deine Testphase endet in 5 Tagen.“ ab TESTPHASE_HINWEIS_TAGE vor dem Ende. Regeln wie die
 * Upgrade-Hinweise (upgrade-logik.js): nie im Editor und beim Senden, nicht für die Steuerberatung,
 * wegklickbar, unter „Anpassen“ abschaltbar, höchstens ein Hinweis pro Bildschirm (prüft upgrade-ui.js).
 * @returns {{ text: string, link: string, href: string } | null}
 */
export function testBanner(stand, { pfad = '', rolle = null, pause = null, abgeschaltet = false, jetzt = Date.now() } = {}) {
  if (!stand || stand.quelle !== 'test' || aboLaeuft(stand.abo) || !stand.darfVerwalten) return null;
  if (rolle === 'accountant' || abgeschaltet) return null;
  const p = String(pfad).split(/[?#]/)[0];
  if (ruhigeSeite(p) || p === SEITE) return null;
  const tage = Number.isSafeInteger(stand.testTageRest) ? stand.testTageRest : tageBis(stand.testEndetAm, jetzt);
  if (tage == null || tage > TESTPHASE_HINWEIS_TAGE) return null;
  if (stand.testEndetAm && new Date(stand.testEndetAm).getTime() <= jetzt) return null;
  if (pausiert(pause, jetzt)) return null;
  let satz;
  if (tage <= 0) satz = 'Deine Testphase endet heute.';
  else if (tage === 1) satz = 'Deine Testphase endet morgen.';
  else satz = `Deine Testphase endet in ${tage} Tagen.`;
  return { text: satz, link: 'Tarif wählen', href: SEITE };
}

// ---------- Preis-Links auf die Abo-Seite ----------
/** Alter Link auf die Preisseite der Website? */
export const istPreisLink = (href) => /^https:\/\/(?:www\.)?saldwell\.de\/preise\/?(?:[?#].*)?$/.test(text(href));

/** Ziel auf der Abo-Seite aus dem Text eines Upgrade-Links („Pro ansehen“ → ?plan=pro). */
export function aboLink(...texte) {
  const alles = texte.filter(Boolean).join(' ');
  if (/\bPro\b/.test(alles)) return `${SEITE}?plan=pro`;
  if (/\bPlus\b/.test(alles)) return `${SEITE}?plan=plus`;
  return SEITE;
}

// ---------- Kündigen und Widerrufen ----------
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const VERTRAEGE = Object.freeze(['Saldwell Plus', 'Saldwell Pro']);

/** Heutiger Tag in Berlin (YYYY-MM-DD), für das früheste Datum der Kündigung. */
export function heuteTag(jetzt = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(jetzt);
}

/**
 * Kündigung prüfen (§ 312k BGB). Liefert { fehler } oder { koerper } für POST /api/vertrag/kuendigung.
 * @param {{ art: string, grund?: string, name: string, email: string, vertrag?: string, zeitpunkt: string, datum?: string }} f
 */
export function kuendigung(f, jetzt = new Date()) {
  const fehler = {};
  const art = f?.art === 'ausserordentlich' ? 'ausserordentlich' : 'ordentlich';
  const name = text(f?.name);
  const email = text(f?.email);
  const grund = text(f?.grund);
  if (!name) fehler.name = 'Bitte gib deinen Namen an.';
  if (!EMAIL.test(email)) fehler.email = 'Bitte gib eine gültige E-Mail-Adresse ein.';
  if (art === 'ausserordentlich' && !grund) fehler.grund = 'Bitte nenn den Grund für die außerordentliche Kündigung.';
  let zeitpunkt = 'naechstmoeglich';
  if (f?.zeitpunkt === 'datum') {
    const d = text(f?.datum);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))) fehler.datum = 'Bitte wähl ein Datum.';
    else if (d < heuteTag(jetzt)) fehler.datum = 'Das Datum liegt in der Vergangenheit.';
    else zeitpunkt = d;
  }
  if (Object.keys(fehler).length) return { fehler };
  const koerper = { art, name: name.slice(0, 200), email: email.slice(0, 254), zeitpunkt };
  const vertrag = text(f?.vertrag);
  if (vertrag) koerper.vertrag = vertrag.slice(0, 200);
  if (art === 'ausserordentlich') koerper.grund = grund.slice(0, 2000);
  return { koerper };
}

/** Widerruf prüfen (§ 356a BGB, ohne Grund). Liefert { fehler } oder { koerper } für POST /api/vertrag/widerruf. */
export function widerruf(f) {
  const fehler = {};
  const name = text(f?.name);
  const email = text(f?.email);
  if (!name) fehler.name = 'Bitte gib deinen Namen an.';
  if (!EMAIL.test(email)) fehler.email = 'Bitte gib eine gültige E-Mail-Adresse ein.';
  if (Object.keys(fehler).length) return { fehler };
  const koerper = { name: name.slice(0, 200), email: email.slice(0, 254) };
  const vertrag = text(f?.vertrag);
  if (vertrag) koerper.vertrag = vertrag.slice(0, 200);
  return { koerper };
}

/** Eingang als „05.12.2026 um 14:32 Uhr“ (Berliner Zeit); ohne gültige Zeit: jetzt. */
export function eingangText(wert, jetzt = new Date()) {
  const d = new Date(wert ?? '');
  const t = Number.isNaN(d.getTime()) ? jetzt : d;
  const teile = Object.fromEntries(new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(t).map((p) => [p.type, p.value]));
  return `${teile.day}.${teile.month}.${teile.year} um ${teile.hour}:${teile.minute} Uhr`;
}

/** Zeitpunkt der Kündigung für die Bestätigung. */
export function zeitpunktText(zeitpunkt) {
  if (zeitpunkt === 'naechstmoeglich' || !zeitpunkt) return 'Zum nächstmöglichen Zeitpunkt';
  const d = datumText(zeitpunkt);
  return d ? `Zum ${d}` : 'Zum nächstmöglichen Zeitpunkt';
}

/** Zeilen der Bestätigung nach der Kündigung. */
export function kuendigungZeilen(koerper) {
  return [
    { name: 'Art', wert: koerper.art === 'ausserordentlich' ? 'Außerordentliche Kündigung' : 'Ordentliche Kündigung' },
    koerper.grund ? { name: 'Grund', wert: koerper.grund } : null,
    { name: 'Name', wert: koerper.name },
    { name: 'E-Mail', wert: koerper.email },
    koerper.vertrag ? { name: 'Vertrag', wert: koerper.vertrag } : null,
    { name: 'Zeitpunkt', wert: zeitpunktText(koerper.zeitpunkt) },
  ].filter(Boolean);
}

/** Zeilen der Bestätigung nach dem Widerruf. */
export function widerrufZeilen(koerper) {
  return [
    { name: 'Name', wert: koerper.name },
    { name: 'E-Mail', wert: koerper.email },
    koerper.vertrag ? { name: 'Vertrag', wert: koerper.vertrag } : null,
  ].filter(Boolean);
}
