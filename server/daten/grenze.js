// Monatsgrenzen für die Free-Grenze: Der Monat zählt nach deutscher Zeit
// (Europe/Berlin), gespeichert wird in UTC. Reine Funktionen ohne Abhängigkeiten.
//
// Sommerzeit nach EU-Regel: vom letzten Sonntag im März 01:00 UTC bis zum
// letzten Sonntag im Oktober 01:00 UTC gilt UTC+2 (MESZ), sonst UTC+1 (MEZ).
// Der Monatserste 00:00 liegt nie in einer Umstellung (die ist immer am
// letzten Sonntag), daher gilt am Monatsersten: April bis Oktober MESZ, sonst MEZ.

export const FREE_GRENZE = 5;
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

/** Grenze für einen Tarif: 5 bei free, sonst keine (null). */
export const grenzeFuer = (plan) => (plan === 'free' ? FREE_GRENZE : null);
