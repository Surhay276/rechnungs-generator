// Reine Logik der Konto-Übersicht (ohne DOM, ohne fetch): Texte, Summen, Status und nächste Schritte
// aus der Antwort von GET /api/dashboard (Vertrag: server/dashboard/README.md).
// Läuft im Browser (uebersicht.js) und in Node (server/test/dashboard-logik.test.js).
import { centZuText } from './sync-logik.js';

// Tarife mit ihrer Monatsgrenze (wie server/daten/grenze.js) für Namen und Upgrade-Hinweis
export const TARIFE = { free: { name: 'Free', grenze: 3 }, plus: { name: 'Plus', grenze: 200 }, pro: { name: 'Pro', grenze: 800 } };
export const NAECHSTER = { free: 'plus', plus: 'pro' };

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const zahl = (n) => new Intl.NumberFormat('de-DE').format(n);

/** Anzeigename des Tarifs, leer bei unbekanntem Tarif. */
export const planName = (plan) => TARIFE[plan]?.name ?? '';

/** Gruß nach Tageszeit (Stunde 0 bis 23, Ortszeit des Geräts). */
export function gruss(stunde) {
  if (stunde >= 5 && stunde < 11) return 'Guten Morgen';
  if (stunde >= 18 || stunde < 5) return 'Guten Abend';
  return 'Hallo';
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
 * nurLesen (Steuerberatung): nur Tatsachen, keine Aufforderung zu etwas, das die Rolle nicht darf.
 */
export function statusSatz(d, { nurLesen = false } = {}) {
  const k = d?.kennzahlen ?? {};
  const offen = Number(k.offen?.anzahl) || 0;
  const ueber = Number(k.ueberfaellig?.anzahl) || 0;
  const letzte = Array.isArray(d?.letzte) ? d.letzte.length : 0;
  if (!letzte && !offen && !ueber) {
    return nurLesen ? 'In dieser Firma gibt es noch keine Rechnungen.' : 'Schön, dass du da bist. Deine erste Rechnung ist in 5 Minuten fertig.';
  }
  if (ueber) {
    const satz = `${rechnungenText(ueber)} ${ueber === 1 ? 'ist' : 'sind'} überfällig.`;
    return nurLesen ? satz : `${satz} Eine freundliche Erinnerung hilft meistens.`;
  }
  if (offen) return `${rechnungenText(offen)} ${offen === 1 ? 'wartet' : 'warten'} noch auf Zahlung. Nichts ist überfällig.`;
  return nurLesen ? 'Alles bezahlt. Nichts ist überfällig.' : 'Alles bezahlt. Gut gemacht.';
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
    default: return { text: 'Erstellt', art: 'neutral' };
  }
}

/** Ziel einer Zeile: Entwürfe öffnet der Editor, fertige Rechnungen die Rechnungsliste mit Suche. */
export function zeilenZiel(r) {
  if (r?.status !== 'erstellt') return { href: `/?rechnung=${encodeURIComponent(r?.clientId ?? '')}`, schreibt: true };
  return { href: '/konto/rechnungen.html', schreibt: false };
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
      : { key: 'ueberfaellig', text: `${rechnungenText(s.ueberfaellig)} überfällig: Erinnerung senden`, link: 'Ansehen', href: '/konto/rechnungen.html?filter=ueberfaellig', schreibt: true });
  }
  if (s.ungesendet > 0) {
    liste.push({ key: 'ungesendet', text: `${rechnungenText(s.ungesendet)} noch nicht versendet`, link: 'Senden', href: '/konto/rechnungen.html?filter=offen', schreibt: true });
  }
  if (s.entwuerfe > 0) {
    liste.push({ key: 'entwuerfe', text: `${zahl(s.entwuerfe)} ${s.entwuerfe === 1 ? 'Entwurf wartet' : 'Entwürfe warten'} auf den letzten Schliff`, link: 'Weiter', href: '/', schreibt: true });
  }
  if (s.angeboteOffen > 0) {
    liste.push({ key: 'angebote', text: `${zahl(s.angeboteOffen)} ${s.angeboteOffen === 1 ? 'Angebot ist' : 'Angebote sind'} offen`, link: 'Ansehen', href: '/konto/angebote.html', schreibt: true });
  }
  const grenze = Number(b.grenze) || 0;
  // Kein Tarif-Hinweis für die Steuerberatung (sie bucht keinen Tarif)
  if (!nurLesen && grenze && Number(b.erstellt) >= grenze && NAECHSTER[b.plan]) {
    liste.push({ key: 'backup', text: 'Cloud-Backup für diesen Monat voll. Neue Rechnungen bleiben im Browser.', link: 'Mehr Platz', href: 'https://saldwell.de/preise', schreibt: false });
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
 * Texte der Backup-Karte. Ruhig, ohne Druck: gespeicherte Rechnungen bleiben immer erhalten.
 * Rückgabe: { titel, hinweis, gesichert, prozent, voll, genutzt, grenze, upgrade: {name,grenze}|null }
 */
export function backupTexte(b, naechsterReset) {
  const plan = TARIFE[b?.plan] ? b.plan : 'free';
  const grenze = Number.isInteger(b?.grenze) && b.grenze > 0 ? b.grenze : TARIFE[plan].grenze;
  const erstellt = Math.max(0, Number(b?.erstellt) || 0);
  const genutzt = Math.min(erstellt, grenze);
  const voll = erstellt >= grenze;
  const reset = datumText(naechsterReset);
  const titel = `${zahl(erstellt)} von ${zahl(grenze)} Rechnungen diesen Monat gesichert`;
  let hinweis;
  if (voll) {
    hinweis = `Deine gesicherten Rechnungen bleiben erhalten. Neue Rechnungen kannst du weiter schreiben und herunterladen.${reset ? ` Ab ${reset} sichert die Cloud wieder.` : ''}`;
    if (plan === 'pro') hinweis += ' Wenn du mehr brauchst, schreib uns an kontakt@saldwell.com.';
  } else {
    hinweis = `Plan ${TARIFE[plan].name}: noch ${zahl(grenze - erstellt)} frei${reset ? ` bis ${reset}` : ''}. Entwürfe zählen nicht mit.`;
  }
  const g = Number(b?.gesichert) || 0;
  const gesichert = g ? `Insgesamt ${rechnungenText(g)} sicher in deinem Konto, jederzeit abrufbar.` : '';
  const prozent = Math.round((genutzt * 100) / Math.max(grenze, 1));
  const n = TARIFE[NAECHSTER[plan]];
  return { titel, hinweis, gesichert, prozent, voll, genutzt, grenze, upgrade: n ? { name: n.name, grenze: n.grenze } : null };
}
