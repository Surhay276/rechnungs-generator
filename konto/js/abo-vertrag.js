// Gemeinsamer Ablauf für Kündigen (kuendigen.html, § 312k BGB) und Widerrufen (widerrufen.html, § 356a BGB):
// ohne Anmeldung nutzbar. Angemeldet füllt die Seite Name und E-Mail vor. Nach dem Senden: Bestätigung mit
// Datum und Uhrzeit des Eingangs (eingegangenAm vom Server). Ausgabe nur über textContent (strenge CSP).
import { api } from './api.js';
import { beimAbsenden, markiere, zeigeAnsicht } from './formular.js';
import { aboFehlerText, eingangText } from './abo-logik.js';

const $ = (id) => document.getElementById(id);

/** Name und E-Mail aus dem Konto übernehmen, wenn angemeldet und die Felder noch leer sind. */
async function vorbelegen() {
  try {
    const ich = await api('GET', '/api/konto/ich');
    if (ich?.user?.email && !$('email').value) $('email').value = ich.user.email;
    if (ich?.user?.name && !$('name').value) $('name').value = ich.user.name;
  } catch { /* ohne Anmeldung: leer lassen */ }
}

/**
 * @param {{ pruefen: () => ({ fehler?: Record<string,string>, koerper?: object }), pfad: string,
 *   zeilen: (koerper: object) => Array<{ name: string, wert: string }> }} ablauf
 */
export function vertragFormular({ pruefen, pfad, zeilen }) {
  const form = $('formular');
  const meldung = $('meldung');
  let koerper = null;
  beimAbsenden(form, meldung, {
    ladeText: 'Wird gesendet …',
    pruefen() {
      const ergebnis = pruefen();
      // Jeder Fehler steht an seinem Feld (Untitled UI), der Kasten oben bleibt für Server-Fehler
      for (const feld of form.querySelectorAll('input[id], textarea[id]')) {
        const text = ergebnis.fehler?.[feld.id] ?? '';
        markiere(feld, Boolean(text), text);
      }
      if (ergebnis.fehler) return 'Bitte prüf die markierten Felder.';
      koerper = ergebnis.koerper;
      return '';
    },
    async senden() {
      let antwort;
      try {
        antwort = await api('POST', pfad, koerper);
      } catch (err) {
        // Eigene Texte für die Fehler der Vertragsrouten
        throw Object.assign(new Error(aboFehlerText(err)), { status: 400, code: '' });
      }
      $('eingang').textContent = `Eingegangen am ${eingangText(antwort?.eingegangenAm)}`;
      $('erfolg-email').textContent = koerper.email;
      const liste = zeilen(koerper).map((z) => {
        const reihe = document.createElement('div');
        reihe.className = 'ab-uebersicht-zeile';
        const dt = document.createElement('dt');
        dt.textContent = z.name;
        const dd = document.createElement('dd');
        dd.textContent = z.wert;
        reihe.append(dt, dd);
        return reihe;
      });
      $('zeilen').replaceChildren(...liste);
      zeigeAnsicht($('ansicht-formular'), $('ansicht-erfolg'));
    },
  });
  vorbelegen();
}
