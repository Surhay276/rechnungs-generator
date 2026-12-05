// Kündigungsbutton (§ 312k BGB): konto/kuendigen.html, ohne Anmeldung. Knopf genau „jetzt kündigen“.
// Außerordentlich nur mit Grund, Zeitpunkt nächstmöglich oder zu einem Datum. Prüfung: kuendigung() in abo-logik.js.
import { vertragFormular } from './abo-vertrag.js';
import { kuendigung, kuendigungZeilen, heuteTag, PFADE, KNOPF_KUENDIGEN } from './abo-logik.js';

const $ = (id) => document.getElementById(id);
const wert = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value ?? '';

$('knopf').textContent = KNOPF_KUENDIGEN;
$('datum').min = heuteTag();

function abgleichen() {
  $('grund-feld').hidden = wert('art') !== 'ausserordentlich';
  $('datum-feld').hidden = wert('zeitpunkt') !== 'datum';
}
for (const r of document.querySelectorAll('input[name="art"], input[name="zeitpunkt"]')) r.addEventListener('change', abgleichen);
abgleichen();

vertragFormular({
  pfad: PFADE.kuendigung,
  zeilen: kuendigungZeilen,
  pruefen: () => kuendigung({
    art: wert('art'), grund: $('grund').value, name: $('name').value, email: $('email').value,
    vertrag: $('vertrag').value, zeitpunkt: wert('zeitpunkt'), datum: $('datum').value,
  }),
});
