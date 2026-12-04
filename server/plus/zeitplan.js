// Zeitplan für Hintergrundarbeiten der Plus-Funktionen (Erinnerungen, wiederkehrende Rechnungen).
// Hostinger (LiteSpeed lsnode) kann eine ruhende Node-App anhalten, ein setInterval allein ist
// also nicht verlässlich. Darum gibt es drei Auslöser, die alle dieselbe Funktion anstossen():
//   1. Zeitgeber im Prozess (alle intervallMs),
//   2. nach einer Anfrage, wenn der letzte Lauf länger als intervallMs her ist,
//   3. von außen: POST /api/intern/zeitplan mit ZEITPLAN_TOKEN (z. B. Cron-Job bei Hostinger).
// Doppelte Läufe verhindert eine Datenbank-Sperre (GET_LOCK), auch über mehrere Prozesse.
// Jeder Job muss selbst idempotent sein (mehrfacher Lauf am selben Tag erzeugt nichts doppelt).

export const SPERRE = 'saldwell_zeitplan';
export const STANDARD_INTERVALL_MS = 15 * 60 * 1000;

/**
 * @param {object} o
 * @param {import('mysql2/promise').Pool} o.pool
 * @param {{ name: string, lauf: (pool, ctx: { jetzt: Date, log: object }) => Promise<unknown> }[]} o.jobs
 * @param {number} [o.intervallMs]
 * @param {object} [o.log] mit info/warn/error (Standard: console)
 * @param {() => Date} [o.uhr] nur für Tests
 */
export function erstelleZeitplan({ pool, jobs, intervallMs = STANDARD_INTERVALL_MS, log = console, uhr = () => new Date() }) {
  let zeitgeber = null;
  let laeuft = null;
  let letzterStart = 0;
  let letztesErgebnis = null;

  async function einmal() {
    const conn = await pool.getConnection();
    try {
      const [[{ ok }]] = await conn.query('SELECT GET_LOCK(?, 0) AS ok', [SPERRE]);
      // MySQL 8 liefert BIGINT, der Pool gibt das als Text zurück ('1'), MariaDB als Zahl
      if (Number(ok) !== 1) return { uebersprungen: 'sperre' };
      try {
        const ergebnis = {};
        for (const job of jobs) {
          try {
            ergebnis[job.name] = await job.lauf(pool, { jetzt: uhr(), log });
          } catch (err) {
            log.error?.(`Zeitplan: Job ${job.name} fehlgeschlagen: ${err?.message}`);
            ergebnis[job.name] = { fehler: err?.message ?? String(err) };
          }
        }
        return ergebnis;
      } finally {
        await conn.query('SELECT RELEASE_LOCK(?)', [SPERRE]).catch(() => {});
      }
    } finally {
      conn.release();
    }
  }

  /** Startet einen Lauf, wenn keiner läuft. Gibt das Ergebnis zurück (läuft einer, dessen Ergebnis). */
  function anstossen() {
    if (laeuft) return laeuft;
    letzterStart = uhr().getTime();
    laeuft = einmal()
      .then((e) => { letztesErgebnis = e; return e; })
      .catch((err) => { log.error?.(`Zeitplan fehlgeschlagen: ${err?.message}`); return { fehler: err?.message }; })
      .finally(() => { laeuft = null; });
    return laeuft;
  }

  /** Nach einer Anfrage aufrufen: stößt an, wenn der letzte Start länger als intervallMs her ist. */
  function faelligAnstossen() {
    if (uhr().getTime() - letzterStart >= intervallMs) anstossen();
  }

  return {
    anstossen,
    faelligAnstossen,
    start() {
      if (zeitgeber) return;
      zeitgeber = setInterval(() => { anstossen(); }, intervallMs);
      zeitgeber.unref?.();
    },
    async stop() {
      if (zeitgeber) clearInterval(zeitgeber);
      zeitgeber = null;
      if (laeuft) await laeuft;
    },
    get letztesErgebnis() { return letztesErgebnis; },
  };
}
