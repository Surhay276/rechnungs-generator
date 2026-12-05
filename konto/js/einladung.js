// Einladung annehmen (Link aus der E-Mail mit Token im Fragment): Token aus dem Fragment lesen und sofort aus der
// Adresse entfernen. Für den Umweg über die Anmeldung bleibt er nur im sessionStorage dieses Tabs,
// nie in einer Adresse. Danach geht es zur Übersicht.
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { bindeStaerke, passwortZuBekannt, TEXT_ZU_BEKANNT } from './passwort-staerke.js';
import { aktuelleSprache } from './sprache.js';
import { api } from './api.js';
import {
  beimAbsenden, allePasswortUmschalter, markiere, zeigeMeldung, tokenAusHash, wiederholungBinden,
  PASSWORT_MIN, PASSWORT_MAX,
} from './formular.js';
import {
  PFADE, mapEinladung, einladungsSatz, einladungsAnsicht, rollenName, ROLLEN_TIPP, fehlerText, tokenGueltig,
  SPEICHER_SCHLUESSEL,
} from './team-logik.js';
import { tippsAktivieren } from './rechnungen-tipp.js';

const $ = (id) => document.getElementById(id);
const TEILE = ['teil-annehmen', 'teil-andere', 'teil-anmelden', 'formular'];
const zustand = { token: '', einladung: null, ich: null };

function merke(token) {
  try { sessionStorage.setItem(SPEICHER_SCHLUESSEL, token); } catch { /* egal */ }
}
function gemerkt() {
  try { return tokenGueltig(sessionStorage.getItem(SPEICHER_SCHLUESSEL)); } catch { return ''; }
}
function vergiss() {
  try { sessionStorage.removeItem(SPEICHER_SCHLUESSEL); } catch { /* egal */ }
}

function fertig() {
  $('laden').hidden = true;
  $('inhalt').removeAttribute('aria-busy');
}

function ungueltig(text) {
  vergiss();
  fertig();
  if (text) $('ungueltig-text').textContent = text;
  $('ansicht-einladung').hidden = true;
  $('ansicht-ungueltig').hidden = false;
}

function zumKonto() {
  vergiss();
  location.replace('/konto/');
}

function zeige() {
  const e = zustand.einladung;
  const ansicht = einladungsAnsicht(e, zustand.ich);
  $('satz').textContent = einladungsSatz(e);
  const info = $('rolle-info');
  info.dataset.tip = ROLLEN_TIPP[e.rolle];
  info.setAttribute('aria-label', `Info: ${rollenName(e.rolle)}`);
  for (const id of TEILE) $(id).hidden = true;
  if (ansicht === 'annehmen') {
    $('annehmen-email').textContent = zustand.ich.user.email;
    $('teil-annehmen').hidden = false;
  } else if (ansicht === 'andere') {
    $('andere-ich').textContent = zustand.ich.user.email;
    $('andere-an').textContent = e.email;
    $('teil-andere').hidden = false;
  } else if (ansicht === 'anmelden') {
    $('anmelden-email').textContent = e.email;
    $('teil-anmelden').hidden = false;
  } else {
    $('reg-email').value = e.email;
    $('formular').hidden = false;
  }
  fertig();
  $('ansicht-einladung').hidden = false;
}

// ---------- Annehmen (angemeldet, passende E-Mail) ----------
$('annehmen').addEventListener('click', async () => {
  const knopf = $('annehmen');
  knopf.disabled = true;
  knopf.setAttribute('aria-busy', 'true');
  zeigeMeldung($('meldung-annehmen'), '');
  try {
    await api('POST', PFADE.annehmen, { token: zustand.token });
    zumKonto();
  } catch (err) {
    knopf.disabled = false;
    knopf.removeAttribute('aria-busy');
    if (err?.code === 'invite_invalid') { ungueltig(); return; }
    zeigeMeldung($('meldung-annehmen'), fehlerText(err), 'fehler');
  }
});

