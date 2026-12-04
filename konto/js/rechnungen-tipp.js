// Info-Knopf („i“) mit Sprechblase, gleiches Verhalten wie in der Gratis-App (web/js/ui.js):
// Maus: beim Überfahren. Touch: antippen, verschwindet nach 8 s oder beim nächsten Tippen.
// Tastatur: beim Fokussieren, Esc schließt. Der Text steht im Attribut data-tip des Knopfs.
// Ausgabe nur über textContent.

const SVG_NS = 'http://www.w3.org/2000/svg';
const DAUER = 8000;
const mitPopover = typeof HTMLElement !== 'undefined' && 'popover' in HTMLElement.prototype;
let blase = null;
let besitzer = null;
let zeitgeber;

/** Neuer Info-Knopf mit dem gleichen Symbol wie in der App (Kreis mit i). */
export function infoKnopf(thema, tipp) {
  const knopf = document.createElement('button');
  knopf.type = 'button';
  knopf.className = 'r-info';
  knopf.setAttribute('aria-label', `Info: ${thema}`);
  knopf.dataset.tip = tipp;
  knopf.append(infoSymbol());
  return knopf;
}

export function infoSymbol() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'k-ikon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const kreis = document.createElementNS(SVG_NS, 'circle');
  kreis.setAttribute('cx', '12'); kreis.setAttribute('cy', '12'); kreis.setAttribute('r', '10');
  const pfad = document.createElementNS(SVG_NS, 'path');
  pfad.setAttribute('d', 'M12 16v-4M12 8h.01');
  svg.append(kreis, pfad);
  return svg;
}

function element() {
  if (!blase) {
    blase = document.createElement('div');
    blase.className = 'r-tipp';
    blase.id = 'r-tipp';
    blase.setAttribute('role', 'tooltip');
    blase.hidden = true;
    if (mitPopover) blase.popover = 'manual'; // oberste Ebene: liegt auch über offenen Dialogen
  }
  return blase;
}

function platziere(knopf) {
  const r = knopf.getBoundingClientRect();
  const b = blase.offsetWidth;
  const h = blase.offsetHeight;
  const abstand = 10;
  const oben = r.top - h - abstand >= 8;
  const links = Math.min(Math.max(8, r.left + r.width / 2 - b / 2), window.innerWidth - b - 8);
  blase.style.left = `${links}px`;
  blase.style.top = `${oben ? r.top - h - abstand : r.bottom + abstand}px`;
  blase.style.setProperty('--pfeil-x', `${r.left + r.width / 2 - links}px`);
  blase.dataset.seite = oben ? 'oben' : 'unten';
}

export function zeigeTipp(knopf, { selbstZu = false } = {}) {
  const t = element();
  t.textContent = knopf.dataset.tip;
  const wirt = knopf.closest('dialog[open]') ?? document.body;
  if (t.parentElement !== wirt) {
    if (mitPopover && t.matches(':popover-open')) t.hidePopover();
    wirt.append(t);
  }
  t.hidden = false;
  if (mitPopover && !t.matches(':popover-open')) t.showPopover();
  besitzer?.removeAttribute('aria-describedby');
  besitzer = knopf;
  knopf.setAttribute('aria-describedby', 'r-tipp');
  platziere(knopf);
  clearTimeout(zeitgeber);
  if (selbstZu) zeitgeber = setTimeout(verbergeTipp, DAUER);
}

export function verbergeTipp() {
  clearTimeout(zeitgeber);
  if (!blase || !besitzer) return;
  besitzer.removeAttribute('aria-describedby');
  besitzer = null;
  if (mitPopover && blase.matches(':popover-open')) blase.hidePopover();
  blase.hidden = true;
}

/** Einmal aufrufen: hört auf alle .r-info[data-tip] im Dokument. */
export function tippsAktivieren() {
  const knopfVon = (ziel) => ziel?.closest?.('.r-info[data-tip]');
  document.addEventListener('pointerover', (e) => {
    const k = knopfVon(e.target);
    if (k && e.pointerType === 'mouse') zeigeTipp(k);
  });
  document.addEventListener('pointerout', (e) => {
    const k = knopfVon(e.target);
    if (k && e.pointerType === 'mouse' && !k.contains(e.relatedTarget) && !k.matches(':focus-visible')) verbergeTipp();
  });
  document.addEventListener('pointerdown', (e) => {
    if (!besitzer || e.pointerType === 'mouse') return;
    if (knopfVon(e.target) !== besitzer) verbergeTipp();
  }, true);
  document.addEventListener('click', (e) => {
    const k = knopfVon(e.target);
    if (!k) return;
    e.preventDefault();
    if (e.pointerType === 'mouse') { zeigeTipp(k); return; }
    if (besitzer === k) verbergeTipp();
    else zeigeTipp(k, { selbstZu: true });
  });
  document.addEventListener('focusin', (e) => {
    const k = knopfVon(e.target);
    if (k && k.matches(':focus-visible')) zeigeTipp(k);
  });
  document.addEventListener('focusout', (e) => { if (knopfVon(e.target) === besitzer) verbergeTipp(); });
  // Esc schließt zuerst nur die Blase, nicht gleich den Dialog
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && besitzer) { e.preventDefault(); e.stopPropagation(); verbergeTipp(); }
  }, true);
  window.addEventListener('scroll', () => { if (besitzer) verbergeTipp(); }, { capture: true, passive: true });
  window.addEventListener('resize', () => { if (besitzer) verbergeTipp(); });
  document.addEventListener('close', verbergeTipp, true);
}
