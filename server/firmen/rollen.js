// Rollen in einer Firma (Phase G, server/pro/README.md, Teil 1):
//   owner      = Inhaber, darf alles inklusive Team und Firma verwalten
//   member     = Mitarbeiter, darf arbeiten, aber kein Team und keine Firma verwalten
//   accountant = Steuerberater, sieht alles nur lesend und darf exportieren
// Maßgeblich ist immer die Rolle in der aktiven Firma (request.konto.company.role).
//
// rollenSperre ist ein preHandler-Hook für alle /api/-Routen. Er muss auf der obersten
// Ebene der App hängen und VOR den Daten-Plugins registriert werden, denn Fastify
// vererbt Hooks nur an Plugins, die danach registriert werden (Kapselung).
// request.konto setzt das Konto-Plugin im onRequest-Hook, also vor jedem preHandler.
// Am einfachsten über das Plugin rollenPlugin (ohne Kapselung), direkt nach kontoPlugin:
//   await app.register(kontoPlugin, { ... });
//   await app.register(rollenPlugin);
import { anfragefehler } from '../lib/fehler.js';

const LESEND = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Pfade, die auch ein Steuerberater schreibend aufrufen darf (Präfixe bzw. genaue Pfade). */
export const AUSNAHMEN_PRAEFIX = Object.freeze(['/api/konto/', '/api/team/einladung/', '/api/intern/']);
export const AUSNAHMEN_GENAU = Object.freeze(['/api/firmen/aktiv']);

/**
 * Ausnahmen, die nur für eine Methode gelten. Ein Steuerberater darf eine eigene Firma anlegen
 * (POST /api/firmen, dort ist er Inhaber) und die Firma verlassen (DELETE auf sich selbst).
 * Für den DATEV-Export trägt er Berater- und Mandantennummer selbst ein (PUT /api/datev/nummern, nur diese
 * zwei Felder, server/datev/index.js). „Alle Personen entfernen“ prüft selbst, dass die Firmen ihm gehören
 * (aus einer fremden aktiven Firma heraus, für das Löschen des eigenen Kontos).
 */
export const AUSNAHMEN_METHODE = Object.freeze([
  { methode: 'POST', pfad: '/api/firmen' },
  { methode: 'DELETE', pfad: '/api/team/mitglieder/:userId', nurSelbst: true },
  { methode: 'PUT', pfad: '/api/datev/nummern' },
  { methode: 'POST', pfad: '/api/team/alle-entfernen' },
]);

/** true, wenn die Anfrage unter eine Ausnahme mit Methode fällt (nurSelbst: userId ist die eigene ID). */
export function istMethodenAusnahme(request, pfad) {
  return AUSNAHMEN_METHODE.some((a) => {
    if (a.methode !== request.method || a.pfad !== pfad) return false;
    if (!a.nurSelbst) return true;
    const eigene = request.konto?.user?.id;
    return Boolean(eigene) && request.params?.userId === eigene;
  });
}

/** true, wenn der Pfad (ohne Query) von der Lese-Sperre ausgenommen ist. */
export function istAusnahme(pfad) {
  if (AUSNAHMEN_GENAU.includes(pfad)) return true;
  return AUSNAHMEN_PRAEFIX.some((p) => pfad.startsWith(p));
}

const nurLesen = () => anfragefehler(403, 'read_only', 'Als Steuerberater kannst du hier nur lesen.');

/** Pfad der Anfrage ohne Query. Bevorzugt das Muster der gefundenen Route (robust gegen Kodierungen). */
function pfadVon(request) {
  const muster = request.routeOptions?.url;
  if (typeof muster === 'string' && muster) return muster;
  return String(request.url ?? '').split('?')[0];
}

/**
 * preHandler-Hook (App-Ebene) für /api/*: Rolle accountant darf nur lesen.
 * Andere Methoden als GET, HEAD, OPTIONS → 403 read_only, außer bei den Ausnahmen.
 */
export async function rollenSperre(request) {
  if (request.konto?.company?.role !== 'accountant') return;
  if (LESEND.has(request.method)) return;
  const pfad = pfadVon(request);
  if (!pfad.startsWith('/api/')) return;
  if (istAusnahme(pfad)) return;
  if (istMethodenAusnahme(request, pfad)) return;
  throw nurLesen();
}

/** preHandler: nur der Inhaber der aktiven Firma. Vorher requireKonto (oder hier mit prüfen). */
export async function requireInhaber(request) {
  if (request.konto?.company?.role !== 'owner') {
    throw anfragefehler(403, 'owner_only', 'Das darf nur der Inhaber der Firma.');
  }
}

/** preHandler: alle außer Steuerberater (owner und member). */
export async function requireSchreiben(request) {
  const role = request.konto?.company?.role;
  if (role !== 'owner' && role !== 'member') throw nurLesen();
}

/**
 * Plugin ohne Kapselung: hängt rollenSperre als preHandler an die ganze App.
 * Direkt nach kontoPlugin und vor allen Daten-Plugins registrieren.
 */
export async function rollenPlugin(app) {
  app.addHook('preHandler', rollenSperre);
}
rollenPlugin[Symbol.for('skip-override')] = true;

/** Alternative ohne Plugin: rollenSperreRegistrieren(app) direkt auf der obersten Ebene aufrufen. */
export function rollenSperreRegistrieren(app) {
  app.addHook('preHandler', rollenSperre);
}
