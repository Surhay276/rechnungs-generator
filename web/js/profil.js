/**
 * Profil-Knopf oben rechts in der Gratis-App: zeigt, dass man sich jederzeit anmelden oder registrieren kann.
 *
 * Statische Kopie (saldwell.com/app/, ohne Cloud-Brücke): Tipp öffnet „Dein Konto“ (am Handy als Blatt von unten,
 * am PC als kleines Fenster am Knopf). Solange es Konten auf saldwell.com nicht öffentlich gibt, führen beide
 * Wege zum Hinweis „Konten kommen bald.“ mit Link zur Warteliste.
 * Am Server setzt die Cloud-Brücke ihren eigenen Knopf (#sw-konto): Dann bleibt dieser Knopf aus, damit es nur
 * ein Profil gibt.
 *
 * Die reinen Hilfsfunktionen oben laufen auch in Node (Tests); DOM nur in initProfil.
 * Bewusst ohne ui.js: das Modul greift beim Laden auf document zu.
 */

/** Ziele der Konto-Wege, nur hier gepflegt. */
export const KONTO_ZIELE = Object.freeze({
  registrieren: '/konto/registrieren.html',
  anmelden: '/konto/anmelden.html?weiter=/',
});
/** Warteliste, solange es Konten noch nicht öffentlich gibt (statische Kopie). */
export const WARTELISTE = '/de/warteliste/';

export const PROFIL_TEXTE = Object.freeze({
  bald: 'Konten kommen bald.',
  benachrichtigen: 'Benachrichtigen lassen',
});

/**
 * Läuft die App als statische Kopie (ohne Cloud-Brücke)? Wie mitBruecke() in onboarding.js, nur umgekehrt:
 * unter /app/ immer statisch, sonst entscheidet das Skript der Brücke.
 */
export const statischeKopie = (doc = globalThis.document, pfad = globalThis.location?.pathname ?? '') =>
  pfad.startsWith('/app/') || !doc?.querySelector?.('script[src*="cloud-bruecke"]');

/**
 * Was die Knöpfe „Konto erstellen“ und „Anmelden“ tun.
 * @param {boolean} statisch
 * @returns {{ art: 'bald', warteliste: string } | { art: 'konto', registrieren: string, anmelden: string }}
 */
export function kontoWege(statisch) {
  return statisch ? { art: 'bald', warteliste: WARTELISTE } : { art: 'konto', ...KONTO_ZIELE };
}

// ---------- Oberfläche ----------

/** Bindet #profil-knopf und das Fenster #profil an. */
export function initProfil() {
  const knopf = document.getElementById('profil-knopf');
  const dialog = document.getElementById('profil');
  if (!knopf || !dialog) return;
  // Am Server zeigt die Cloud-Brücke ihr eigenes Profil (#sw-konto)
  if (!statischeKopie()) { knopf.hidden = true; return; }
  knopf.hidden = false;
  const wege = kontoWege(true);
  const bald = document.getElementById('profil-bald');

  function zeigeBald() {
    // Text erst setzen, wenn die Zeile sichtbar ist: so sagen Screenreader die Statusmeldung an
    bald.hidden = false;
    requestAnimationFrame(() => {
      const link = document.createElement('a');
      link.href = wege.warteliste;
      link.textContent = PROFIL_TEXTE.benachrichtigen;
      bald.replaceChildren(`${PROFIL_TEXTE.bald} `, link);
    });
  }
  const gehe = (ziel) => () => {
    if (wege.art === 'bald') zeigeBald();
    else location.assign(wege[ziel]);
  };
  document.getElementById('profil-registrieren').addEventListener('click', gehe('registrieren'));
  document.getElementById('profil-anmelden').addEventListener('click', gehe('anmelden'));

  knopf.addEventListener('click', () => {
    bald.hidden = true;
    bald.replaceChildren();
    dialog.showModal();
    knopf.setAttribute('aria-expanded', 'true');
  });
  dialog.addEventListener('close', () => knopf.setAttribute('aria-expanded', 'false'));
  // Tipp neben das Fenster (auf den abgedunkelten Hintergrund) schließt es
  dialog.addEventListener('click', (e) => { if (e.target === dialog || e.target.closest('[data-profil-zu]')) dialog.close(); });
}
