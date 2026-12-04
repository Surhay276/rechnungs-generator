// Gemeinsame Bausteine für konto/angebote.html und konto/serien.html: DOM-Helfer, „i“-Sprechblase
// (gleiches Symbol und Verhalten wie in der App), kleines Menü, Rückfrage-Dialog, kurze Meldung.
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { ApiFehler } from './api.js';
import { planHinweis, fehlerText } from './angebote-felder.js';

export const $ = (id) => document.getElementById(id);
const SVG_NS = 'http://www.w3.org/2000/svg';

export function el(tag, eigenschaften = {}, kinder = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(eigenschaften)) {
    if (v == null || v === false) continue;
    if (k === 'text') e.textContent = v;
    else if (k === 'klasse') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kind of kinder) if (kind != null && kind !== false) e.append(kind);
  return e;
}

/** Kleines Symbol aus Pfaden (Kreise als 'c:cx,cy,r'). */
export function ikon(pfade, klasse = 'k-ikon') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', klasse);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of pfade) {
    if (d.startsWith('c:')) {
      const [cx, cy, r] = d.slice(2).split(',');
      const c = document.createElementNS(SVG_NS, 'circle');
      c.setAttribute('cx', cx); c.setAttribute('cy', cy); c.setAttribute('r', r);
      svg.append(c);
    } else {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      svg.append(p);
    }
  }
  return svg;
}
export const IKON = Object.freeze({
  info: ['c:12,12,10', 'M12 16v-4M12 8h.01'], // wie #i-info in der App
  mehr: ['c:5,12,1', 'c:12,12,1', 'c:19,12,1'],
  editor: ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z'],
  pdf: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5', 'M12 15V3'],
  senden: ['M22 2 11 13', 'M22 2 15 22l-4-9-9-4Z'],
  haken: ['m5 12 5 5 9-10'],
  x: ['M18 6 6 18', 'M6 6l12 12'],
  muell: ['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6'],
  rechnung: ['M4 2v20l3-2 3 2 2-2 2 2 3-2 3 2V2l-3 2-3-2-2 2-2-2-3 2Z', 'M8 8h8M8 12h8M8 16h5'],
  pfeil: ['M5 12h14', 'm12 5 7 7-7 7'],
  pause: ['M8 5v14', 'M16 5v14'],
  weiter: ['m7 4 13 8-13 8Z'],
  wiederholen: ['M21 12a9 9 0 1 1-3-6.7L21 8', 'M21 3v5h-5'],
  jetzt: ['M13 2 4 14h7l-1 8 9-12h-7Z'],
  hinweis: ['c:12,12,9', 'M12 8v4.5M12 16h.01'],
});

// ---------- Datum und Geld ----------
const datumFormat = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const zeitFormat = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
/** 'YYYY-MM-DD' als TT.MM.JJJJ (ohne Zeitzonen-Verschiebung). */
export function datum(t) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(t ?? ''));
  return m ? datumFormat.format(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : '';
}
export function zeit(w) {
  const d = new Date(String(w ?? ''));
  return Number.isNaN(d.getTime()) ? '' : zeitFormat.format(d);
}

// ---------- Anmeldung ----------
export function zurAnmeldung(seite) {
  location.replace(`/konto/anmelden.html?weiter=${encodeURIComponent(seite)}`);
}
export const istAbgemeldet = (err, seite) => {
  if (err instanceof ApiFehler && err.status === 401) { zurAnmeldung(seite); return true; }
  return false;
};

