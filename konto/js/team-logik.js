// Reine Logik für Team, Einladungen und Firmenwahl (konto/team.html, konto/einladung.html, firmenwahl.js).
// Ohne DOM, damit sie in Node testbar ist. Feldnamen der API stehen nur hier.

export const UPGRADE_URL_STANDARD = '/konto/abo.html';

// ---------- API-Pfade ----------
const enc = (wert) => encodeURIComponent(String(wert ?? ''));
export const PFADE = Object.freeze({
  ich: '/api/konto/ich',
  abmelden: '/api/konto/abmelden',
  team: '/api/team',
  einladungen: '/api/team/einladungen',
  einladung: (id) => `/api/team/einladungen/${enc(id)}`,
  erneut: (id) => `/api/team/einladungen/${enc(id)}/erneut`,
  mitglied: (userId) => `/api/team/mitglieder/${enc(userId)}`,
  einladungLesen: (token) => `/api/team/einladung/${enc(token)}`,
  annehmen: '/api/team/einladung/annehmen',
  registrieren: '/api/team/einladung/registrieren',
  firmen: '/api/firmen',
  firmaAktiv: '/api/firmen/aktiv',
});

// ---------- Rollen ----------
export const ROLLEN = Object.freeze(['owner', 'member', 'accountant']);
export const EINLADBAR = Object.freeze(['member', 'accountant']);

const ROLLEN_NAME = Object.freeze({ owner: 'Inhaber', member: 'Mitarbeiter', accountant: 'Steuerberater' });

/** Was die Rolle darf, in einem kurzen Satz (Rollenwahl im Dialog und „i“-Knopf der Einladung). */
export const ROLLEN_TIPP = Object.freeze({
  owner: 'Darf alles, auch Team und Firma verwalten.',
  member: 'Schreibt und sendet Rechnungen und Angebote.',
  accountant: 'Sieht alles nur lesend und lädt Exporte.',
});

export const istRolle = (rolle) => ROLLEN.includes(rolle);

/** Anzeigename der Rolle (unbekannt: leer). */
export function rollenName(rolle) {
  return ROLLEN_NAME[rolle] ?? '';
}

/** Rechte der angemeldeten Person in der aktiven Firma. */
export function rechte(rolle) {
  return {
    verwalten: rolle === 'owner',
    schreiben: rolle === 'owner' || rolle === 'member',
    verlassen: rolle === 'member' || rolle === 'accountant',
    nurLesen: rolle === 'accountant',
  };
}

// ---------- Datum ----------
const DE_DATUM = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });

/** ISO-Zeitpunkt oder YYYY-MM-DD als TT.MM.JJJJ (Berliner Kalendertag), sonst leer. */
export function datumText(wert) {
  if (wert == null || wert === '') return '';
  const s = String(wert);
  const nurTag = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const d = nurTag ? new Date(Date.UTC(Number(nurTag[1]), Number(nurTag[2]) - 1, Number(nurTag[3]), 12)) : new Date(s);
  return Number.isNaN(d.getTime()) ? '' : DE_DATUM.format(d);
}

// ---------- Mapping ----------
const text = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const ganz = (v, standard = 0) => (Number.isInteger(v) && v >= 0 ? v : standard);

function mapGrenze(g, standardMax) {
  return { belegt: ganz(g?.belegt), max: ganz(g?.max, standardMax) };
}

/**
 * Antwort von GET /api/team auf feste Namen.
 * Mitglieder: Inhaber zuerst, dann ich, dann nach E-Mail. Einladungen nach Erstellung (neueste zuerst).
 */
