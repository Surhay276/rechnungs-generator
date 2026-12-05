// Reine Logik der Kundenseite (konto/kunden.html) ohne DOM: läuft im Browser und in Node (Tests).
// Ein Kunde hat dieselbe Form wie in der Gratis-App (emptyCustomer in web/js/store.js):
//   { id, name, street, zip, city, country, email, phone, vatId, reference, isPublic }
// Die API speichert ihn als data unter /api/kunden/:clientId (data.id muss gleich clientId sein).
// Prüfungen wie im Editor: shared/checks.js (ohne Abhängigkeiten, gleicher Pfad im Browser und in Node).
import {
  nameError, streetError, checkZip, cityError, isValidEmail, vatIdError, cleanVatId, leitwegIdError, looksLikeLeitwegId,
} from '../../shared/checks.js';

const e = encodeURIComponent;

export const ROUTEN = Object.freeze({
  ich: '/api/konto/ich',
  kunden: '/api/kunden',
  kunde: (id) => `/api/kunden/${e(id)}`,
  seite: '/konto/kunden.html',
  // Editor mit neuer Rechnung für diesen Kunden (wertet die Cloud-Brücke aus)
  rechnungSchreiben: (id) => `/?kunde=${e(id)}`,
  // Übersicht mit geöffnetem Umzug (CSV-Import)
  importieren: '/konto/einstellungen.html#umzug-karte',
});

export const PREISE_URL = '/konto/abo.html';
// Wie CLIENT_ID_MUSTER in server/daten/spalten.js
export const ID_MUSTER = /^[A-Za-z0-9_-]{1,64}$/;
// Längen wie im Server (kundenSpalten) und im Editor
export const MAX = Object.freeze({ name: 200, street: 150, zip: 10, city: 100, email: 254, phone: 40, vatId: 20, reference: 80 });

/** Leerer Kunde, gleiche Felder wie emptyCustomer() der Gratis-App. */
export const leererKunde = () => ({ id: null, name: '', street: '', zip: '', city: '', country: 'DE', email: '', phone: '', vatId: '', reference: '', isPublic: false });

const text = (w) => (w == null ? '' : String(w));

/** Gespeicherte Daten auf die bekannte Form bringen; unbekannte Felder bleiben erhalten. */
export function normalisiereKunde(data, id = null) {
  const d = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  const k = { ...leererKunde(), ...d };
  for (const f of ['name', 'street', 'zip', 'city', 'email', 'phone', 'vatId', 'reference']) k[f] = text(k[f]);
  k.country = text(k.country).toUpperCase() || 'DE';
  k.isPublic = Boolean(k.isPublic);
  k.id = id ?? (d.id == null ? null : String(d.id));
  return k;
}

const vergleich = new Intl.Collator('de', { sensitivity: 'base', numeric: true });

/** GET /api/kunden → [{ id, data, version, updatedAt }], nach Namen sortiert. */
export function mapKunden(antwort) {
  const zeilen = Array.isArray(antwort?.kunden) ? antwort.kunden : [];
  return zeilen
    .filter((z) => z && ID_MUSTER.test(String(z.clientId ?? '')))
    .map((z) => ({
      id: String(z.clientId),
      data: normalisiereKunde(z.data, String(z.clientId)),
      version: Number.isSafeInteger(z.version) ? z.version : null,
      updatedAt: z.updatedAt ?? null,
    }))
    .sort((a, b) => vergleich.compare(a.data.name, b.data.name) || a.id.localeCompare(b.id));
}

/** Für die Suche: klein, ohne Akzente, ß als ss. */
export const suchform = (w) => text(w).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ß/g, 'ss').trim();

/** Kunden nach Suchtext filtern: alle Wörter müssen in Name, Ort, PLZ, Straße, E-Mail oder USt-IdNr. vorkommen. */
export function filtereKunden(liste, suchtext) {
  const woerter = suchform(suchtext).split(/\s+/).filter(Boolean);
  if (!woerter.length) return liste;
  return liste.filter(({ data: k }) => {
    const heu = suchform([k.name, k.city, k.zip, k.street, k.email, k.phone, k.vatId, k.reference].join(' '));
    return woerter.every((w) => heu.includes(w));
  });
}

