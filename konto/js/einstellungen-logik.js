// Logik der Seite „Einstellungen“ (konto/einstellungen.html), ohne DOM und testbar.
// Texte: Deutsch, Du-Form, keine Gedankenstriche.

export const PFADE = Object.freeze({
  ich: '/api/konto/ich',
  export: '/api/konto/datenexport',
  plan: '/api/konto/loeschen',
  loeschen: '/api/konto/loeschen',
  loeschCode: '/api/konto/loeschen/code',
  avv: '/api/konto/avv',
  archiv: '/konto/archiv.html',
  team: '/konto/team.html',
});

/** 2036-12-31 → 31.12.2036 */
export function datumDe(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

const anzahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;

/**
 * Was beim Löschen mit jeder Firma passiert, als Liste kurzer Sätze.
 * @param {{ firmen: Array<{ name, rolle, modus, mitglieder?, archiv?, aufbewahrenBis? }>, blockiert: boolean, archiv: boolean }} plan
 * @returns {{ punkte: Array<{ firma: string, text: string, art: 'loeschen'|'aufbewahren'|'verlassen'|'blockiert' }>, blockiert: boolean, archiv: boolean }}
 */
export function planPunkte(plan) {
  const punkte = (plan?.firmen ?? []).map((f) => {
    const firma = String(f.name ?? 'Firma');
    if (f.modus === 'verlassen') {
      return { firma, art: 'verlassen', text: 'Du verlässt diese Firma. Ihre Daten bleiben.' };
    }
    if (f.modus === 'blockiert') {
      return {
        firma, art: 'blockiert',
        text: `Hier arbeiten noch ${anzahl(f.mitglieder ?? 0, 'andere Person', 'andere Personen')}. Entferne sie zuerst unter Team.`,
      };
    }
    if (f.modus === 'aufbewahren') {
      const n = f.archiv?.rechnungen ?? 0;
      const bis = datumDe(f.aufbewahrenBis);
      return {
        firma, art: 'aufbewahren',
        text: `${anzahl(n, 'abgeschlossene Rechnung bleibt', 'abgeschlossene Rechnungen bleiben')} gesperrt im Archiv`
          + `${bis ? ` bis ${bis}` : ''} (Pflicht zur Aufbewahrung). Alles andere wird gelöscht.`,
      };
    }
    return { firma, art: 'loeschen', text: 'Alles wird endgültig gelöscht.' };
  });
  return { punkte, blockiert: Boolean(plan?.blockiert), archiv: Boolean(plan?.archiv) };
}

/** Prüft Schritt 1 im Lösch-Dialog (Passwort, ggf. Archiv). Liefert eine Meldung oder null. */
export function pruefeLoeschEingaben({ passwort, archivExportiert, archiv }) {
  if (archiv && !archivExportiert) return 'Bitte lade zuerst dein Archiv herunter und bestätige das.';
  if (!passwort) return 'Bitte gib dein Passwort ein.';
  return null;
}

/** Code aus der E-Mail: sechs Ziffern, Leerzeichen egal. Liefert { code } oder { fehler }. */
export function pruefeLoeschCode(eingabe) {
  const code = String(eingabe ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) return { fehler: 'Bitte gib den sechsstelligen Code aus der E-Mail ein.' };
  return { code };
}

/** Ein Satz unter „Konto löschen“: alle Firmen gehen mit, Archiv bleibt gesperrt, falls vorhanden. */
export function loeschUnterText(plan) {
  const archiv = Boolean(plan?.archiv);
  return archiv
    ? 'Alle deine Firmen werden mitgelöscht. Abgeschlossene Rechnungen bleiben gesperrt im Archiv, solange das Gesetz es verlangt.'
    : 'Alle deine Firmen werden mitgelöscht. Lässt sich nicht rückgängig machen.';
}

/** Stand des AVV unter „Auftragsverarbeitung“ (avv aus GET /api/konto/avv). Datum in deutscher Zeit. */
export function avvText(avv) {
  const t = Date.parse(avv?.zeitpunkt ?? '');
  if (Number.isNaN(t)) return 'Noch nicht abgeschlossen.';
  const datum = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' }).format(t);
  return `Abgeschlossen am ${datum} (Fassung ${avv.version})`;
}

/** Text zu einem Fehler der API. */
export function fehlerText(err) {
  switch (err?.code) {
    case 'wrong_password': return 'Das Passwort stimmt nicht.';
    case 'invalid_code': return 'Der Code stimmt nicht oder ist abgelaufen.';
    case 'team_active': return 'In deiner Firma arbeiten noch andere Personen. Entferne sie zuerst unter Team.';
    case 'archive_export_required': return 'Bitte lade zuerst dein Archiv herunter und bestätige das.';
    case 'rate_limited': return 'Zu viele Versuche. Bitte warte etwas und versuche es erneut.';
    case 'network': return 'Keine Verbindung zum Server. Bitte versuche es gleich noch einmal.';
    default: return err?.message || 'Das hat nicht geklappt. Bitte versuche es erneut.';
  }
}

/** Abschlusstext nach dem Löschen. */
export function erfolgText(ergebnis) {
  if (ergebnis?.modus === 'geschlossen') {
    return 'Dein Zugang ist gelöscht. Deine abgeschlossenen Rechnungen liegen gesperrt im Archiv, solange das Steuerrecht ihre Aufbewahrung verlangt. Niemand kann sie mehr ändern oder abrufen.';
  }
  return 'Dein Konto und alle Daten sind gelöscht.';
}
