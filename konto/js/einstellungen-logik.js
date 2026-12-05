// Logik der Seite „Einstellungen“ (konto/einstellungen.html), ohne DOM und testbar.
// Texte: Deutsch, Du-Form, keine Gedankenstriche.

export const PFADE = Object.freeze({
  ich: '/api/konto/ich',
  export: '/api/konto/datenexport',
  plan: '/api/konto/loeschen',
  loeschen: '/api/konto/loeschen',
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
      return { firma, art: 'verlassen', text: 'Du verlässt diese Firma. Ihre Daten bleiben beim Inhaber.' };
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
          + `${bis ? ` bis ${bis}` : ''}, weil das Steuerrecht die Aufbewahrung verlangt. Kunden, Angebote, Serien und Entwürfe werden gelöscht.`,
      };
    }
    return { firma, art: 'loeschen', text: 'Alles wird endgültig gelöscht: Firma, Kunden, Rechnungen und Einstellungen.' };
  });
  return { punkte, blockiert: Boolean(plan?.blockiert), archiv: Boolean(plan?.archiv) };
}

/** Prüft die Eingaben im Lösch-Dialog. Liefert eine Meldung oder null. */
export function pruefeLoeschEingaben({ passwort, endgueltig, archivExportiert, archiv }) {
  if (!passwort) return 'Bitte gib dein Passwort ein.';
  if (archiv && !archivExportiert) return 'Bitte lade zuerst dein Archiv herunter und bestätige das.';
  if (!endgueltig) return 'Bitte bestätige, dass du dein Konto löschen willst.';
  return null;
}

/** Text zu einem Fehler der API. */
export function fehlerText(err) {
  switch (err?.code) {
    case 'wrong_password': return 'Das Passwort stimmt nicht.';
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