export function mapTeam(antwort) {
  const mitglieder = (Array.isArray(antwort?.mitglieder) ? antwort.mitglieder : [])
    .filter((m) => m && m.userId != null)
    .map((m) => ({
      userId: text(m.userId),
      email: text(m.email),
      rolle: istRolle(m.role) ? m.role : 'member',
      seit: text(m.seit),
      ich: m.ich === true,
    }));
  const rang = (m) => (m.rolle === 'owner' ? 0 : m.ich ? 1 : 2);
  mitglieder.sort((a, b) => rang(a) - rang(b) || a.email.localeCompare(b.email, 'de'));
  const einladungen = (Array.isArray(antwort?.einladungen) ? antwort.einladungen : [])
    .filter((e) => e && e.id != null)
    .map((e) => ({
      id: text(e.id),
      email: text(e.email),
      rolle: EINLADBAR.includes(e.role) ? e.role : 'member',
      erstelltAm: text(e.erstelltAm),
      laeuftAb: text(e.laeuftAb),
    }))
    .sort((a, b) => b.erstelltAm.localeCompare(a.erstelltAm));
  return {
    mitglieder,
    einladungen,
    grenzen: {
      nutzer: mapGrenze(antwort?.grenzen?.nutzer, 3),
      steuerberater: mapGrenze(antwort?.grenzen?.steuerberater, 3),
    },
  };
}

/** Rolle der angemeldeten Person aus der Teamliste (Fallback, wenn /api/konto/ich keine liefert). */
export function meineRolle(team, ich) {
  const r = ich?.company?.role;
  if (istRolle(r)) return r;
  return team?.mitglieder?.find((m) => m.ich)?.rolle ?? 'member';
}

// ---------- Grenzen ----------
export function grenzeText(grenze, art) {
  const { belegt, max } = grenze;
  if (art === 'steuerberater') return `${belegt} von ${max} ${max === 1 ? 'Steuerberater' : 'Steuerberatern'}`;
  return `${belegt} von ${max} ${max === 1 ? 'Person' : 'Personen'}`;
}

/** Eine ruhige Zeile unter der Liste, z. B. „3 von 5 Personen · 1 von 3 Steuerberatern“. */
export function grenzenZeile(grenzen) {
  return `${grenzeText(grenzen.nutzer, 'nutzer')} · ${grenzeText(grenzen.steuerberater, 'steuerberater')}`;
}

/** Ist für diese Rolle noch Platz? member zählt zu den Personen, accountant zu den Steuerberatern. */
export function hatPlatz(grenzen, rolle) {
  const g = rolle === 'accountant' ? grenzen.steuerberater : grenzen.nutzer;
  return g.belegt < g.max;
}

/** Hinweis, wenn eine Grenze voll ist (für den Einladen-Dialog), sonst leer. */
export function vollText(grenzen, rolle) {
  if (hatPlatz(grenzen, rolle)) return '';
  if (rolle === 'accountant') return `Schon ${grenzeText(grenzen.steuerberater, 'steuerberater')}. Entferne einen oder zieh eine Einladung zurück.`;
  return `Dein Team ist voll: ${grenzeText(grenzen.nutzer, 'nutzer')}. Entferne jemanden oder zieh eine Einladung zurück.`;
}

// ---------- Aktionen ----------
/**
 * Welche Aktionen hat ein Eintrag für die angemeldete Person?
 * owner: Rolle ändern und entfernen bei allen außer sich selbst und dem Inhaber.
 * member/accountant: nur sich selbst entfernen (Firma verlassen).
 */
export function mitgliedAktionen(m, meineRolleWert) {
  if (meineRolleWert === 'owner') {
    const andere = !m.ich && m.rolle !== 'owner';
    return { rolleAendern: andere, entfernen: andere, verlassen: false };
  }
  return { rolleAendern: false, entfernen: false, verlassen: m.ich && m.rolle !== 'owner' };
}

// ---------- Anfragekörper ----------
export function einladungKoerper(email, rolle) {
  return { email: String(email ?? '').trim(), role: EINLADBAR.includes(rolle) ? rolle : 'member', sprache: 'de' };
}

export function rolleKoerper(rolle) {
  return { role: EINLADBAR.includes(rolle) ? rolle : 'member' };
}

