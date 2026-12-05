// Farbrad für eine eigene Rechnungsfarbe (Reiter „Rechnung“ in konto/einstellungen.html).
// Reine DOM-Komponente: Farbton rundherum, Sättigung zur Mitte, Helligkeit als Regler, daneben
// optional ein Zusatz (im Reiter Rechnung das Hex-Feld). Klappt ruhig auf (ohne Kasten, ohne
// Abbrechen/Übernehmen): jede Änderung wirkt sofort, Rückgängig macht „Verwerfen“ im Formular.
// Logik (Winkel, Tastatur, Texte): farbrad-logik.js. DOM nur über createElement/textContent (strenge CSP).
import { hsvToHex, hexToHsv, punktImRad, griffLage, tasteImRad, helligkeitNachTipp, radText } from './farbrad-logik.js';

const neu = (tag, klasse, text) => {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text) e.textContent = text;
  return e;
};

const ruhig = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Baut das Farbrad. `aendern(hex)` läuft bei jeder Bewegung (Live-Vorschau),
 * `fertig({ uebernommen, still })` beim Schließen (still: ohne Fokuswechsel, z. B. weil ein Farbkreis gewählt wurde).
 * `zusatz`: Element, das unter dem Helligkeitsregler steht (z. B. das Hex-Feld).
 * Zu ist das Rad nicht sichtbar und nicht erreichbar (Klasse statt hidden, damit es weich aufklappt).
 * @returns {{ element: HTMLElement, oeffnen(hex: string): void, schliessen(zurueck?: boolean, optionen?: { still?: boolean }): void, setze(hex: string): void, offen(): boolean }}
 */
export function erstelleFarbrad({ id = 'farbrad', aendern = () => {}, fertig = () => {}, zusatz = null } = {}) {
  const feld = neu('div', 'fr-feld');
  feld.id = id;
  feld.inert = true;
  feld.setAttribute('role', 'group');
  feld.setAttribute('aria-label', 'Eigene Farbe');
  const innen = neu('div', 'fr-innen');

  const rad = neu('div', 'fr-rad');
  const griff = neu('span', 'fr-griff');
  griff.tabIndex = 0;
  griff.setAttribute('role', 'slider');
  griff.setAttribute('aria-label', 'Farbton und Sättigung');
  griff.setAttribute('aria-description', 'Pfeiltasten links und rechts für den Farbton, hoch und runter für die Sättigung');
  griff.setAttribute('aria-valuemin', '0');
  griff.setAttribute('aria-valuemax', '359');
  rad.append(griff);

  const seite = neu('div', 'fr-seite');
  const hellFeld = neu('label', 'k-feld fr-hell-feld');
  const hell = neu('input', 'fr-hell');
  hell.type = 'range';
  hell.min = '0';
  hell.max = '100';
  hell.step = '1';
  hellFeld.append(neu('span', 'k-label', 'Helligkeit'), hell);

  seite.append(hellFeld);
  if (zusatz) seite.append(zusatz);
  innen.append(rad, seite);
  feld.append(innen);

  let stand = null; // { h, s, v, vorher }

  function zeige() {
    const { h, s, v } = stand;
    const hex = hsvToHex(h, s, v);
    const { x, y } = griffLage(h, s);
    griff.style.setProperty('left', `${x}%`);
    griff.style.setProperty('top', `${y}%`);
    griff.style.setProperty('--fr-farbe', hex);
    griff.setAttribute('aria-valuenow', String(Math.round(h)));
    griff.setAttribute('aria-valuetext', radText(stand));
    rad.style.setProperty('--fr-dunkel', String(1 - v));
    hell.value = String(Math.round(v * 100));
    hell.style.setProperty('--fr-hell-bis', hsvToHex(h, s, 1));
    hell.setAttribute('aria-valuetext', `${hell.value} %`);
  }

  function setzeStand(teil) {
    Object.assign(stand, teil);
    zeige();
    aendern(hsvToHex(stand.h, stand.s, stand.v));
  }

  function ausZeiger(e) {
    const r = rad.getBoundingClientRect();
    const { h, s } = punktImRad(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), r.width / 2);
    setzeStand({ h, s, v: helligkeitNachTipp(stand.v) });
  }

  rad.addEventListener('pointerdown', (e) => {
    if (!stand) return;
    e.preventDefault();
    rad.setPointerCapture(e.pointerId);
    griff.focus({ preventScroll: true });
    ausZeiger(e);
  });
  rad.addEventListener('pointermove', (e) => { if (stand && rad.hasPointerCapture(e.pointerId)) ausZeiger(e); });

  griff.addEventListener('keydown', (e) => {
    const naechster = stand && tasteImRad(stand, e.key, e.shiftKey);
    if (!naechster) return;
    e.preventDefault();
    setzeStand(naechster);
  });
  hell.addEventListener('input', () => setzeStand({ v: Number(hell.value) / 100 }));

  function schliessen(zurueck = false, { still = false } = {}) {
    if (!stand) return;
    const vorher = stand.vorher;
    stand = null;
    feld.classList.remove('ist-offen');
    feld.inert = true;
    if (zurueck) aendern(vorher);
    fertig({ uebernommen: !zurueck, still });
  }
  // Escape klappt nur zu; die gewählte Farbe bleibt (sie wirkt ja schon sofort)
  feld.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    schliessen(false);
  });

  return {
    element: feld,
    oeffnen(hex) {
      stand = { ...hexToHsv(hex), vorher: hex };
      feld.inert = false;
      feld.classList.add('ist-offen');
      zeige();
      griff.focus({ preventScroll: true });
      // Erst nach dem Aufklappen (Übergang in farbrad.css) sanft in Sicht holen, falls nötig
      setTimeout(() => feld.scrollIntoView({ block: 'nearest', behavior: ruhig() ? 'auto' : 'smooth' }), ruhig() ? 0 : 230);
    },
    schliessen,
    /** Von außen (Hex-Feld) gesetzte Farbe übernehmen, ohne `aendern` auszulösen. */
    setze(hex) {
      if (!stand) return;
      Object.assign(stand, hexToHsv(hex));
      zeige();
    },
    offen: () => stand !== null,
  };
}
