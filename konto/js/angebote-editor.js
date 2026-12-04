// Angebote im Editor der Gratis-App: reine Logik der Cloud-Brücke (ohne DOM, ohne fetch).
// Läuft im Browser (bruecke-plus.js, cloud-bruecke.js) und in Node (server/test/bruecke-plus.test.js).
//
// Idee: Der Editor kennt nur Rechnungen. Ein Angebot wird zum Bearbeiten als Eintrag in den Speicherstand
// der App ('rechnungen:v3') gelegt und hier im Register gemerkt. Die Brücke lädt diese Einträge NICHT
// nach /api/rechnungen hoch, sondern nach /api/angebote, und nimmt sie wieder heraus, sobald das Angebot
// nicht mehr offen ist (beim nächsten Laden des Editors oder über „Fertig“).
//
// Register (localStorage 'saldwell:angebote:v1'):
//   { nutzer, angebote: { <clientId>: { v, h, vorher } } }
//   v = Cloud-Version, h = Inhalts-Hash beim letzten Abgleich, vorher = currentId vor dem Öffnen.
import { inhaltsHash } from './sync-logik.js';
import { plusMonate } from './angebote-felder.js';

export const REGISTER_KEY = 'saldwell:angebote:v1';

export const leeresRegister = (nutzer = null) => ({ nutzer, angebote: {} });

/** Register lesen; bei anderem Nutzer oder Unsinn leer anfangen. */
export function ladeRegister(text, nutzer) {
  try {
    const r = JSON.parse(text);
    if (r && typeof r === 'object' && r.nutzer === nutzer && r.angebote && typeof r.angebote === 'object') {
      return { nutzer, angebote: { ...r.angebote } };
    }
  } catch { /* leer anfangen */ }
  return leeresRegister(nutzer);
}

export const angebotIds = (register) => new Set(Object.keys(register?.angebote ?? {}));

/** Speicherstand ohne die Angebote (für den Abgleich der Rechnungen). Flache Kopie. */
export function ohneAngebote(store, register) {
  const ids = angebotIds(register);
  if (!ids.size || !store) return store;
  return { ...store, invoices: (store.invoices ?? []).filter((i) => !ids.has(i?.id)) };
}

/** Ist gerade ein Angebot im Editor offen? Liefert dessen id oder null. */
export function offenesAngebot(store, register) {
  const id = store?.currentId;
  return id && Object.hasOwn(register?.angebote ?? {}, id) && (store.invoices ?? []).some((i) => i?.id === id) ? id : null;
}

/**
 * Legt ein Angebot aus der Cloud (GET /api/angebote/:id) in den Speicherstand und macht es zum offenen Eintrag.
 * @returns {{ store, register }} neue Objekte; Eingaben bleiben unverändert
 */
export function fuegeAngebotEin(store, angebot, register) {
  const s = structuredClone(store);
  const r = structuredClone(register);
  const id = angebot.clientId;
  const daten = { ...angebot.data, id };
  const idx = s.invoices.findIndex((i) => i.id === id);
  const alt = r.angebote[id];
  if (idx >= 0) s.invoices[idx] = daten;
  else s.invoices.push(daten);
  const vorher = s.currentId !== id ? s.currentId : alt?.vorher ?? null;
  s.currentId = id;
  r.angebote[id] = { v: angebot.version ?? null, h: inhaltsHash(daten), vorher };
  return { store: s, register: r };
}

/** Angebote im Speicherstand, die sich seit dem letzten Abgleich geändert haben. */
export function angebotAenderungen(store, register) {
  const liste = [];
  for (const inv of store?.invoices ?? []) {
    const g = register?.angebote?.[inv?.id];
    if (!g) continue;
    const hash = inhaltsHash(inv);
    if (hash !== g.h) liste.push({ id: inv.id, data: inv, version: g.v ?? null, hash });
  }
  return liste;
}

/** Nimmt ein Angebot aus dem Speicherstand und stellt den vorher offenen Eintrag wieder her. */
export function entferneAngebot(store, register, id) {
  const s = structuredClone(store);
  const r = structuredClone(register);
  const vorher = r.angebote[id]?.vorher;
  s.invoices = s.invoices.filter((i) => i.id !== id);
  delete r.angebote[id];
  if (s.currentId === id || !s.invoices.some((i) => i.id === s.currentId)) {
    s.currentId = s.invoices.some((i) => i.id === vorher) ? vorher : (s.invoices[0]?.id ?? null);
  }
  return { store: s, register: r };
}

/**
 * Aufräumen beim Laden des Editors: Angebote, die nicht mehr offen sind und keine ungespeicherten
 * Änderungen haben, verlassen den Speicherstand. Register-Einträge ohne Gegenstück verschwinden.
 * @param {string|null} behalten  id, die offen bleiben soll (z. B. gerade per ?angebot= geöffnet)
 * @returns {{ store, register, geaendert: boolean }}
 */
export function raeumeAngeboteAuf(store, register, behalten = null) {
  let s = store;
  let r = structuredClone(register);
  let geaendert = false;
  for (const [id, g] of Object.entries(r.angebote)) {
    const inv = s.invoices.find((i) => i.id === id);
    if (!inv) { delete r.angebote[id]; continue; }
    if (id === behalten || id === s.currentId) continue;
    if (inhaltsHash(inv) !== g.h) continue; // erst hochladen, dann beim nächsten Mal heraus
    ({ store: s, register: r } = entferneAngebot(s, r, id));
    geaendert = true;
  }
  return { store: s, register: r, geaendert };
}

/** Nach dem Hochladen: neue Version und Hash merken. */
export function merkeHochgeladen(register, id, version, hash) {
  const r = structuredClone(register);
  if (r.angebote[id]) r.angebote[id] = { ...r.angebote[id], v: version ?? r.angebote[id].v, h: hash };
  return r;
}

/** Ist die Rechnung in der Cloud und dort auf dem gleichen Stand? Dann reicht { vonRechnung }. */
export function liegtInCloud(inv, gemerkt) {
  const g = gemerkt?.rechnungen?.[inv?.id];
  return Boolean(g && g.v != null && g.h === inhaltsHash(inv));
}

/** Ein Vorschlag für die Serie aus der Rechnung: Name, Start, Empfänger. */
export function serienVorschlag(inv, heute) {
  const kunde = String(inv?.customer?.name ?? '').trim();
  // Die offene Rechnung ist die erste: die nächste kommt einen Monat später (frühestens heute)
  const naechste = /^\d{4}-\d{2}-\d{2}$/.test(String(inv?.date ?? '')) ? plusMonate(inv.date, 1) : '';
  const start = naechste && naechste > heute ? naechste : heute;
  return {
    name: kunde || 'Wiederkehrende Rechnung',
    intervall: 'monat',
    naechstesDatum: start,
    endDatum: '',
    modus: 'entwurf',
    empfaenger: String(inv?.customer?.email ?? '').trim(),
  };
}