// ---------- „i“-Sprechblase ----------
// Maus: beim Überfahren. Touch: Antippen öffnet und schließt (8 s). Tastatur: beim Fokussieren, Esc schließt.
let blase = null;
let besitzer = null;
let blaseTimer;
function blasenElement() {
  if (!blase) {
    blase = el('div', { klasse: 'an-tipp', id: 'an-tipp', role: 'tooltip', hidden: true });
    document.body.append(blase);
  }
  return blase;
}
function zeigeTipp(knopf, autoAus = false) {
  const b = blasenElement();
  b.textContent = knopf.dataset.tip;
  const host = knopf.closest('dialog[open]') ?? document.body;
  if (b.parentElement !== host) host.append(b);
  b.hidden = false;
  besitzer?.removeAttribute('aria-describedby');
  besitzer = knopf;
  knopf.setAttribute('aria-describedby', 'an-tipp');
  const r = knopf.getBoundingClientRect();
  const w = b.offsetWidth;
  const h = b.offsetHeight;
  const oben = r.top - h - 10 >= 8;
  const links = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
  b.style.left = `${links}px`;
  b.style.top = `${oben ? r.top - h - 10 : r.bottom + 10}px`;
  b.style.setProperty('--pfeil-x', `${r.left + r.width / 2 - links}px`);
  b.dataset.seite = oben ? 'oben' : 'unten';
  clearTimeout(blaseTimer);
  if (autoAus) blaseTimer = setTimeout(versteckeTipp, 8000);
}
function versteckeTipp() {
  clearTimeout(blaseTimer);
  if (!blase || !besitzer) return;
  besitzer.removeAttribute('aria-describedby');
  besitzer = null;
  blase.hidden = true;
}
const infoKnopfVon = (z) => z?.closest?.('.an-info[data-tip]');
document.addEventListener('pointerover', (e) => { const k = infoKnopfVon(e.target); if (k && e.pointerType === 'mouse') zeigeTipp(k); });
document.addEventListener('pointerout', (e) => {
  const k = infoKnopfVon(e.target);
  if (k && e.pointerType === 'mouse' && !k.contains(e.relatedTarget) && !k.matches(':focus-visible')) versteckeTipp();
});
document.addEventListener('click', (e) => {
  const k = infoKnopfVon(e.target);
  if (!k) { if (besitzer) versteckeTipp(); return; }
  e.preventDefault();
  if (e.pointerType === 'mouse') { zeigeTipp(k); return; }
  if (besitzer === k) versteckeTipp(); else zeigeTipp(k, true);
});
document.addEventListener('focusin', (e) => { const k = infoKnopfVon(e.target); if (k && k.matches(':focus-visible')) zeigeTipp(k); });
document.addEventListener('focusout', (e) => { if (infoKnopfVon(e.target) === besitzer) versteckeTipp(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && besitzer) versteckeTipp(); });
addEventListener('scroll', () => { if (besitzer) versteckeTipp(); }, { capture: true, passive: true });
addEventListener('resize', () => { if (besitzer) versteckeTipp(); });

/** Kleiner „i“-Knopf mit Erklärung (Text im data-tip). */
export function infoKnopf(thema, tipp) {
  return el('button', { type: 'button', klasse: 'an-info', 'aria-label': `Info: ${thema}`, 'data-tip': tipp }, [ikon(IKON.info)]);
}

// ---------- Menü (Knopf mit Liste, Tastatur: Pfeile, Esc) ----------
let offenesMenue = null;
function schliesseMenue(fokusZurueck = false) {
  if (!offenesMenue) return;
  const { knopf, liste } = offenesMenue;
  liste.hidden = true;
  knopf.setAttribute('aria-expanded', 'false');
  offenesMenue = null;
  if (fokusZurueck) knopf.focus();
}
document.addEventListener('click', (e) => {
  if (offenesMenue && !offenesMenue.huelle.contains(e.target)) schliesseMenue();
});

/**
 * eintraege: [{ text, ikon?, aktion?() | href?, download?, gefahr?, schreibt? }]
 * schreibt: Eintrag ändert etwas (für Steuerberater per data-schreibt ausgeblendet).
 */
export function menue(beschriftung, eintraege) {
  const id = `menue-${Math.random().toString(36).slice(2, 9)}`;
  const knopf = el('button', {
    type: 'button', klasse: 'an-menue-knopf', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': id,
    'aria-label': beschriftung, title: beschriftung,
  }, [ikon(IKON.mehr)]);
  const punkte = eintraege.filter(Boolean).map((p) => {
    const kinder = [p.ikon ? ikon(p.ikon) : null, el('span', { text: p.text })];
    const k = p.href
      ? el('a', { klasse: `an-menue-punkt${p.gefahr ? ' ist-gefahr' : ''}`, role: 'menuitem', href: p.href, download: p.download ? '' : null, tabindex: '-1', 'data-schreibt': p.schreibt || null }, kinder)
      : el('button', { type: 'button', klasse: `an-menue-punkt${p.gefahr ? ' ist-gefahr' : ''}`, role: 'menuitem', tabindex: '-1', 'data-schreibt': p.schreibt || null }, kinder);
    k.addEventListener('click', () => { schliesseMenue(!p.href); if (p.aktion) p.aktion(); });
    return k;
  });
  const liste = el('div', { klasse: 'an-menue-liste', role: 'menu', id, 'aria-label': beschriftung, hidden: true }, punkte);
  const huelle = el('div', { klasse: 'an-menue' }, [knopf, liste]);
  // Nur sichtbare Einträge anspringen (für Steuerberater sind schreibende ausgeblendet)
  const sichtbar = () => punkte.filter((p) => p.getClientRects().length > 0);
  const fokus = (i) => { const s = sichtbar(); s[(i + s.length) % s.length]?.focus(); };
  knopf.addEventListener('click', () => {
    if (offenesMenue?.liste === liste) { schliesseMenue(); return; }
    schliesseMenue();
    liste.hidden = false;
    knopf.setAttribute('aria-expanded', 'true');
    offenesMenue = { knopf, liste, huelle };
    fokus(0);
  });
  knopf.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && liste.hidden) { e.preventDefault(); knopf.click(); }
  });
  liste.addEventListener('keydown', (e) => {
    const i = sichtbar().indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); fokus(i + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); fokus(i - 1); }
    else if (e.key === 'Home') { e.preventDefault(); fokus(0); }
    else if (e.key === 'End') { e.preventDefault(); fokus(-1); }
    else if (e.key === 'Escape') { e.preventDefault(); schliesseMenue(true); }
    else if (e.key === 'Tab') schliesseMenue();
  });
  return huelle;
}

