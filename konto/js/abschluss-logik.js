// Reine Logik rund um den Abschluss im Editor (Cloud-Brücke, konto/js/bruecke-abschluss.js):
// Vorprüfung vor dem lokalen Abschluss (Monatsgrenze, Nummer, Storno-Bezug, Prüf-Ampel), Hinweise zu
// Ablehnungen beim Abgleich und die Wege nach dem Export (Senden mit Saldwell, Storno aus der Liste).
// Ohne DOM und ohne fetch, mit node --test prüfbar (server/test/bruecke-abschluss.test.js).
import { TARIFE, NAECHSTER, ABO_URL, sichereUpgradeUrl } from './tarife.js';
import { sendenUrl } from './senden-logik.js';

export const ROUTEN_ABSCHLUSS = Object.freeze({
  vorpruefung: '/api/rechnungen/vorpruefung',
  ampel: '/api/ampel',
});

/** So lange wartet „Abschließen“ höchstens auf die Vorprüfung; danach geht es ohne weiter (offline). */
export const VORAB_MS = 4000;

const text = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));

/** Body für POST /api/rechnungen/vorpruefung aus der Rechnung im Editor. */
export function vorpruefungBody(inv) {
  const body = { id: text(inv?.id), nummer: text(inv?.number).trim(), kind: inv?.kind === 'storno' ? 'storno' : 'invoice' };
  if (body.kind === 'storno') body.referenz = text(inv?.reference?.number).trim();
  return body;
}

/** Rote Punkte der Prüf-Ampel (Antwort von POST /api/ampel), höchstens fünf. */
export function rotePunkte(ampel) {
  if (ampel?.stufe !== 'rot' || !Array.isArray(ampel.punkte)) return [];
  return ampel.punkte
    .filter((p) => p?.stufe === 'rot')
    .map((p) => ({ titel: text(p.titel ?? p.title ?? p.feld).trim(), feld: text(p.feld ?? p.field) }))
    .filter((p) => p.titel)
    .slice(0, 5);
}

/**
 * Was die Vorprüfung ergibt. Fehlt eine Antwort (offline, Fehler, Zeit um), blockiert sie nichts.
 * Reihenfolge: Monatsgrenze, Storno-Bezug, Nummer, Ampel.
 * @param {{ vorpruefung?: object|null, ampel?: object|null }} p
 * @returns {{ art: 'ok' } | { art: 'grenze', plan, grenze, upgradeUrl } | { art: 'storno', meldung }
 *   | { art: 'nummer', nummer, vorschlag } | { art: 'ampel', punkte }}
 */
export function bewerteVorab({ vorpruefung = null, ampel = null } = {}) {
  const v = vorpruefung;
  if (v && v.grenzeOk === false) {
    const plan = TARIFE[v.plan] ? v.plan : 'free';
    return {
      art: 'grenze',
      plan,
      grenze: Number.isInteger(v.grenze) ? v.grenze : TARIFE[plan].grenze,
      upgradeUrl: sichereUpgradeUrl(v.upgradeUrl, ABO_URL),
    };
  }
  if (v?.storno && v.storno.ok === false) return { art: 'storno', meldung: text(v.storno.meldung) };
  if (v && v.nummerFrei === false && !v.nummerFehler) {
    return { art: 'nummer', nummer: text(v.nummer), vorschlag: text(v.vorschlag) || null };
  }
  const punkte = rotePunkte(ampel);
  if (punkte.length) return { art: 'ampel', punkte };
  return { art: 'ok' };
}

/** Titel, Text und Weg für den Hinweis „Monatsgrenze erreicht“ vor dem Abschluss. */
export function grenzeHinweis({ plan, grenze, upgradeUrl }) {
  const anfang = `Du hast diesen Monat schon ${grenze} Rechnungen abgeschlossen. Die Rechnung bleibt ein Entwurf, es entsteht kein PDF mit fester Nummer.`;
  const naechster = NAECHSTER[plan];
  if (!naechster) {
    return {
      titel: 'Monatsgrenze erreicht',
      text: `${anfang} Wenn du mehr brauchst, schreib uns an kontakt@saldwell.com.`,
      link: { href: 'mailto:kontakt@saldwell.com', text: 'E-Mail schreiben' },
    };
  }
  const n = TARIFE[naechster];
  return {
    titel: 'Monatsgrenze erreicht',
    text: `${anfang} Mit ${n.name} schließt du bis zu ${n.grenze} Rechnungen im Monat ab.`,
    link: { href: upgradeUrl || ABO_URL, text: `${n.name} ansehen` },
  };
}

