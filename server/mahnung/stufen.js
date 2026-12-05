// Mahnstufen (Phase G, Teil 4): Einstellungen, Termin der nächsten Stufe und Beträge einer Mahnung.
// Reine Funktionen ohne Datenbank. Kalendertage als ISO-Datum (Berliner Tag, server/zahlung/faelligkeit.js).
//
// Ablauf: Erst laufen die freundlichen Zahlungserinnerungen (server/zahlung). Mahnstufe 1 kommt, wenn sie
// durch sind (reminder_count ≥ eingestellte Höchstzahl, oder Erinnerungen aus) und seit der letzten
// Erinnerung bzw. der Fälligkeit stufen[0].tage vergangen sind. Stufe 2 und 3 kommen stufen[1].tage bzw.
// stufen[2].tage nach der vorigen Mahnung. Höchstens 3 Stufen, Stufe 3 heißt „Letzte Mahnung“.
import { addDays, isValidIsoDate } from '../../shared/dates.js';
import {
  AUFSCHLAG_GESCHAEFT_BP, AUFSCHLAG_VERBRAUCHER_BP, PAUSCHALE_CENT, verzugsbeginn, verzugszinsen,
} from './zinsen.js';

export const MAX_STUFE = 3;
const istObjekt = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Mahngebühren: Standard 0. Zulässig sind nur tatsächlich entstandene Kosten (z. B. Porto und Papier
// eines Briefs), keine Arbeitszeit und keine Pauschalen nach Gutdünken (BGH-Rechtsprechung zu § 286 BGB).
// Die erste Mahnung, die den Verzug erst begründet, ist ohnehin nicht erstattungsfähig.
export const STANDARD_MAHNUNGEN = Object.freeze({
  aktiv: false,
  stufen: Object.freeze([
    Object.freeze({ tage: 7, gebuehrCents: 0 }),
    Object.freeze({ tage: 14, gebuehrCents: 0 }),
    Object.freeze({ tage: 14, gebuehrCents: 0 }),
  ]),
  zinsen: true,
  pauschale: true,
  zahlungszielTage: 7,
  sprache: null,
  kopieAnMich: false,
  kundenart: 'auto',
});

export const GRENZEN_MAHNUNGEN = Object.freeze({
  tage: [1, 90],
  gebuehrCents: [0, 2500],
  zahlungszielTage: [1, 30],
});
const SPRACHEN = ['de', 'en', 'tr'];
const KUNDENARTEN = ['auto', 'verbraucher', 'unternehmen'];
const imBereich = (v, [min, max]) => Number.isInteger(v) && v >= min && v <= max;

const kopie = (e) => ({ ...e, stufen: e.stufen.map((s) => ({ ...s })) });

/** Gespeicherte Einstellungen lesen (pro_settings.mahnungen): Ungültiges fällt auf den Standard zurück. */
export function mahnungenLesen(proSettings) {
  const e = istObjekt(proSettings) && istObjekt(proSettings.mahnungen) ? proSettings.mahnungen : {};
  const out = kopie(STANDARD_MAHNUNGEN);
  for (const k of ['aktiv', 'zinsen', 'pauschale', 'kopieAnMich']) if (typeof e[k] === 'boolean') out[k] = e[k];
  if (imBereich(e.zahlungszielTage, GRENZEN_MAHNUNGEN.zahlungszielTage)) out.zahlungszielTage = e.zahlungszielTage;
  if (SPRACHEN.includes(e.sprache)) out.sprache = e.sprache;
  if (KUNDENARTEN.includes(e.kundenart)) out.kundenart = e.kundenart;
  if (Array.isArray(e.stufen)) {
    out.stufen.forEach((s, i) => {
      const g = e.stufen[i];
      if (!istObjekt(g)) return;
      if (imBereich(g.tage, GRENZEN_MAHNUNGEN.tage)) s.tage = g.tage;
      if (imBereich(g.gebuehrCents, GRENZEN_MAHNUNGEN.gebuehrCents)) s.gebuehrCents = g.gebuehrCents;
    });
  }
  return out;
}

/**
 * Änderung prüfen und mit dem aktuellen Stand zusammenführen (nur bekannte Schlüssel).
 * @returns {{ ok: true, wert: object } | { ok: false, meldung: string }}
 */
export function mahnungenAendern(aktuell, aenderung) {
  if (!istObjekt(aenderung)) return { ok: false, meldung: 'Die Einstellungen fehlen oder sind kein Objekt.' };
  const out = mahnungenLesen({ mahnungen: aktuell });
  for (const k of ['aktiv', 'zinsen', 'pauschale', 'kopieAnMich']) {
    if (aenderung[k] === undefined) continue;
    if (typeof aenderung[k] !== 'boolean') return { ok: false, meldung: `"${k}" muss true oder false sein.` };
    out[k] = aenderung[k];
  }
  if (aenderung.zahlungszielTage !== undefined) {
    const [min, max] = GRENZEN_MAHNUNGEN.zahlungszielTage;
    if (!imBereich(aenderung.zahlungszielTage, GRENZEN_MAHNUNGEN.zahlungszielTage)) {
      return { ok: false, meldung: `Zahlungsziel: erlaubt sind ganze Zahlen von ${min} bis ${max} Tagen.` };
    }
    out.zahlungszielTage = aenderung.zahlungszielTage;
  }
  if (aenderung.sprache !== undefined) {
    if (aenderung.sprache !== null && !SPRACHEN.includes(aenderung.sprache)) {
      return { ok: false, meldung: 'Die Sprache muss de, en, tr oder leer (automatisch) sein.' };
    }
    out.sprache = aenderung.sprache;
  }
  if (aenderung.kundenart !== undefined) {
    if (!KUNDENARTEN.includes(aenderung.kundenart)) {
      return { ok: false, meldung: 'Die Kundenart muss auto, verbraucher oder unternehmen sein.' };
    }
    out.kundenart = aenderung.kundenart;
  }
  if (aenderung.stufen !== undefined) {
    if (!Array.isArray(aenderung.stufen) || aenderung.stufen.length !== MAX_STUFE) {
      return { ok: false, meldung: `"stufen" muss eine Liste mit genau ${MAX_STUFE} Stufen sein.` };
    }
    for (let i = 0; i < MAX_STUFE; i++) {
      const g = aenderung.stufen[i];
      if (!istObjekt(g)) return { ok: false, meldung: `Stufe ${i + 1} muss ein Objekt sein.` };
      if (g.tage !== undefined) {
        const [min, max] = GRENZEN_MAHNUNGEN.tage;
        if (!imBereich(g.tage, GRENZEN_MAHNUNGEN.tage)) return { ok: false, meldung: `Stufe ${i + 1}: Tage von ${min} bis ${max}.` };
        out.stufen[i].tage = g.tage;
      }
      if (g.gebuehrCents !== undefined) {
        const [min, max] = GRENZEN_MAHNUNGEN.gebuehrCents;
        if (!imBereich(g.gebuehrCents, GRENZEN_MAHNUNGEN.gebuehrCents)) {
          return { ok: false, meldung: `Stufe ${i + 1}: Die Mahngebühr muss eine ganze Zahl in Cent von ${min} bis ${max} sein.` };
        }
        out.stufen[i].gebuehrCents = g.gebuehrCents;
      }
    }
  }
  return { ok: true, wert: out };
}

// ---------- Termin ----------

const spaeter = (a, b) => (!b ? a : !a ? b : a > b ? a : b);

/**
 * Frühester Tag der nächsten Mahnstufe (ohne Rücksicht auf heute, Bezahlt-, Pausen- und Tarifprüfung).
 * @param {object} o
 * @param {string|null} o.dueDate  Fälligkeit
 * @param {number} o.stufe  zuletzt verschickte Stufe (invoices.dunning_level)
 * @param {string|null} o.letzteMahnungTag
 * @param {number} o.erinnerungAnzahl  invoices.reminder_count
 * @param {string|null} o.letzteErinnerungTag
 * @param {object} o.einstellungen  mahnungenLesen()
 * @param {{ aktiv: boolean, maxAnzahl: number }} o.erinnerungen  Einstellungen der Zahlungserinnerungen
 * @returns {{ stufe: number|null, ab: string|null, grund: 'ok'|'max_stufe'|'keine_faelligkeit'|'erinnerungen_laufen' }}
 */
export function mahnungAb({ dueDate, stufe, letzteMahnungTag, erinnerungAnzahl, letzteErinnerungTag, einstellungen, erinnerungen }) {
  const level = Number(stufe) || 0;
  if (level >= MAX_STUFE) return { stufe: null, ab: null, grund: 'max_stufe' };
  if (!isValidIsoDate(dueDate)) return { stufe: level + 1, ab: null, grund: 'keine_faelligkeit' };
  const naechste = level + 1;
  const tage = einstellungen.stufen[level].tage;
  if (level === 0) {
    const durch = !erinnerungen?.aktiv || Number(erinnerungAnzahl) >= Number(erinnerungen.maxAnzahl);
    if (!durch) return { stufe: naechste, ab: null, grund: 'erinnerungen_laufen' };
    const basis = spaeter(dueDate, isValidIsoDate(letzteErinnerungTag) ? letzteErinnerungTag : null);
    return { stufe: naechste, ab: addDays(basis, tage), grund: 'ok' };
  }
  const basis = spaeter(dueDate, isValidIsoDate(letzteMahnungTag) ? letzteMahnungTag : null);
  return { stufe: naechste, ab: addDays(basis, tage), grund: 'ok' };
}

/** Ist heute eine automatische Mahnung dran? Höchstens eine je Tag, nur überfällig. */
export function mahnungFaellig(o) {
  const { heute, dueDate, letzteMahnungTag } = o;
  if (!isValidIsoDate(dueDate) || heute <= dueDate) return false;
  if (isValidIsoDate(letzteMahnungTag) && letzteMahnungTag >= heute) return false;
  const r = mahnungAb(o);
  return r.grund === 'ok' && r.ab <= heute;
}

// ---------- Beträge ----------

/**
 * Beträge einer Mahnung zum Stichtag.
 * @param {object} o
 * @param {number} o.stufe  Stufe dieser Mahnung (1 bis 3)
 * @param {number} o.betragCent  zu zahlender Rechnungsbetrag
 * @param {{ datum: string, betragCent: number }[]} o.zahlungen  nicht gelöschte Zahlungen
 * @param {string} o.dueDate
 * @param {string} o.stichtag  Datum der Mahnung (letzter Zinstag)
 * @param {boolean} o.geschaeftskunde
 * @param {string|null} o.ersteMahnungTag  Tag der ersten Mahnung (Verzug spätestens am Tag danach, § 286 Abs. 1 BGB)
 * @param {object} o.einstellungen  mahnungenLesen()
 * @returns {{ stufe, betrag, bezahlt, offen, zinsen, satzBp, zinsenVon, zinsenBis, perioden, satzFehlt,
 *   pauschale, gebuehr, summe, zahlbarBis, geschaeftskunde }}
 *   gebuehr = Mahngebühren aller Stufen bis zu dieser. Bei Geschäftskunden mit Pauschale werden sie auf die
 *   Pauschale angerechnet (§ 288 Abs. 5 Satz 3 BGB): angesetzt wird nur, was über 40 Euro hinausgeht.
 */
export function mahnBetraege({ stufe, betragCent, zahlungen = [], dueDate, stichtag, geschaeftskunde, ersteMahnungTag = null, einstellungen }) {
  const bis = stichtag;
  const bezahlt = zahlungen.filter((z) => z.datum <= bis).reduce((s, z) => s + z.betragCent, 0);
  const offen = Math.max(0, betragCent - bezahlt);
  // Verzugsbeginn mit der ersten Mahnung (bei Stufe 1 ist das diese, also noch keine)
  const beginn = verzugsbeginn({ geschaeftskunde, dueDate, ersteMahnungTag: stufe > 1 ? ersteMahnungTag : null });
  const von = einstellungen.zinsen ? beginn : null;
  // Am Tag dieser Mahnung schon in Verzug? Sonst begründet erst diese Mahnung den Verzug.
  const imVerzug = isValidIsoDate(beginn) && beginn <= bis;
  const z = offen > 0
    ? verzugszinsen({
      betragCent, zahlungen, von, bis,
      aufschlagBp: geschaeftskunde ? AUFSCHLAG_GESCHAEFT_BP : AUFSCHLAG_VERBRAUCHER_BP,
    })
    : verzugszinsen({ betragCent: 0, von: null, bis, aufschlagBp: 0 });
  // Pauschale (§ 288 Abs. 5 BGB) erst, wenn der Schuldner in Verzug ist
  const pauschale = geschaeftskunde && einstellungen.pauschale && offen > 0 && imVerzug ? PAUSCHALE_CENT : 0;
  // Die Kosten der Mahnung, die den Verzug erst begründet, sind kein Verzugsschaden (§ 280 Abs. 2, § 286 BGB).
  // Die Gebühr der Stufe 1 zählt nur, wenn der Verzug schon vor der ersten Mahnung begonnen hat
  // (Geschäftskunde, 30 Tage nach Fälligkeit). Bei Verbrauchern also erst ab Stufe 2.
  const ersteTag = stufe > 1 ? ersteMahnungTag : bis;
  const ohneMahnung = verzugsbeginn({ geschaeftskunde, dueDate, ersteMahnungTag: null });
  const ersteImVerzug = isValidIsoDate(ohneMahnung) && isValidIsoDate(ersteTag) && ohneMahnung <= ersteTag;
  const gebuehrenSumme = einstellungen.stufen.slice(0, Math.min(stufe, MAX_STUFE))
    .reduce((s, g, i) => (i === 0 && !ersteImVerzug ? s : s + g.gebuehrCents), 0);
  const gebuehr = Math.max(0, gebuehrenSumme - pauschale);
  return {
    stufe,
    betrag: betragCent,
    bezahlt,
    offen,
    zinsen: z.zinsenCents,
    satzBp: z.satzBp,
    zinsenVon: z.von,
    zinsenBis: z.bis,
    perioden: z.perioden,
    satzFehlt: z.satzFehlt,
    pauschale,
    gebuehr,
    summe: offen + z.zinsenCents + pauschale + gebuehr,
    zahlbarBis: addDays(stichtag, einstellungen.zahlungszielTage),
    geschaeftskunde: Boolean(geschaeftskunde),
  };
}
