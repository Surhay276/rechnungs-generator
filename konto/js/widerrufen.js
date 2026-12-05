// Widerrufsbutton (§ 356a BGB): konto/widerrufen.html, ohne Anmeldung. Nur Name, E-Mail und Vertrag, kein Grund.
// Knopf genau „Widerruf bestätigen“. Prüfung: widerruf() in abo-logik.js.
import { vertragFormular } from './abo-vertrag.js';
import { widerruf, widerrufZeilen, PFADE, KNOPF_WIDERRUF } from './abo-logik.js';

const $ = (id) => document.getElementById(id);

$('knopf').textContent = KNOPF_WIDERRUF;

vertragFormular({
  pfad: PFADE.widerruf,
  zeilen: widerrufZeilen,
  pruefen: () => widerruf({ name: $('name').value, email: $('email').value, vertrag: $('vertrag').value }),
});