export function siehtAusWieEmail(wert) {
  const s = String(wert ?? '').trim();
  return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

// ---------- Fehler ----------
/** Ordnet einen ApiFehler grob ein. */
export function fehlerArt(err) {
  const status = err?.status;
  const code = err?.code;
  if (status === 401) return 'abgemeldet';
  if (status === 402 || code === 'plan_required' || code === 'plan_limit') return 'plan';
  if (code === 'limit_reached') return 'grenze';
  if (status === 0 || code === 'network') return 'netz';
  return 'sonst';
}

/** Link zum Upgrade aus dem Fehlerkörper (/konto/abo.html mit ?plan= oder https), sonst „Tarif und Abo“. */
export function upgradeUrl(daten) {
  const u = text(daten?.upgradeUrl);
  if (/^\/konto\/abo\.html(\?plan=(plus|pro))?$/.test(u)) return u;
  return /^https:\/\/[^\s/]+\.[^\s]+$/.test(u) ? u : UPGRADE_URL_STANDARD;
}

const CODE_TEXTE = Object.freeze({
  already_member: 'Diese Person gehört schon zu deiner Firma.',
  owner_only: 'Das darf nur der Inhaber der Firma.',
  read_only: 'Als Steuerberater siehst du hier alles, änderst aber nichts.',
  not_found: 'Das gibt es nicht mehr. Lade die Seite neu.',
  invite_invalid: 'Diese Einladung gilt nicht mehr. Bitte um eine neue.',
  invite_email_mismatch: 'Diese Einladung ging an eine andere E-Mail-Adresse.',
  account_exists: 'Zu dieser Adresse gibt es schon ein Konto. Melde dich an, um die Einladung anzunehmen.',
  weak_password: 'Dein Passwort braucht mindestens 10 Zeichen.',
  invalid_email: 'Bitte gib eine gültige E-Mail-Adresse ein.',
  rate_limited: 'Zu viele Versuche. Warte bitte ein paar Minuten.',
  csrf: 'Die Anfrage wurde aus Sicherheitsgründen abgelehnt. Lade die Seite neu.',
});

/**
 * Kurzer Text für einen Fehler.
 * @param {object} err ApiFehler
 * @param {{ grenzen?: object, rolle?: string, plan?: string }} [kontext]
 */
export function fehlerText(err, kontext = {}) {
  const art = fehlerArt(err);
  if (art === 'plan') return `Das geht mit Saldwell ${kontext.plan ?? 'Pro'}.`;
  if (art === 'netz') return 'Keine Verbindung zum Server. Prüf deine Verbindung und versuch es noch einmal.';
  if (art === 'grenze') {
    if (kontext.grenzen && kontext.rolle) {
      const voll = vollText(kontext.grenzen, kontext.rolle);
      if (voll) return voll;
    }
    return err?.message && err.status < 500 ? String(err.message) : 'Die Grenze deines Tarifs ist erreicht.';
  }
  if (err?.code && Object.hasOwn(CODE_TEXTE, err.code)) return CODE_TEXTE[err.code];
  const s = err?.status;
  if (s >= 400 && s < 500 && err?.message) return String(err.message);
  return 'Das hat nicht geklappt. Bitte versuch es gleich noch einmal.';
}

// ---------- Einladung annehmen ----------
/** Token aus dem Fragment „token=…“ (ohne #), nur erlaubte Zeichen. */
export function tokenAus(fragment) {
  const s = String(fragment ?? '').replace(/^#/, '');
  return tokenGueltig(new URLSearchParams(s).get('token'));
}

/** Gibt den Token zurück, wenn er nur erlaubte Zeichen hat, sonst leer. */
export function tokenGueltig(t) {
  return typeof t === 'string' && /^[A-Za-z0-9_-]{16,200}$/.test(t) ? t : '';
}

export function mapEinladung(antwort) {
  return {
    firma: text(antwort?.firma).trim() || 'Eine Firma',
    rolle: EINLADBAR.includes(antwort?.rolle) ? antwort.rolle : 'member',
    email: text(antwort?.email).trim(),
    kontoVorhanden: antwort?.kontoVorhanden === true,
  };
}

/** Satz für den Kopf: „Firma X lädt dich als Mitarbeiter ein.“ */
export function einladungsSatz(e) {
  return `${e.firma} lädt dich als ${rollenName(e.rolle)} ein.`;
}

const gleicheMail = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

/**
 * Was soll die Einladungsseite zeigen?
 * @returns {'annehmen'|'andere'|'anmelden'|'registrieren'}
 */
export function einladungsAnsicht(einladung, ich) {
  const angemeldet = ich?.user?.email;
  if (angemeldet) return gleicheMail(angemeldet, einladung.email) ? 'annehmen' : 'andere';
  return einladung.kontoVorhanden ? 'anmelden' : 'registrieren';
}

/** Anmeldelink mit Rücksprung zur Einladung (der Token bleibt im Tab gemerkt, nie in der Adresse). */
export const EINLADUNG_SEITE = '/konto/einladung.html';
export const ANMELDEN_MIT_RUECKSPRUNG = `/konto/anmelden.html?weiter=${encodeURIComponent(EINLADUNG_SEITE)}`;
export const SPEICHER_SCHLUESSEL = 'konto:einladung';

// ---------- Firmenwahl ----------
/** Firmen aus GET /api/konto/ich: aktive Firma und Liste (aktive zuerst, dann nach Name). */
export function mapFirmen(ich) {
  const c = ich?.company;
  const aktiv = c?.id != null
    ? { id: text(c.id), name: text(c.name).trim() || 'Deine Firma', plan: text(c.plan), rolle: istRolle(c.role) ? c.role : 'member' }
    : null;
  const liste = (Array.isArray(ich?.firmen) ? ich.firmen : [])
    .filter((f) => f && f.id != null)
    .map((f) => ({ id: text(f.id), name: text(f.name).trim() || 'Ohne Namen', plan: text(f.plan), rolle: istRolle(f.role) ? f.role : 'member' }));
  if (aktiv && !liste.some((f) => f.id === aktiv.id)) liste.push(aktiv);
  liste.sort((a, b) => (a.id === aktiv?.id ? -1 : b.id === aktiv?.id ? 1 : a.name.localeCompare(b.name, 'de')));
  return { aktiv, firmen: liste };
}

export function firmaKoerper(name) {
  return { name: String(name ?? '').trim().slice(0, 200) };
}

export function firmaWechselKoerper(id) {
  return { companyId: String(id ?? '') };
}

/** Fehlertext beim Anlegen einer Firma (402 und 409 eigens, sonst wie fehlerText). */
export function firmaFehlerText(err) {
  const art = fehlerArt(err);
  if (art === 'plan') return 'Mehrere Firmen gibt es mit Saldwell Pro.';
  if (art === 'grenze') return 'Du hast schon so viele eigene Firmen, wie dein Tarif erlaubt.';
  return fehlerText(err);
}

// ---------- Alle Personen entfernen (Konto löschen blockiert) ----------
/** Eigene Firmen aus dem Löschplan (GET /api/konto/loeschen), in denen noch andere Personen arbeiten. */
export function blockierteFirmen(plan) {
  return (Array.isArray(plan?.firmen) ? plan.firmen : [])
    .filter((f) => f?.modus === 'blockiert' && typeof f.id === 'string')
    .map((f) => ({ id: f.id, name: String(f.name ?? 'Firma'), mitglieder: Math.max(0, Number(f.mitglieder) || 0) }));
}

/** Satz für die Rückfrage: wie viele Personen insgesamt den Zugriff verlieren. */
export function alleEntfernenText(firmen) {
  const n = firmen.reduce((s, f) => s + f.mitglieder, 0);
  return `Personen, die den Zugriff verlieren: ${n}. Offene Einladungen gelten nicht mehr. Rechnungen und Daten bleiben.`;
}