/** Bis zu zwei Anfangsbuchstaben für das runde Zeichen („Studio Nord“ → „SN“). */
export function initialen(name) {
  const teile = text(name).trim().split(/[\s&+/-]+/).map((t) => t.replace(/[^\p{L}\d]/gu, '')).filter(Boolean);
  if (!teile.length) return '?';
  const a = [...teile[0]][0] ?? '';
  const b = teile.length > 1 ? [...teile[teile.length - 1]][0] ?? '' : [...teile[0]][1] ?? '';
  return (a + (teile.length > 1 ? b : '')).toUpperCase() || '?';
}

/** „12345 Ort“ und bei Ausland das Land („1010 Wien, Österreich“). */
export function ortZeile(k, landName = (c) => c) {
  const ort = [k.zip, k.city].map((t) => text(t).trim()).filter(Boolean).join(' ');
  const land = k.country && k.country !== 'DE' ? landName(k.country) : '';
  return [ort, land].filter(Boolean).join(', ');
}

/** Unterzeile in der Liste wie in einer Kontaktliste: „50667 Köln · info@firma.de“ (leere Teile fallen weg). */
export function unterzeile(k, landName = (c) => c) {
  return [ortZeile(k, landName), text(k.email).trim()].filter(Boolean).join(' · ');
}

/** Zusammenfassung unter dem Titel. */
export function anzahlText(gesamt, treffer = gesamt) {
  if (treffer !== gesamt) return treffer === 1 ? `1 von ${gesamt} Kunden` : `${treffer} von ${gesamt} Kunden`;
  return gesamt === 1 ? '1 Kunde' : `${gesamt} Kunden`;
}

/** Formularwerte säubern (Leerzeichen, Großschreibung der Kennungen). */
export function saeubere(werte) {
  const t = (f) => text(werte?.[f]).trim().replace(/\s+/g, ' ');
  const vatId = t('vatId');
  return {
    name: t('name'),
    street: t('street'),
    zip: t('zip').toUpperCase(),
    city: t('city'),
    country: (t('country') || 'DE').toUpperCase(),
    email: t('email'),
    phone: t('phone'),
    vatId: vatId ? cleanVatId(vatId) : '',
    reference: t('reference'),
    isPublic: Boolean(werte?.isPublic),
  };
}

/**
 * Prüft die Eingaben. Pflicht ist nur der Name; die Adresse wird geprüft, sobald etwas drinsteht
 * (der Editor verlangt sie spätestens auf der Rechnung, § 14 UStG).
 * @returns {Record<string,string>} Feld → Meldung (leer, wenn alles passt)
 */
export function pruefeKunde(werte) {
  const k = saeubere(werte);
  const f = {};
  if (!k.name) f.name = 'Bitte gib den Namen oder die Firma an.';
  else f.name = nameError(k.name) ?? undefined;
  if (k.street) f.street = streetError(k.street) ?? undefined;
  if (k.zip) f.zip = checkZip(k.zip, k.country) ?? undefined;
  else if (k.street || k.city) f.zip = 'Bitte gib die Postleitzahl an.';
  if (k.city) f.city = cityError(k.city) ?? undefined;
  else if (k.street || k.zip) f.city = 'Bitte gib den Ort an.';
  if (k.email && (!isValidEmail(k.email) || k.email.length > MAX.email)) f.email = 'Diese E-Mail-Adresse ist ungültig, z. B. „name@firma.de“.';
  if (k.phone && (k.phone.length > MAX.phone || !/^[+\d][\d\s/()-]{3,}$/.test(k.phone))) f.phone = 'Diese Telefonnummer stimmt nicht, z. B. „0171 1234567“.';
  if (k.vatId) f.vatId = vatIdError(k.vatId) ?? undefined;
  if (k.reference && (k.isPublic || looksLikeLeitwegId(k.reference))) f.reference = leitwegIdError(k.reference) ?? undefined;
  if (k.isPublic && !k.reference) f.reference = 'Behörden brauchen eine Leitweg-ID, z. B. 04011000-1234512345-06.';
  for (const [feld, max] of Object.entries(MAX)) {
    if (!f[feld] && k[feld].length > max) f[feld] = `Das ist zu lang (höchstens ${max} Zeichen).`;
  }
  for (const feld of Object.keys(f)) if (!f[feld]) delete f[feld];
  return f;
}

