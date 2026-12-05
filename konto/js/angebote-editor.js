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
import { inhaltsHash, istLeererEntwurf } from './sync-logik.js';
import { plusMonate, alsAngebotDaten } from './angebote-felder.js';

export const REGISTER_KEY = 'saldwell:angebote:v1';
// Direkte Wege aus dem Konto (/?neu=angebot, /?neu=serie): web/js/start.js legt einen frischen Entwurf an
// und hinterlegt hier { weg, id, zeit } (sessionStorage). Die Brücke nimmt den Hinweis genau einmal.
export const NEU_KEY = 'saldwell:neu';
// Entwurf, aus dem gerade eine neue Serie entsteht (sessionStorage, übersteht das Neuladen nach dem Abgleich)
export const SERIE_KEY = 'saldwell:serie-entwurf';
export const NEU_MAX_MS = 120_000;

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

// ---------- Direkte Wege ----------
/**
 * Hinweis von web/js/start.js lesen. Nur gültig, wenn frisch und mit bekanntem Weg.
 * @returns {{ weg: 'angebot'|'serie'|'rechnung', id: string } | null}
 */
export function leseNeuHinweis(text, jetzt = Date.now(), maxAlter = NEU_MAX_MS) {
  try {
    const h = JSON.parse(text);
    if (!h || typeof h !== 'object' || !['angebot', 'serie', 'rechnung'].includes(h.weg)) return null;
    if (typeof h.id !== 'string' || !h.id) return null;
    const alter = jetzt - Number(h.zeit);
    if (!Number.isFinite(alter) || alter < 0 || alter > maxAlter) return null;
    return { weg: h.weg, id: h.id };
  } catch {
    return null;
  }
}

/**
 * Macht aus dem frischen Entwurf ein neues Angebot im Editor (wie ?angebot=, nur ohne Cloud-Fassung).
 * Der Entwurf verschwindet aus dem Speicherstand, außer er liegt schon in der Cloud (bekannt):
 * dann bleibt er, damit der Abgleich nichts löscht. Ein leeres Angebot wird erst nach der ersten
 * Eingabe hochgeladen; hat der Entwurf schon Inhalt, geht das Angebot gleich nach oben.
 * @returns {{ store, register } | null}  null, wenn der Entwurf nicht mehr offen ist
 */
export function neuesAngebotAusEntwurf(store, register, { entwurfId, id, nummer, jetzt = Date.now(), bekannt = false }) {
  const entwurf = store?.invoices?.find((i) => i?.id === entwurfId);
  if (!entwurf || store.currentId !== entwurfId || entwurf.status !== 'entwurf' || entwurf.lockedAt) return null;
  if (Object.hasOwn(register?.angebote ?? {}, entwurfId)) return null; // ist schon ein Angebot
  const daten = alsAngebotDaten(entwurf, { id, nummer, jetzt });
  const ohneEntwurf = bekannt ? store : { ...store, invoices: store.invoices.filter((i) => i.id !== entwurfId) };
  const ergebnis = fuegeAngebotEin(ohneEntwurf, { clientId: id, data: daten, version: null }, register);
  if (!bekannt) ergebnis.register.angebote[id].vorher = null;
  if (!istLeererEntwurf(daten)) ergebnis.register.angebote[id].h = null;
  return ergebnis;
}
