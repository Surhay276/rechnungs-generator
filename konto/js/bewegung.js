// Gemeinsame Micro-Animationen fürs Konto. Gehört zu konto/css/bewegung.css.
// Alle Funktionen respektieren prefers-reduced-motion: dann gibt es den Endzustand sofort.
// DOM nur über textContent und createElementNS, keine HTML-Strings (strenge CSP).

const SVG_NS = 'http://www.w3.org/2000/svg';

export function wenigBewegung() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Ankunft auf einer Seite: in den ersten ANKUNFT_MS nach dem Seitenaufruf kommt Inhalt ohne Bewegung.
// Er stammt dann aus dem Zwischenspeicher oder war sofort da, der Seitenwechsel blendet schon über; ein
// zweites Einblenden (oder Hochzählen ab 0 bei jedem Besuch) wirkt wie Ruckeln. Wer auf das Netz warten
// musste und ein Skelett gesehen hat, bekommt das Einblenden weiter.
const ANKUNFT_MS = 400;
function ankunft() {
  return typeof performance !== 'undefined' && performance.now() < ANKUNFT_MS;
}

// Element (erneut) einblenden. Nützlich nach dem Austausch von Inhalten.
export function einblenden(el) {
  if (!el) return;
  if (ankunft()) { el.classList.remove('einblenden'); return; }
  el.classList.remove('einblenden');
  void el.offsetWidth; // Animation neu starten
  el.classList.add('einblenden');
}

// Kinder eines Containers gestaffelt einblenden (setzt --i je Kind).
export function einblendenFolge(container) {
  if (!container) return;
  container.classList.remove('einblenden-folge');
  if (ankunft()) return;
  [...container.children].forEach((kind, i) => kind.style.setProperty('--i', String(i)));
  void container.offsetWidth;
  container.classList.add('einblenden-folge');
}

// Zahl in Cent von 0 (oder vom alten Wert) auf den Zielwert zählen.
// Rechnet nur mit ganzen Cent; formatFn bekommt Cent und liefert den Text.
export function zaehleHoch(el, zielCent, formatFn, { dauer = 480 } = {}) {
  if (!el) return;
  const ziel = Math.round(Number(zielCent) || 0);
  const start = Math.round(Number(el.dataset.cent) || 0);
  el.dataset.cent = String(ziel);
  el.classList.add('zahl');
  if (wenigBewegung() || ankunft() || start === ziel || typeof requestAnimationFrame !== 'function') {
    el.textContent = formatFn(ziel);
    return;
  }
  const t0 = performance.now();
  const schritt = (t) => {
    const p = Math.min(1, (t - t0) / dauer);
    const e = 1 - Math.pow(1 - p, 3); // easeOutCubic
    el.textContent = formatFn(p < 1 ? Math.round(start + (ziel - start) * e) : ziel);
    if (p < 1 && el.dataset.cent === String(ziel)) requestAnimationFrame(schritt);
  };
  requestAnimationFrame(schritt);
}

function haken() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('bw-haken');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M3 8.5 6.5 12 13 4.5');
  svg.append(p);
  return svg;
}

// Kurze Bestätigung „Gespeichert“ mit Haken in el zeigen, nach dauer ms wieder leeren.
// el sollte role="status" haben, damit Screenreader es ansagen.
export function bestaetige(el, text = 'Gespeichert', { dauer = 2400 } = {}) {
  if (!el) return;
  clearTimeout(el._bwTimer);
  const span = document.createElement('span');
  span.className = 'bw-bestaetigung bestaetigt';
  const t = document.createElement('span');
  t.textContent = text;
  span.append(haken(), t);
  el.replaceChildren(span);
  if (dauer > 0) el._bwTimer = setTimeout(() => el.replaceChildren(), dauer);
}

// Ladeplatzhalter mit n Zeilen in el setzen. Wird durch den echten Inhalt ersetzt.
export function skelett(el, zeilen = 3) {
  if (!el) return;
  const box = document.createElement('div');
  box.className = 'skelett';
  box.setAttribute('aria-hidden', 'true');
  const breiten = ['90%', '70%', '80%', '55%', '75%'];
  for (let i = 0; i < zeilen; i++) {
    const z = document.createElement('div');
    z.className = 'skelett-zeile';
    z.style.setProperty('--b', breiten[i % breiten.length]);
    box.append(z);
  }
  el.setAttribute('aria-busy', 'true');
  el.replaceChildren(box);
}

export function skelettFertig(el) {
  if (el) el.removeAttribute('aria-busy');
}
