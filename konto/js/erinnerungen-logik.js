// Reine Logik für den Reiter „Erinnerungen“ der Seite Einstellungen (konto/einstellungen.html)
// und die kurze Zeile auf der Seite Rechnungen. Ohne DOM, mit node --test prüfbar.
// Statt drei Zahlenfeldern wählt man einen Rhythmus; eigene Werte bleiben möglich.

/** Rhythmen für Zahlungserinnerungen: erste nach Tagen, danach alle Tage, höchstens Anzahl. */
export const RHYTHMEN = Object.freeze([
  { id: 'sanft', text: 'Nach 7 Tagen, dann alle 14 Tage', tageNachFaelligkeit: 7, abstandTage: 14, maxAnzahl: 2 },
  { id: 'normal', text: 'Nach 3 Tagen, dann jede Woche', tageNachFaelligkeit: 3, abstandTage: 7, maxAnzahl: 2 },
  { id: 'zuegig', text: 'Nach 1 Tag, dann alle 5 Tage', tageNachFaelligkeit: 1, abstandTage: 5, maxAnzahl: 3 },
]);

/** Passender Rhythmus zu gespeicherten Werten, sonst 'eigen'. */
export function rhythmusVon(e) {
  const r = RHYTHMEN.find((x) => x.tageNachFaelligkeit === e?.tageNachFaelligkeit && x.abstandTage === e?.abstandTage && x.maxAnzahl === e?.maxAnzahl);
  return r ? r.id : 'eigen';
}

/** Werte eines Rhythmus (für 'eigen' null). */
export function rhythmusWerte(id) {
  const r = RHYTHMEN.find((x) => x.id === id);
  return r ? { tageNachFaelligkeit: r.tageNachFaelligkeit, abstandTage: r.abstandTage, maxAnzahl: r.maxAnzahl } : null;
}

/** Eigener Rhythmus in einem Satz („Nach 4 Tagen, dann alle 10 Tage, höchstens 3-mal“). */
export function eigenerText(e) {
  const tage = (n) => (n === 1 ? '1 Tag' : `${n} Tagen`);
  return `Nach ${tage(e.tageNachFaelligkeit)}, dann alle ${e.abstandTage === 1 ? 'Tage' : `${e.abstandTage} Tage`}, höchstens ${e.maxAnzahl}-mal`;
}

/**
 * Kurzer Stand für die Seite Rechnungen.
 * @param {{ aktiv: boolean }|null} erinnerungen  null = nicht im Tarif oder nicht geladen
 * @param {{ aktiv: boolean, erlaubt?: boolean }|null} mahnungen
 */
export function kurzText(erinnerungen, mahnungen) {
  const teile = [];
  if (erinnerungen) teile.push(`Erinnerungen ${erinnerungen.aktiv ? 'an' : 'aus'}`);
  if (mahnungen && mahnungen.erlaubt !== false) teile.push(`Mahnungen ${mahnungen.aktiv ? 'an' : 'aus'}`);
  return teile.length ? teile.join(', ') : 'Mit Saldwell Plus';
}