// ---------- Dialoge ----------
/** Öffnet einen <dialog> modal; Schließen per Esc oder Klick auf den Hintergrund. */
export function oeffneDialog(dialog) {
  if (!dialog.dataset.bereit) {
    dialog.dataset.bereit = '1';
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close('abbrechen'); });
  }
  if (!dialog.open) {
    try { dialog.showModal(); } catch { dialog.setAttribute('open', ''); }
  }
}

/** Kurze Rückfrage. Liefert true bei Bestätigung. */
export function frage({ titel, text, ja, gefahr = false }) {
  return new Promise((fertig) => {
    let d = $('an-frage');
    if (!d) {
      d = el('dialog', { klasse: 'an-dialog an-dialog--klein', id: 'an-frage', 'aria-labelledby': 'an-frage-titel', 'aria-describedby': 'an-frage-text' });
      document.body.append(d);
    }
    const nein = el('button', { type: 'button', klasse: 'k-knopf k-knopf--zweit k-knopf--klein', text: 'Abbrechen' });
    const okKnopf = el('button', { type: 'button', klasse: `k-knopf k-knopf--klein${gefahr ? ' k-knopf--gefahr' : ''}`, text: ja });
    d.replaceChildren(
      el('h2', { klasse: 'an-dialog-titel', id: 'an-frage-titel', text: titel }),
      el('p', { klasse: 'k-text', id: 'an-frage-text', text }),
      el('div', { klasse: 'an-dialog-knoepfe' }, [nein, okKnopf]),
    );
    let ergebnis = false;
    nein.addEventListener('click', () => d.close());
    okKnopf.addEventListener('click', () => { ergebnis = true; d.close(); });
    d.addEventListener('close', () => fertig(ergebnis), { once: true });
    oeffneDialog(d);
    nein.focus();
  });
}

// ---------- Kurze Meldung unten ----------
let meldungTimer;
/** Kurze Meldung (role=status) mit optionalem Link. */
export function meldung(text, link = null, dauer = 5000) {
  let m = $('an-meldung');
  if (!m) {
    m = el('div', { klasse: 'an-meldung', id: 'an-meldung', role: 'status', 'aria-live': 'polite' });
    document.body.append(m);
  }
  m.replaceChildren(el('span', { text }), link ? el('a', { href: link.href, target: link.neu ? '_blank' : null, rel: link.neu ? 'noopener' : null, text: link.text }) : null);
  m.classList.remove('ist-sichtbar');
  void m.offsetWidth; // Animation neu starten
  m.classList.add('ist-sichtbar');
  clearTimeout(meldungTimer);
  meldungTimer = setTimeout(() => m.classList.remove('ist-sichtbar'), dauer);
}

/** Fehler als Meldung; bei 402 ruhig mit Link auf die Preise. */
export function zeigeFehlerMeldung(err, standard) {
  const plan = planHinweis(err);
  if (plan) meldung(plan.text, { href: plan.url, text: `${plan.plan} ansehen`, neu: true }, 9000);
  else meldung(fehlerText(err, standard), null, 7000);
}

/** Ruhiger Hinweis-Block bei 402 (für leere Seiten). */
export function planBlock(err) {
  const plan = planHinweis(err);
  return el('div', { klasse: 'an-plan' }, [
    el('p', { klasse: 'k-text', text: `${plan.text} Deine Rechnungen bleiben wie gewohnt.` }),
    el('a', { klasse: 'k-knopf k-knopf--klein', href: plan.url, target: '_blank', rel: 'noopener', text: `${plan.plan} ansehen` }),
  ]);
}

/** Knopf während einer Anfrage sperren und Ladekreis zeigen. */
export async function mitLadekreis(knopf, arbeit) {
  knopf.disabled = true;
  knopf.setAttribute('aria-busy', 'true');
  try { return await arbeit(); } finally {
    knopf.disabled = false;
    knopf.removeAttribute('aria-busy');
  }
}
