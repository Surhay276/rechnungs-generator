// E-Rechnungs-Leser: Verlauf im sessionStorage. Nur Dateiname, Dateiart und Ergebnis, nie Rechnungsinhalte.
// Der Eintrag lebt so lange wie der Tab: Neuladen behält ihn, Schließen löscht ihn.
export const HISTORY_KEY = 'saldwell-reader-verlauf';
export const MAX_HISTORY = 10;
const STATUS = ['ok', 'warning', 'error'];
const KINDS = ['xml', 'pdf', ''];

/** Kurzer Eintrag aus einem Ergebnis von analyze(). */
export function toEntry(r) {
  const status = r?.ok ? r.result?.summary?.status : 'error';
  const ext = /\.(xml|pdf)$/i.exec(r?.fileName || '')?.[1]?.toLowerCase() || '';
  return {
    name: String(r?.fileName || '').slice(0, 200),
    kind: KINDS.includes(r?.source) && r?.source ? r.source : ext,
    status: STATUS.includes(status) ? status : 'error',
  };
}

/** Gespeicherte Einträge lesen; alles Unerwartete wird verworfen. */
export function loadHistory(storage) {
  try {
    const list = JSON.parse(storage?.getItem(HISTORY_KEY) || '[]');
    if (!Array.isArray(list)) return [];
    return list
      .filter((e) => e && typeof e.name === 'string' && STATUS.includes(e.status) && KINDS.includes(e.kind ?? ''))
      .slice(0, MAX_HISTORY)
      .map((e) => ({ name: e.name.slice(0, 200), kind: e.kind || '', status: e.status }));
  } catch {
    return [];
  }
}

/** Einträge speichern (neueste zuerst). Ohne Speicher (privater Modus, gesperrt) passiert einfach nichts. */
export function saveHistory(storage, entries) {
  try {
    if (!entries.length) storage?.removeItem(HISTORY_KEY);
    else storage?.setItem(HISTORY_KEY, JSON.stringify(entries.slice(0, MAX_HISTORY).map(({ name, kind, status }) => ({ name, kind, status }))));
  } catch { /* Speicher voll oder gesperrt: Verlauf bleibt nur auf der Seite */ }
}
