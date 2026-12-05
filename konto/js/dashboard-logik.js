// Reine Logik der Konto-Übersicht (ohne DOM, ohne fetch): Texte, Summen, Status und nächste Schritte
// aus der Antwort von GET /api/dashboard (Vertrag: server/dashboard/README.md).
// Läuft im Browser (uebersicht.js) und in Node (server/test/dashboard-logik.test.js).
import { centZuText } from './sync-logik.js';
// Tarife mit ihrer Monatsgrenze (eine Quelle: tarife.js) für Namen und Upgrade-Hinweis
import { TARIFE, NAECHSTER, aboUrl } from './tarife.js';
import { sendenUrl } from './senden-logik.js';
// Begrüßung nach Tageszeit und Wochentag, gemeinsam mit der Gast-Startseite
import { begruessungFuer } from '../../shared/begruessung.js';

export { TARIFE, NAECHSTER };

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const zahl = (n) => new Intl.NumberFormat('de-DE').format(n);

/** Anzeigename des Tarifs, leer bei unbekanntem Tarif. */
export const planName = (plan) => TARIFE[plan]?.name ?? '';

/**
 * Gruß nach Tageszeit und Wochentag (Ortszeit des Geräts), über den Tag stabil (shared/begruessung.js).
 * Einen Vornamen liefert /api/konto/ich nicht; den Firmennamen nehmen wir bewusst nicht.
 */
export function gruss(datum = new Date(), vorname = '') {
  return begruessungFuer(datum, vorname);
}

/** 'YYYY-MM' als Monatsname, leer bei ungültiger Angabe. */
export function monatsName(monat) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(monat ?? ''));
  return m ? MONATE[Number(m[2]) - 1] ?? '' : '';
}

