// E-Mail bestätigen: Token aus #token=…, sofort aus der Adresse entfernen, dann an den Server schicken.
// Der Server legt dabei direkt eine Sitzung an (wie bei der Anmeldung): danach geht es ohne zweites Passwort
// weiter zum sicheren weiter aus dem Link oder zur Übersicht (dort greift die Einrichtungs-Umleitung).
// War das Konto schon bestätigt: Hinweis mit Knopf zur Anmeldung. Link ungültig oder abgelaufen: gleich hier
// einen neuen Link anfordern (POST /api/konto/bestaetigung-anfordern, Antwort immer gleich).
// Merker von der Website (&plan=, &von=) gehen in den sessionStorage dieses Tabs (merker.js).
import { api } from './api.js';
import {
  tokenAusHash, fehlerText, zeigeAnsicht, anmeldeAdresse, sicheresZiel, beimAbsenden, markiere, siehtAusWieEmail,
  TEXT_MAIL_UNTERWEGS,
} from './formular.js';
import { merkeAus } from './merker.js';

const laden = document.getElementById('ansicht-laden');
const erfolg = document.getElementById('ansicht-erfolg');
const schon = document.getElementById('ansicht-schon');
const fehler = document.getElementById('ansicht-fehler');
const fehlerTextEl = document.getElementById('fehler-text');

const AUTOMATISCH_MS = 1200;

// weiter und Merker vor dem Token lesen: tokenAusHash() entfernt das ganze Fragment aus der Adresse
const teile = new URLSearchParams(location.hash.slice(1));
const weiter = teile.get('weiter') || '';
merkeAus(teile);
const token = tokenAusHash();

// ---------- Neuen Link anfordern (Fehleransicht) ----------
const form = document.getElementById('formular');
const email = document.getElementById('email');
const gesendet = document.getElementById('gesendet');
beimAbsenden(form, document.getElementById('meldung'), {
  ladeText: 'Wird geschickt …',
  felder: { invalid_email: email },
  pruefen() {
    const ok = siehtAusWieEmail(email.value.trim());
    markiere(email, !ok, 'Bitte gib eine gültige E-Mail-Adresse ein.');
    return ok ? '' : 'Bitte gib eine gültige E-Mail-Adresse ein.';
  },
  async senden() {
    const body = { email: email.value.trim() };
    const ziel = sicheresZiel(weiter, '');
    if (ziel) body.weiter = ziel;
    // Immer dieselbe Antwort, egal ob es ein offenes Konto gibt (keine Aufzählung)
    await api('POST', '/api/konto/bestaetigung-anfordern', body);
    gesendet.textContent = TEXT_MAIL_UNTERWEGS;
  },
});

function zeigeFehler(text) {
  fehlerTextEl.textContent = text;
  zeigeAnsicht(laden, fehler);
}

async function bestaetigen() {
  if (!token) {
    zeigeFehler('In diesem Link fehlt etwas. Öffne bitte den Link aus der E-Mail noch einmal.');
    return;
  }
  let antwort;
  try {
    antwort = await api('POST', '/api/konto/bestaetigen', { token });
  } catch (e) {
    zeigeFehler(e.code === 'invalid_token' ? 'Der Link ist ungültig, abgelaufen oder wurde schon benutzt.' : fehlerText(e));
    return;
  }
  if (!antwort?.angemeldet) {
    // Schon bestätigt: anmelden wie gewohnt (E-Mail vorbefüllt, weiter bleibt)
    document.getElementById('schon-anmelden').href = anmeldeAdresse({ email: antwort?.email ?? '', weiter, bestaetigt: true });
    zeigeAnsicht(laden, schon);
    return;
  }
  const ziel = sicheresZiel(weiter);
  document.getElementById('erfolg-weiter').href = ziel;
  zeigeAnsicht(laden, erfolg);
  setTimeout(() => location.replace(ziel), AUTOMATISCH_MS);
}

bestaetigen();
