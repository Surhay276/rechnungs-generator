/**
 * Fenster nach „PDF exportieren“: Die Rechnung ist fertig, und jetzt? Senden per E-Mail (am Handy über das
 * Teilen-Menü mit dem PDF als Anhang, sonst im E-Mail-Programm mit fertigem Text), PDF ansehen oder fertig.
 * Die E-Mail des Kunden lässt sich hier nachtragen und wird beim gespeicherten Kunden gemerkt.
 */
import { $, toast } from './ui.js?v=43';
import { state, persist } from './store.js?v=43';
import { mailText, mailtoLink, sendeWeg } from './fertig-logik.js?v=43';
import { isValidEmail } from '../../shared/checks.js?v=43';

/** @returns {{ zeigen(p: { inv, file: File, url: string, betrag: string, faellig: string, firma: string, mobil: boolean }): Promise<void> }} */
export function initFertig() {
  const dialog = $('#fertig');
  if (!dialog) return { zeigen: async () => {} };
  let aktuell = null;

  const email = $('#fertig-email');
  const fehler = $('#fertig-fehler');
  const zeigeFehler = (text) => { fehler.textContent = text; fehler.hidden = !text; email.toggleAttribute('aria-invalid', Boolean(text)); };
  email.addEventListener('input', () => zeigeFehler(''));

  /** E-Mail beim gespeicherten Kunden merken (die abgeschlossene Rechnung selbst bleibt unverändert). */
  function merkeEmail(wert) {
    const id = aktuell?.inv.customer?.id;
    const kunde = id && state.store.customers.find((c) => c.id === id);
    if (kunde && kunde.email !== wert) { kunde.email = wert; persist(); }
  }

  $('#fertig-senden').addEventListener('click', async () => {
    if (!aktuell) return;
    const wert = email.value.trim();
    if (wert && !isValidEmail(wert)) { zeigeFehler('Diese E-Mail-Adresse stimmt nicht.'); email.focus(); return; }
    if (wert) merkeEmail(wert);
    const { betreff, text } = aktuell.mail;
    if (aktuell.weg === 'teilen') {
      try {
        await navigator.share({ files: [aktuell.file], title: betreff, text });
        dialog.close('gesendet');
      } catch (err) {
        if (err?.name !== 'AbortError') toast('Teilen hat nicht geklappt.');
      }
      return;
    }
    location.href = mailtoLink(wert, aktuell.mail);
    $('#fertig-hinweis').hidden = false;
  });

  $('#fertig-oeffnen').addEventListener('click', () => {
    if (aktuell?.url) window.open(aktuell.url, '_blank', 'noopener');
  });

  function zeigen({ inv, file, url, betrag, faellig, firma, mobil }) {
    const storno = inv.kind === 'storno';
    const teilenMitDatei = Boolean(navigator.canShare?.({ files: [file] }));
    aktuell = {
      inv, file, url,
      mail: mailText({ nummer: inv.number, betrag, faellig, firma, storno }),
      weg: sendeWeg({ teilenMitDatei, mobil }),
    };
    const kunde = inv.customer?.name?.trim();
    $('#fertig-text').textContent = `${inv.number}${kunde ? ` für ${kunde}` : ''} ist als PDF gespeichert.`;
    email.value = inv.customer?.email ?? state.store.customers.find((c) => c.id === inv.customer?.id)?.email ?? '';
    zeigeFehler('');
    $('#fertig-hinweis').hidden = true;
    $('#fertig-senden-text').textContent = aktuell.weg === 'teilen' ? 'PDF senden' : 'Per E-Mail senden';
    return new Promise((fertig) => {
      dialog.addEventListener('close', () => fertig(), { once: true });
      dialog.showModal();
      $('#fertig-senden').focus({ focusVisible: false });
    });
  }

  return { zeigen };
}