/** Neue Kunden-ID wie newId() der Gratis-App. */
export function neueId(zufall = globalThis.crypto) {
  const id = zufall?.randomUUID?.() ?? `id-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  return id;
}

/**
 * Körper für PUT /api/kunden/:id. Bei einem bestehenden Kunden bleiben unbekannte Felder erhalten
 * und die Version geht mit (optimistische Sperre); ein neuer Kunde schickt keine Version.
 * @param {object} werte Formularwerte
 * @param {{ id: string, alt?: { data: object, version: number|null } }} opts
 */
export function kundeZuBody(werte, { id, alt = null }) {
  const data = { ...(alt?.data ?? leererKunde()), ...saeubere(werte), id };
  return alt?.version != null ? { data, version: alt.version } : { data };
}

/** Text bei erreichter Kundengrenze (402): ruhig, nichts geht verloren. */
export function grenzeHinweis(err) {
  if (err?.status !== 402) return null;
  const roh = typeof err.daten?.upgradeUrl === 'string' ? err.daten.upgradeUrl : '';
  const url = /^\/konto\/abo\.html(\?plan=(plus|pro))?$/.test(roh) || roh.startsWith('https://') ? roh : PREISE_URL;
  const grenze = Number.isSafeInteger(err.daten?.grenze) ? err.daten.grenze : null;
  const anfang = grenze ? `In deinem Tarif passen ${grenze} Kunden ins Konto.` : 'In deinem Tarif ist die Kundenliste voll.';
  return {
    text: `${anfang} Alle gespeicherten Kunden und Rechnungen bleiben, wie sie sind.`,
    url,
    link: 'Tarife ansehen',
  };
}

/** Meldung für einen Fehler, ohne Technik. */
export function fehlerText(err, standard = 'Das hat nicht geklappt. Bitte versuch es gleich noch einmal.') {
  if (!err) return standard;
  if (err.status === 0) return 'Keine Verbindung. Prüf dein Internet und versuch es noch einmal.';
  if (err.status === 402) return grenzeHinweis(err).text;
  if (err.status === 403) return 'Dafür fehlen dir in dieser Firma die Rechte.';
  if (err.status === 404) return 'Diesen Kunden gibt es nicht mehr. Lade die Seite neu.';
  if (err.status === 409) return 'Der Kunde wurde inzwischen woanders geändert. Lade die Seite neu und versuch es noch einmal.';
  if (err.status === 429) return 'Kurz durchatmen: zu viele Anfragen. Versuch es in einer Minute noch einmal.';
  if (err.status > 0 && err.status < 500 && err.message && !/^Fehler \d+$/.test(err.message)) return err.message;
  return standard;
}

/**
 * ?kunde=<id> im Editor: neue Rechnung für diesen Kunden, wie „Neue Rechnung“ und die Kundenauswahl der App.
 * Ein leerer Entwurf (ohne Kunde und Positionen) wird wiederverwendet, damit keine leeren Entwürfe entstehen.
 * Angebote im Editor (Angebots-Register der Cloud-Brücke) sind nie ein freier Entwurf, auch wenn sie leer sind:
 * sonst würde aus einem frisch angelegten Angebot still die Rechnung für den Kunden.
 * @param {object} store Speicherstand der App (wird nicht verändert)
 * @param {string} kundeId
 * @param {{ neueRechnung: (store: object) => object, leererKunde?: () => object, istLeer?: (inv: object) => boolean,
 *   angebote?: Set<string> }} hilfen angebote: ids der Angebote im Speicherstand (angebotIds aus angebote-editor.js)
 * @returns {object|null} neuer Speicherstand oder null (Kunde unbekannt)
 */
export function rechnungFuerKunde(store, kundeId, { neueRechnung, leererKunde: leer = leererKunde, istLeer = () => false, angebote = new Set() }) {
  if (!store || !Array.isArray(store.invoices) || !ID_MUSTER.test(String(kundeId ?? ''))) return null;
  const kunde = (store.customers ?? []).find((c) => c?.id === kundeId);
  if (!kunde) return null;
  const s = { ...store, invoices: [...store.invoices] };
  const frei = s.invoices.findIndex((i) => (i?.kind ?? 'invoice') === 'invoice' && !angebote.has(i?.id) && istLeer(i));
  const basis = frei >= 0 ? s.invoices[frei] : neueRechnung(s);
  const inv = { ...basis, customer: { ...leer(), ...kunde } };
  if (frei >= 0) s.invoices[frei] = inv; else s.invoices.push(inv);
  s.currentId = inv.id;
  return s;
}
