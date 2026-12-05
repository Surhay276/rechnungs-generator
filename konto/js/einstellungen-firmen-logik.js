// Reine Logik für Einstellungen > Konto > Deine Firmen (ohne DOM, getestet in tests/einstellungen-firmen.test.js).

const ROLLEN = Object.freeze({ owner: 'Inhaber', member: 'Mitarbeiter', accountant: 'Steuerberater' });

/** 2036-12-31 → 31.12.2036 */
export function datumDe(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

/**
 * Zeilen der Liste: aktive Firma zuerst, dann eigene, dann die übrigen (jeweils nach Name).
 * Löschen nur als Inhaber und nur, wenn es noch eine weitere eigene Firma gibt. Verlassen nur ohne Inhaber-Rolle.
 * @param {{ aktiv: string|null, firmen: Array<{ id, name, role }> }} stand
 */
export function firmaZeilen({ aktiv = null, firmen = [] } = {}) {
  const eigene = firmen.filter((f) => f.role === 'owner').length;
  const rang = (f) => (f.id === aktiv ? 0 : f.role === 'owner' ? 1 : 2);
  return [...firmen]
    .sort((a, b) => rang(a) - rang(b) || String(a.name).localeCompare(String(b.name), 'de'))
    .map((f) => ({
      id: f.id,
      name: f.name || 'Firma',
      rolle: ROLLEN[f.role] ?? ROLLEN.member,
      aktiv: f.id === aktiv,
      kannBearbeiten: f.role === 'owner',
      kannLoeschen: f.role === 'owner' && eigene > 1,
      // Mitarbeiter und Steuerberater können eine fremde Firma verlassen (die Daten bleiben)
      kannVerlassen: f.role !== 'owner',
    }));
}

/**
 * Inhalt des Lösch-Dialogs je nach Plan des Servers (GET /api/firmen/:id/loeschen).
 * @returns {{ titel, text, loeschbar: boolean, archiv: boolean, archivText?: string }}
 */
export function loeschAnsicht(plan = {}, name = 'Firma') {
  const titel = `„${name}“ löschen?`;
  switch (plan.modus) {
    case 'blockiert':
      return { titel, loeschbar: false, archiv: false,
        text: 'In dieser Firma arbeiten noch andere Personen. Entferne sie zuerst unter Team.' };
    case 'letzte':
      return { titel, loeschbar: false, archiv: false,
        text: 'Das ist deine einzige Firma. Wenn du sie nicht mehr brauchst, lösch dein Konto.' };
    case 'aufbewahren': {
      const bis = datumDe(plan.aufbewahrenBis);
      return {
        titel, loeschbar: true, archiv: true,
        text: 'Kunden, Entwürfe und Einstellungen dieser Firma werden gelöscht. Dein Konto und deine anderen Firmen bleiben.',
        archivText: bis
          ? `Abgeschlossene Rechnungen musst du bis ${bis} aufbewahren. Sie bleiben gesperrt im Archiv. Lade es vorher herunter.`
          : 'Abgeschlossene Rechnungen musst du aufbewahren. Sie bleiben gesperrt im Archiv. Lade es vorher herunter.',
      };
    }
    default:
      return { titel, loeschbar: true, archiv: false,
        text: 'Rechnungen, Kunden und Einstellungen dieser Firma werden gelöscht. Dein Konto und deine anderen Firmen bleiben.' };
  }
}