/** Hinweis „Nummer schon vergeben“ mit Vorschlag aus dem Nummernkreis. */
export function nummerHinweis({ nummer, vorschlag }) {
  return {
    titel: 'Nummer schon vergeben',
    text: vorschlag
      ? `Die Rechnungsnummer ${nummer} hast du schon für eine andere Rechnung verwendet. Die nächste freie Nummer ist ${vorschlag}.`
      : `Die Rechnungsnummer ${nummer} hast du schon für eine andere Rechnung verwendet. Gib der Rechnung eine andere Nummer.`,
    knopf: vorschlag ? `Mit ${vorschlag} abschließen` : null,
  };
}

/**
 * Hinweis, wenn der Server den Abschluss einer Rechnung beim Abgleich ablehnt (400/409).
 * Die Rechnung bleibt im Browser abgeschlossen, aber nicht in der Cloud.
 * @returns {string|null} null: kein Abschluss oder kein bekannter Fall (dann bleibt es wie bisher still)
 */
export function ablehnungHinweis({ status, code, meldung }, inv) {
  if (inv?.status !== 'erstellt') return null;
  if (status !== 400 && status !== 409) return null;
  const nummer = text(inv.number).trim();
  const storno = inv.kind === 'storno';
  const wer = `${storno ? 'Stornorechnung' : 'Rechnung'}${nummer ? ` ${nummer}` : ''}`;
  const ende = 'Sie bleibt in deinem Browser gespeichert.';
  switch (code) {
    case 'number_taken':
      return `${wer} ist nicht in der Cloud: Die Nummer ist dort schon vergeben. Leg im Ordner eine Kopie mit neuer Nummer an und schließ sie ab. ${ende}`;
    case 'number_missing':
      return `${wer} ist nicht in der Cloud: Sie hat keine Rechnungsnummer. Leg im Ordner eine Kopie mit Nummer an und schließ sie ab. ${ende}`;
    case 'number_too_long':
      return `${wer} ist nicht in der Cloud: Die Nummer hat mehr als 64 Zeichen. Leg im Ordner eine Kopie mit kürzerer Nummer an und schließ sie ab. ${ende}`;
    case 'storno_reference_missing':
    case 'already_cancelled':
      return `${wer} ist nicht in der Cloud. ${text(meldung).trim() || 'Der Bezug auf die stornierte Rechnung passt nicht.'} ${ende}`;
    case 'conflict':
    case 'locked':
      return null; // regelt der Abgleich selbst
    default:
      return `${wer} ist nicht in der Cloud: ${text(meldung).trim() || 'Der Server hat sie abgelehnt.'} ${ende}`;
  }
}

/** Adresse der Sende-Seite direkt nach dem Abschluss: frisch=1 lässt senden.html kurz auf den Abgleich warten. */
export const sendenNachAbschluss = (clientId) => [sendenUrl(clientId), ['frisch', '1'].join('=')].join('&');

/** Beschriftung des Knopfs im Fenster „Deine Rechnung ist fertig“. */
export const sendenKnopfText = (inv) => (inv?.kind === 'storno' ? 'Stornorechnung mit Saldwell senden' : 'Mit Saldwell senden');

/** Darf der Knopf „Mit Saldwell senden“ erscheinen? Nur abgeschlossene Rechnungen mit gültiger ID. */
export const kannMitSaldwellSenden = (inv) => Boolean(inv?.status === 'erstellt' && /^[A-Za-z0-9_-]{1,64}$/.test(text(inv?.id)));

/**
 * Storno aus der Konto-Rechnungsliste (/?storno=<clientId>): Was ist zu tun?
 * @returns {{ art: 'starten' } | { art: 'schon', meldung } | { art: 'nicht', meldung }}
 */
export function stornoLage(store, clientId) {
  const inv = store?.invoices?.find((i) => i?.id === clientId);
  if (!inv) return { art: 'nicht', meldung: 'Die Rechnung ist in diesem Browser noch nicht da. Lade die Seite gleich noch einmal.' };
  if (inv.status !== 'erstellt') return { art: 'nicht', meldung: 'Nur abgeschlossene Rechnungen lassen sich stornieren. Einen Entwurf kannst du einfach ändern.' };
  if (inv.kind === 'storno') return { art: 'nicht', meldung: 'Eine Stornorechnung lässt sich nicht noch einmal stornieren.' };
  const nummer = text(inv.number).trim();
  const schon = store.invoices.some((o) => o?.kind === 'storno' && o.id !== inv.id && text(o.reference?.number).trim() === nummer);
  if (schon) return { art: 'schon', meldung: `Zu ${nummer} gibt es schon eine Stornorechnung. Du findest sie im Ordner.` };
  return { art: 'starten' };
}
