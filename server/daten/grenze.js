// Monatsgrenzen für die Free-Grenze: Der Monat zählt nach deutscher Zeit
// (Europe/Berlin), gespeichert wird in UTC. Reine Funktionen ohne Abhängigkeiten.
//
// Sommerzeit nach EU-Regel: vom letzten Sonntag im März 01:00 UTC bis zum
// letzten Sonntag im Oktober 01:00 UTC gilt UTC+2 (MESZ), sonst UTC+1 (MEZ).
// Der Monatserste 00:00 liegt nie in einer Umstellung (die ist immer am
// letzten Sonntag), daher gilt am Monatsersten: April bis Oktober MESZ, sonst MEZ.

// Grenzen je Tarif (Surhay, 04.12.2026): abgeschlossene Rechnungen im Monat
// Free 3, Plus 200, Pro 800. Dazu Schutz gegen Überflutung der Datenbank:
// offene Entwürfe, Kunden und importierte Rechnungen je Firma.
export const GRENZEN = Object.freeze({
  free: Object.freeze({ rechnungenMonat: 3, entwuerfe: 20, kunden: 200, importRechnungen: 100 }),
  plus: Object.freeze({ rechnungenMonat: 200, entwuerfe: 500, kunden: 5000, importRechnungen: 10_000 }),
  pro: Object.freeze({ rechnungenMonat: 800, entwuerfe: 2000, kunden: 20_000, importRechnungen: 50_000 }),
});
export const FREE_GRENZE = GRENZEN.free.rechnungenMonat;
/** Alle Grenzen eines Tarifs; unbekannter Tarif = Free. */
export const grenzenFuer = (plan) => (Object.hasOwn(GRENZEN, plan) ? GRENZEN[plan] : GRENZEN.free);
/** Nächster Tarif für den Upgrade-Hinweis (null bei Pro). */
const NAECHSTER = Object.freeze({ free: 'plus', plus: 'pro' });
export const naechsterTarif = (plan) => (Object.hasOwn(NAECHSTER, plan) ? NAECHSTER[plan] : null);
const STUNDE = 3_600_000;

/** Letzter Sonntag eines Monats (monat 1..12) als Tag im Monat. */
function letzterSonntag(jahr, monat) {
  const letzter = new Date(Date.UTC(jahr, monat, 0)); // Tag 0 des Folgemonats
  return letzter.getUTCDate() - letzter.getUTCDay();
}

/** true, wenn zum UTC-Zeitpunkt in Berlin Sommerzeit gilt. */
export function istSommerzeit(zeitpunkt) {
  const t = zeitpunkt instanceof Date ? zeitpunkt.getTime() : Number(zeitpunkt);
  const jahr = new Date(t).getUTCFullYear();
  const beginn = Date.UTC(jahr, 2, letzterSonntag(jahr, 3), 1);
  const ende = Date.UTC(jahr, 9, letzterSonntag(jahr, 10), 1);
  return t >= beginn && t < ende;
}

/** Abstand Berlin zu UTC in Millisekunden zum Zeitpunkt. */
export function berlinVersatz(zeitpunkt) {
  return (istSommerzeit(zeitpunkt) ? 2 : 1) * STUNDE;
}

/** Monatserster 00:00 Berliner Zeit als UTC-Zeitpunkt (monat 1..12, Überlauf erlaubt). */
export function monatsanfangUtc(jahr, monat) {
  const j = jahr + Math.floor((monat - 1) / 12);
  const m = ((monat - 1) % 12 + 12) % 12 + 1;
  const sommer = m >= 4 && m <= 10;
  return new Date(Date.UTC(j, m - 1, 1) - (sommer ? 2 : 1) * STUNDE);
}

/**
 * Monat in Berlin, in den der Zeitpunkt fällt.
 * @returns {{ monat: string, von: Date, bis: Date }} monat 'YYYY-MM', von inklusive, bis exklusive (UTC)
 */
export function berlinerMonat(zeitpunkt = new Date()) {
  const t = zeitpunkt instanceof Date ? zeitpunkt.getTime() : Number(zeitpunkt);
  const lokal = new Date(t + berlinVersatz(t));
  const jahr = lokal.getUTCFullYear();
  const monat = lokal.getUTCMonth() + 1;
  return {
    monat: `${String(jahr).padStart(4, '0')}-${String(monat).padStart(2, '0')}`,
    von: monatsanfangUtc(jahr, monat),
    bis: monatsanfangUtc(jahr, monat + 1),
  };
}

/** Abgeschlossene Rechnungen pro Monat für den Tarif. */
export const grenzeFuer = (plan) => grenzenFuer(plan).rechnungenMonat;
