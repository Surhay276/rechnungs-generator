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
    case 'last_company': return 'Das ist deine einzige Firma. Ändere ihre Angaben unter Firma oder lösche dein ganzes Konto.';
    case 'not_found': return 'Diese Firma gibt es nicht mehr. Lade die Seite neu.';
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

const ROLLE_TEXT = Object.freeze({ owner: 'Inhaber', member: 'Mitarbeit', accountant: 'Steuerberater, nur lesen' });

/**
 * Zeilen für die Karte „Deine Firmen“ (je Firma bearbeiten, löschen oder verlassen).
 * Bereits gelöschte Firmen mit aufbewahrtem Archiv (stillgelegt) erscheinen nicht.
 * @param {{ firmen: Array<{ id, name, rolle, modus, mitglieder?, archiv?, aufbewahrenBis?, stillgelegt? }> }} plan
 * @param {string|null} aktivId  aktive Firma der Sitzung
 * @returns {Array<{ id, name, rolle, rolleText, aktiv: boolean, bearbeiten: boolean,
 *   aktion: 'loeschen'|'verlassen'|null, hinweis: string, archiv: boolean, aufbewahrenBis: string|null }>}
 */
export function firmenZeilen(plan, aktivId = null) {
  const firmen = (plan?.firmen ?? []).filter((f) => !f.stillgelegt);
  const eigene = firmen.filter((f) => f.rolle === 'owner').length;
  return firmen.map((f) => {
    const inhaber = f.rolle === 'owner';
    let aktion = inhaber ? 'loeschen' : 'verlassen';
    let hinweis = '';
    if (inhaber && eigene < 2) { aktion = null; hinweis = 'Deine einzige Firma. Löschen geht nur mit dem ganzen Konto.'; }
    else if (f.modus === 'blockiert') { aktion = null; hinweis = 'Zum Löschen erst alle anderen unter Team entfernen.'; }
    return {
      id: f.id,
      name: String(f.name ?? 'Firma'),
      rolle: f.rolle,
      rolleText: ROLLE_TEXT[f.rolle] ?? '',
      aktiv: f.id === aktivId,
      bearbeiten: f.rolle !== 'accountant',
      aktion,
      hinweis,
      archiv: f.modus === 'aufbewahren',
      aufbewahrenBis: f.aufbewahrenBis ?? null,
    };
  });
}

/** Text im Dialog „Firma löschen/verlassen“. */
export function firmaDialogText(zeile) {
  if (zeile.aktion === 'verlassen') return 'Du hast danach keinen Zugriff mehr. Die Daten der Firma bleiben.';
  if (zeile.archiv) {
    const bis = datumDe(zeile.aufbewahrenBis);
    return `Abgeschlossene Rechnungen bleiben gesperrt im Archiv${bis ? ` bis ${bis}` : ''}. Alles andere wird gelöscht.`;
  }
  return 'Kunden, Rechnungen und Einstellungen dieser Firma werden endgültig gelöscht.';
}
