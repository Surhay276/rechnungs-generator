// Einfache Drosselung im Speicher (festes Zeitfenster je Schlüssel).
// Reicht für einen einzelnen Node-Prozess (Hostinger); bei mehreren Prozessen
// zählt jeder für sich.

/**
 * @param {{ limit: number, fensterMs: number, maxEintraege?: number, jetzt?: () => number }} opt
 */
export function erstelleDrossel({ limit, fensterMs, maxEintraege = 50_000, jetzt = Date.now }) {
  const eintraege = new Map();
  let naechstesAufraeumen = jetzt() + fensterMs;

  function aufraeumen(now = jetzt()) {
    for (const [schluessel, e] of eintraege) {
      if (now - e.start >= fensterMs) eintraege.delete(schluessel);
    }
    naechstesAufraeumen = now + fensterMs;
  }

  return {
    /** Zählt einen Versuch; true = erlaubt, false = zu viele. */
    versuch(schluessel) {
      const now = jetzt();
      if (now >= naechstesAufraeumen) aufraeumen(now);
      let e = eintraege.get(schluessel);
      if (!e || now - e.start >= fensterMs) {
        // Speicher begrenzen: im Notfall den ältesten Eintrag verwerfen
        if (!e && eintraege.size >= maxEintraege) eintraege.delete(eintraege.keys().next().value);
        e = { anzahl: 0, start: now };
        eintraege.set(schluessel, e);
      }
      e.anzahl += 1;
      return e.anzahl <= limit;
    },
    /** Sekunden bis zum Ende des Fensters (für Retry-After). */
    wartezeit(schluessel) {
      const e = eintraege.get(schluessel);
      if (!e) return 0;
      return Math.max(0, Math.ceil((e.start + fensterMs - jetzt()) / 1000));
    },
    aufraeumen,
    get groesse() { return eintraege.size; },
  };
}