/** 'YYYY-MM-DD' als TT.MM.JJJJ, ohne Zeitzonen-Verschiebung. */
export function datumText(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(text ?? ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

/**
 * Summen je Währung als Text: EUR zuerst, weitere Währungen dahinter ("1.200,00 € + 300,00 $").
 * Leere Summen ergeben "0,00 €" statt einer leeren Kachel.
 */
export function summenText(summen) {
  const paare = Object.entries(summen ?? {}).filter(([, c]) => Number(c) !== 0);
  if (!paare.length) return centZuText(0, 'EUR');
  paare.sort(([a], [b]) => (a === 'EUR' ? -1 : b === 'EUR' ? 1 : a.localeCompare(b)));
  return paare.map(([w, c]) => centZuText(c, w)).join(' + ');
}

/** EUR-Betrag einer Summe in Cent (für das Hochzählen), null wenn es nicht nur EUR gibt. */
export function nurEuroCent(summen) {
  const paare = Object.entries(summen ?? {}).filter(([, c]) => Number(c) !== 0);
  if (!paare.length) return 0;
  if (paare.length > 1 || paare[0][0] !== 'EUR') return null;
  const c = Number(paare[0][1]);
  return Number.isSafeInteger(c) ? c : null;
}

/** "1 Rechnung" / "3 Rechnungen" / "Keine Rechnung". */
export function rechnungenText(anzahl) {
  const n = Number(anzahl) || 0;
  if (n === 0) return 'Keine Rechnung';
  return `${zahl(n)} ${n === 1 ? 'Rechnung' : 'Rechnungen'}`;
}

/**
 * Ein ruhiger Satz unter dem Gruß: was gerade wichtig ist.
 * Nur Tatsachen, ein kurzer Satz. nurLesen (Steuerberatung): keine Aufforderung zu etwas, das die Rolle nicht darf.
 */
export function statusSatz(d, { nurLesen = false } = {}) {
  const k = d?.kennzahlen ?? {};
  const offen = Number(k.offen?.anzahl) || 0;
  const ueber = Number(k.ueberfaellig?.anzahl) || 0;
  const letzte = Array.isArray(d?.letzte) ? d.letzte.length : 0;
  if (!letzte && !offen && !ueber) {
    return nurLesen ? 'In dieser Firma gibt es noch keine Rechnungen.' : 'Schreib jetzt deine erste Rechnung.';
  }
  if (ueber) return `${rechnungenText(ueber)} ${ueber === 1 ? 'ist' : 'sind'} überfällig.`;
  if (offen) return `${rechnungenText(offen)} ${offen === 1 ? 'wartet' : 'warten'} auf Zahlung.`;
  return 'Alles bezahlt.';
}

/**
 * Status einer Zeile in "Letzte Rechnungen": Text und Art (für die Farbe).
 * Art: entwurf | offen | teilweise | ueberfaellig | bezahlt | neutral. Farbe nie allein: immer mit Text.
 */
export function zeilenStatus(r) {
  if (r?.status !== 'erstellt') return { text: 'Entwurf', art: 'entwurf' };
  if (r.kind === 'storno') return { text: 'Storno', art: 'neutral' };
  switch (r.zahlstatus) {
    case 'ueberfaellig': {
      const t = Number(r.tageUeberfaellig) || 0;
      return { text: t > 0 ? `${zahl(t)} ${t === 1 ? 'Tag' : 'Tage'} überfällig` : 'Überfällig', art: 'ueberfaellig' };
    }
    case 'teilweise': return { text: 'Teilweise bezahlt', art: 'teilweise' };
    case 'bezahlt': return { text: 'Bezahlt', art: 'bezahlt' };
    case 'offen': return { text: r.sentAt ? 'Offen' : 'Nicht versendet', art: 'offen' };
    case 'storniert': return { text: 'Storniert', art: 'neutral' };
    default: return { text: 'Erstellt', art: 'neutral' };
  }
}

/** Ziel einer Zeile: Entwürfe öffnet der Editor, fertige Rechnungen die Rechnungsliste mit Suche. */
export function zeilenZiel(r) {
  if (r?.status !== 'erstellt') return { href: `/?rechnung=${encodeURIComponent(r?.clientId ?? '')}`, schreibt: true };
  return { href: '/konto/rechnungen.html', schreibt: false };
}

/** Die nicht versendete Rechnung aus den letzten Rechnungen (abgeschlossen, offen, ohne sentAt), sonst null. */
export function ungesendeteRechnung(d) {
  const offen = ['offen', 'teilweise', 'ueberfaellig'];
  const r = (Array.isArray(d?.letzte) ? d.letzte : []).find((x) => x?.status === 'erstellt' && offen.includes(x?.zahlstatus) && !x?.sentAt && x?.clientId);
  return r ?? null;
}

/**
 * Nächste Schritte, höchstens drei, das Dringendste zuerst.
 * Jeder Schritt: { key, text, link, href, schreibt } (schreibt = für Steuerberater ausblenden).
 */
export function naechsteSchritte(d, { emailBestaetigt = true, nurLesen = false } = {}) {
  const s = d?.schritte ?? {};
  const b = d?.backup ?? {};
  const liste = [];
  if (!emailBestaetigt) liste.push({ key: 'email', text: 'E-Mail-Adresse bestätigen, damit die Cloud speichert', link: 'Mail ansehen', href: '#bestaetigen', schreibt: false });
  if (s.ueberfaellig > 0) {
    // Steuerberatung darf nicht erinnern: nur lesend ansehen
    liste.push(nurLesen
      ? { key: 'ueberfaellig', text: `${rechnungenText(s.ueberfaellig)} ${s.ueberfaellig === 1 ? 'ist' : 'sind'} überfällig`, link: 'Überfällige ansehen', href: '/konto/rechnungen.html?filter=ueberfaellig', schreibt: false }
      : { key: 'ueberfaellig', text: `${rechnungenText(s.ueberfaellig)} überfällig`, link: 'Erinnern', href: '/konto/rechnungen.html?filter=ueberfaellig', schreibt: true });
  }
  if (s.serienFehler > 0) {
    // Eine Serie lief nicht wie geplant (Entwurf statt Abschluss, Versand, Grenze): der Inhaber bekommt dazu eine Mail
    liste.push({ key: 'serien', text: s.serienFehler === 1 ? 'Eine wiederkehrende Rechnung braucht dich' : `${zahl(s.serienFehler)} wiederkehrende Rechnungen brauchen dich`, link: 'Ansehen', href: '/konto/serien.html', schreibt: true });
  }
  if (s.erinnerungenAus === true) {
    liste.push({ key: 'erinnerungen', text: 'Automatische Zahlungserinnerungen einschalten', link: 'Einschalten', href: '/konto/einstellungen.html#erinnerungen', schreibt: true });
  }
  if (s.ungesendet > 0) {
    // Genau eine: gleich auf die Sende-Seite (zurück zur Übersicht); mehrere: Liste, dort hat jede Zeile ihren Sende-Knopf
    const eine = s.ungesendet === 1 ? ungesendeteRechnung(d) : null;
    const href = eine ? sendenUrl(eine.clientId, '/konto/') : '/konto/rechnungen.html?filter=offen';
    liste.push({ key: 'ungesendet', text: `${rechnungenText(s.ungesendet)} nicht versendet`, link: 'Senden', href, schreibt: true });
  }
  if (s.entwuerfe > 0) {
    liste.push({ key: 'entwuerfe', text: `${zahl(s.entwuerfe)} ${s.entwuerfe === 1 ? 'Entwurf' : 'Entwürfe'} offen`, link: 'Weiter', href: '/', schreibt: true });
  }
  if (s.angeboteOffen > 0) {
    liste.push({ key: 'angebote', text: `${zahl(s.angeboteOffen)} ${s.angeboteOffen === 1 ? 'Angebot ist' : 'Angebote sind'} offen`, link: 'Ansehen', href: '/konto/angebote.html', schreibt: true });
  }
  const grenze = Number(b.grenze) || 0;
  // Kein Tarif-Hinweis für die Steuerberatung (sie bucht keinen Tarif)
  if (!nurLesen && grenze && Number(b.erstellt) >= grenze && NAECHSTER[b.plan]) {
    liste.push({ key: 'backup', text: 'Cloud-Backup diesen Monat voll', link: 'Mehr Platz', href: aboUrl(NAECHSTER[b.plan]), schreibt: false });
  }
  return liste.filter((x) => !(nurLesen && x.schreibt)).slice(0, 3);
}

/**
 * Text, wenn keine Schritte anstehen. Nie "Alles erledigt", solange etwas überfällig ist.
 * Leer, wenn doch etwas überfällig ist (dann zeigt naechsteSchritte den Punkt).
 */
export function ohneSchritteText(d, { nurLesen = false } = {}) {
  const ueber = Number(d?.kennzahlen?.ueberfaellig?.anzahl) || Number(d?.schritte?.ueberfaellig) || 0;
  if (ueber) return `${rechnungenText(ueber)} ${ueber === 1 ? 'ist' : 'sind'} überfällig.`;
  return nurLesen ? 'Nichts ist überfällig.' : 'Alles erledigt. Nichts wartet auf dich.';
}

/**
 * Leerer Zustand von „Als Nächstes“: Titel und eine Nebenzeile (Häkchen statt Kasten).
 * Neu (noch keine Rechnung): kein „Alles erledigt“, es gab ja noch nichts zu tun.
 * Rückgabe: { titel, text, ton } mit ton 'fertig' (Häkchen) oder 'warnung' (etwas ist überfällig).
 */
export function leereSchritte(d, { nurLesen = false } = {}) {
  const ueber = Number(d?.kennzahlen?.ueberfaellig?.anzahl) || Number(d?.schritte?.ueberfaellig) || 0;
  if (ueber) return { titel: ohneSchritteText(d, { nurLesen }).replace(/\.$/, ''), text: '', ton: 'warnung' };
  if (nurLesen) return { titel: 'Nichts ist überfällig', text: '', ton: 'fertig' };
  const neu = !(Array.isArray(d?.letzte) && d.letzte.length);
  if (neu) return { titel: 'Noch nichts zu tun', text: 'Hier erscheint, was als Nächstes ansteht.', ton: 'fertig' };
  return { titel: 'Alles erledigt', text: 'Schreib die nächste Rechnung, wenn es soweit ist.', ton: 'fertig' };
}

/**
 * Texte der Backup-Karte: kurz, ruhig, ohne Druck. Gespeicherte Rechnungen bleiben immer erhalten.
 * Rückgabe: { titel, kurz, zahl, zeile, hinweis, prozent, voll, genutzt, grenze, upgrade: {name,grenze}|null }
 * zahl ist die große Zahl der Backup-Karte („2 von 3“), zeile die Nebenzeile darunter.
 */
export function backupTexte(b, naechsterReset) {
  const plan = TARIFE[b?.plan] ? b.plan : 'free';
  const grenze = Number.isInteger(b?.grenze) && b.grenze > 0 ? b.grenze : TARIFE[plan].grenze;
  const erstellt = Math.max(0, Number(b?.erstellt) || 0);
  const genutzt = Math.min(erstellt, grenze);
  const voll = erstellt >= grenze;
  const reset = datumText(naechsterReset);
  const zahlText = `${zahl(erstellt)} von ${zahl(grenze)}`;
  const kurz = `${zahlText} diesen Monat`;
  const zeile = voll ? (reset ? `Weiter ab ${reset}` : 'Diesen Monat voll') : 'Diesen Monat gesichert';
  const titel = `${zahl(erstellt)} von ${zahl(grenze)} diesen Monat gesichert`;
  let hinweis;
  if (voll) {
    hinweis = `Gesicherte Rechnungen bleiben erhalten.${reset ? ` Ab ${reset} geht es weiter.` : ''}`;
    if (plan === 'pro') hinweis += ' Mehr brauchst du? Schreib an kontakt@saldwell.com.';
  } else {
    hinweis = `Noch ${zahl(grenze - erstellt)} frei${reset ? ` bis ${reset}` : ''}.`;
  }
  const prozent = Math.round((genutzt * 100) / Math.max(grenze, 1));
  const n = TARIFE[NAECHSTER[plan]];
  return { titel, kurz, zahl: zahlText, zeile, hinweis, prozent, voll, genutzt, grenze, upgrade: n ? { name: n.name, grenze: n.grenze } : null };
}