// ---------- Andere E-Mail angemeldet: abmelden und neu entscheiden ----------
$('abmelden').addEventListener('click', async () => {
  const knopf = $('abmelden');
  knopf.disabled = true;
  knopf.setAttribute('aria-busy', 'true');
  try {
    await api('POST', PFADE.abmelden);
    // Den gemerkten Cloud-Abgleich vergessen, wie beim Abmelden in der Übersicht
    try { localStorage.removeItem('saldwell:cloud:v1'); localStorage.removeItem('saldwell-archiv-hochgeladen'); } catch { /* egal */ }
    zustand.ich = null;
    zeige();
  } catch (err) {
    zeigeMeldung($('meldung-andere'), fehlerText(err), 'fehler');
  } finally {
    knopf.disabled = false;
    knopf.removeAttribute('aria-busy');
  }
});

// ---------- Neues Konto: nur Passwort festlegen ----------
const passwort = $('passwort');
const zustimmung = $('zustimmung');
const datenschutz = $('datenschutz');
allePasswortUmschalter();
bindeStaerke(passwort, $('passwort-staerke'), { email: () => $('reg-email').value });
const gleich = wiederholungBinden(passwort, $('passwort2'), $('passwort2-hinweis'));
zustimmung.addEventListener('change', () => markiere(zustimmung, false));
datenschutz.addEventListener('change', () => markiere(datenschutz, false));

beimAbsenden($('formular'), $('meldung'), {
  ladeText: 'Konto wird angelegt …',
  pruefen() {
    const laenge = [...passwort.value].length;
    markiere(passwort, laenge < PASSWORT_MIN || laenge > PASSWORT_MAX);
    markiere(zustimmung, !zustimmung.checked);
    markiere(datenschutz, !datenschutz.checked);
    const gleichOk = gleich();
    if (laenge < PASSWORT_MIN) return `Dein Passwort braucht mindestens ${PASSWORT_MIN} Zeichen.`;
    if (laenge > PASSWORT_MAX) return `Dein Passwort darf höchstens ${PASSWORT_MAX} Zeichen haben.`;
    if (passwortZuBekannt(passwort.value)) { markiere(passwort, true); return TEXT_ZU_BEKANNT; }
    if (!gleichOk) return 'Die Passwörter stimmen nicht überein.';
    if (!zustimmung.checked) return 'Bitte akzeptiere die AGB.';
    if (!datenschutz.checked) return 'Bitte bestätige, dass du die Datenschutzerklärung gelesen hast.';
    return '';
  },
  async senden() {
    try {
      await api('POST', PFADE.registrieren, { token: zustand.token, passwort: passwort.value, sprache: aktuelleSprache(), zustimmung: true, datenschutz: true });
    } catch (err) {
      if (err?.code === 'account_exists') {
        // Es gibt doch schon ein Konto: zur Anmeldung wechseln
        passwort.value = '';
        zustand.einladung = { ...zustand.einladung, kontoVorhanden: true };
        zeige();
        return;
      }
      if (err?.code === 'invite_invalid') { ungueltig(); return; }
      throw err;
    }
    passwort.value = '';
    zumKonto();
  },
});

// ---------- Start ----------
async function start() {
  tippsAktivieren();
  const ausHash = tokenAusHash();
  if (ausHash) merke(ausHash);
  zustand.token = ausHash || gemerkt();
  if (!zustand.token) {
    ungueltig('Der Link ist unvollständig. Öffne ihn bitte direkt aus der E-Mail.');
    return;
  }
  try {
    zustand.einladung = mapEinladung(await api('GET', PFADE.einladungLesen(zustand.token)));
  } catch (err) {
    if (err?.status === 404 || err?.code === 'invite_invalid') { ungueltig(); return; }
    fertig();
    $('fehler').textContent = 'Die Einladung konnte gerade nicht geladen werden. Lade die Seite gleich noch einmal.';
    $('fehler').hidden = false;
    return;
  }
  try {
    zustand.ich = await api('GET', PFADE.ich);
  } catch {
    zustand.ich = null; // nicht angemeldet
  }
  zeige();
}

start();
