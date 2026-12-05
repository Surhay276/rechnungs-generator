// Gemeinsame Bausteine für konto/angebote.html und konto/serien.html: DOM-Helfer, „i“-Sprechblase
// (gleiches Symbol und Verhalten wie in der App), kleines Menü, Rückfrage-Dialog, kurze Meldung.
// Ausgabe ins DOM nur über textContent (strenge CSP).
import { ApiFehler } from './api.js';
import { planHinweis, fehlerText } from './angebote-felder.js';
import { ikon } from './ikonen.js';

export const $ = (id) => document.getElementById(id);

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

// Symbole: ein Satz für alle Konto-Seiten (Lucide über ikonen.js). IKON übersetzt die Namen dieser Seiten.
export { ikon };
export const IKON = Object.freeze({
  info: 'info',
  mehr: 'ellipsis',
  editor: 'pencil',
  pdf: 'download',
  senden: 'send',
  haken: 'check',
  x: 'x',
  abgelehnt: 'circle-x',
  muell: 'trash-2',
  rechnung: 'file-text',
  pfeil: 'arrow-right',
  pause: 'pause',
  weiter: 'play',
  wiederholen: 'repeat',
  jetzt: 'file-plus',
  hinweis: 'triangle-alert', // Warnung (ruhig, gelb)
  fehler: 'circle-alert',
  serie: 'repeat',
});

/** Unterzeile aus Teilen; der Punkt bleibt am vorderen Teil, damit er nie allein in einer Zeile steht. */
export function metaTeile(teile) {
  const t = teile.filter(Boolean);
  return t.flatMap((x, i) => [el('span', { klasse: 'an-meta-teil', text: i < t.length - 1 ? `${x} ·` : x }), i < t.length - 1 ? ' ' : null]).filter(Boolean);
}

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
    const nein = el('button', { type: 'button', klasse: 'k-knopf k-knopf--zweit', text: 'Abbrechen' });
    const okKnopf = el('button', { type: 'button', klasse: `k-knopf${gefahr ? ' k-knopf--gefahr' : ''}`, text: ja });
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
  // Ohne Link nur der Text: replaceChildren(…, null) hängt sonst den Text „null“ an
  const teile = [el('span', { text })];
  if (link) teile.push(el('a', { href: link.href, target: link.neu ? '_blank' : null, rel: link.neu ? 'noopener' : null, text: link.text }));
  m.replaceChildren(...teile);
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
