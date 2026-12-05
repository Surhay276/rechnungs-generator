// Sprachwahl mit Flaggen: ersetzt ein natives <select> optisch durch einen Knopf mit Auswahlliste
// (Flagge, Name in der eigenen Sprache, Haken bei der aktiven). Das <select> bleibt die Quelle der Wahrheit:
// Eine Auswahl setzt select.value und löst 'change' aus, Code wie einstellungen.js bleibt unverändert.
// Nach select.value = … von außen: aktualisiere() aufrufen.
// Muster: WAI-ARIA Listbox (Pfeiltasten, Pos1/Ende, Enter/Leertaste, Escape), Ausgabe nur über textContent.
import { ikon } from './ikonen.js';

const FLAGGE = (code) => `/konto/img/flagge-${code}.svg`;

function el(tag, klasse, attrs = {}) {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

function flagge(code) {
  // Leeres alt: Der Sprachname steht direkt daneben
  return el('img', 'k-sw-flagge', { src: FLAGGE(code), alt: '', width: '20', height: '15', decoding: 'async' });
}

/**
 * @param {HTMLSelectElement} select  Optionen mit value (de/en/tr), Text = Sprachname, lang-Attribut
 * @returns {{ aktualisiere(): void }}
 */
export function sprachwahl(select) {
  const id = select.id || 'sprachwahl';
  const listeId = `${id}-liste`;
  const wurzel = el('div', 'k-sw');
  const knopf = el('button', 'k-sw-knopf', {
    type: 'button', id: `${id}-knopf`, 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-controls': listeId,
  });
  const beschreibung = select.getAttribute('aria-describedby');
  if (beschreibung) knopf.setAttribute('aria-describedby', beschreibung);
  const knopfFlagge = flagge(select.value || 'de');
  const knopfName = el('span', 'k-sw-name', { translate: 'no' });
  knopf.append(knopfFlagge, knopfName, ikon('chevron-down', 'k-ikon k-sw-pfeil'));

  const liste = el('ul', 'k-sw-liste', { role: 'listbox', id: listeId, tabindex: '-1' });
  liste.hidden = true;
  const optionen = [...select.options].map((o) => {
    const li = el('li', 'k-sw-option', { role: 'option', id: `${id}-${o.value}`, 'data-wert': o.value, translate: 'no' });
    if (o.lang) li.lang = o.lang;
    const name = el('span', 'k-sw-name');
    name.textContent = o.textContent;
    li.append(flagge(o.value), name, ikon('check', 'k-ikon k-sw-haken'));
    liste.append(li);
    return li;
  });

  // Sichtbare Beschriftung (<label for=select>) auf den Knopf umhängen
  const label = select.id ? document.querySelector(`label[for="${select.id}"]`) : null;
  if (label) { label.htmlFor = knopf.id; if (!label.id) label.id = `${id}-label`; liste.setAttribute('aria-labelledby', label.id); }
  select.hidden = true;
  select.tabIndex = -1;
  select.after(wurzel);
  wurzel.append(knopf, liste);

  let markiert = 0;
  const offen = () => !liste.hidden;

  function aktualisiere() {
    const wert = select.value;
    const o = [...select.options].find((x) => x.value === wert) ?? select.options[0];
    knopfFlagge.src = FLAGGE(o.value);
    knopfName.textContent = o.textContent;
    if (o.lang) knopfName.lang = o.lang;
    for (const li of optionen) li.setAttribute('aria-selected', String(li.dataset.wert === o.value));
  }

  function markiere(i) {
    markiert = (i + optionen.length) % optionen.length;
    optionen.forEach((li, j) => li.classList.toggle('ist-markiert', j === markiert));
    liste.setAttribute('aria-activedescendant', optionen[markiert].id);
    optionen[markiert].scrollIntoView?.({ block: 'nearest' });
  }

  function oeffne() {
    if (offen()) return;
    liste.hidden = false;
    knopf.setAttribute('aria-expanded', 'true');
    markiere(Math.max(0, optionen.findIndex((li) => li.dataset.wert === select.value)));
    liste.focus();
    document.addEventListener('pointerdown', aussen, true);
  }

  function schliesse(fokus = true) {
    if (!offen()) return;
    liste.hidden = true;
    knopf.setAttribute('aria-expanded', 'false');
    liste.removeAttribute('aria-activedescendant');
    document.removeEventListener('pointerdown', aussen, true);
    if (fokus) knopf.focus();
  }

  function aussen(e) { if (!wurzel.contains(e.target)) schliesse(false); }

  function waehle(i) {
    const wert = optionen[i].dataset.wert;
    schliesse();
    if (wert === select.value) return;
    select.value = wert;
    aktualisiere();
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  knopf.addEventListener('click', () => (offen() ? schliesse() : oeffne()));
  knopf.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); oeffne(); }
  });
  liste.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); markiere(markiert + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); markiere(markiert - 1); }
    else if (e.key === 'Home') { e.preventDefault(); markiere(0); }
    else if (e.key === 'End') { e.preventDefault(); markiere(optionen.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); waehle(markiert); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); schliesse(); }
    else if (e.key === 'Tab') schliesse(false);
  });
  liste.addEventListener('click', (e) => {
    const li = e.target.closest('.k-sw-option');
    if (li) waehle(optionen.indexOf(li));
  });
  liste.addEventListener('pointermove', (e) => {
    const li = e.target.closest('.k-sw-option');
    if (li) markiere(optionen.indexOf(li));
  });
  // Deaktivieren während des Speicherns (einstellungen.js setzt select.disabled)
  new MutationObserver(() => { knopf.disabled = select.disabled; }).observe(select, { attributes: true, attributeFilter: ['disabled'] });

  aktualisiere();
  return { aktualisiere, knopf };
}
