// Prüfungen, die im Browser laufen (page.evaluate). Reines Browser-Skript ohne Imports:
// rundgang.mjs liest diese Datei als Text und ruft window.__pruefung(optionen) auf.
// Liefert Rohfunde { regel, prio, selektor, text, detail, rect } und Kennzahlen der Seite.
window.__pruefung = function pruefung(opt) {
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const funde = [];
  const MAX_JE_REGEL = opt.maxJeRegel ?? 25;
  const zaehler = {};
  const fund = (regel, prio, el, detail, extra = {}) => {
    zaehler[regel] = (zaehler[regel] ?? 0) + 1;
    if (zaehler[regel] > MAX_JE_REGEL) return;
    const r = el?.getBoundingClientRect?.();
    funde.push({
      regel, prio, selektor: el ? selektor(el) : null, text: el ? kurztext(el) : '', detail,
      rect: r ? { x: Math.round(r.x), y: Math.round(r.y + window.scrollY), w: Math.round(r.width), h: Math.round(r.height) } : null,
      ...extra,
    });
  };

  // ---------- Hilfen ----------
  function selektor(el) {
    if (!(el instanceof Element)) return '';
    const teile = [];
    let e = el;
    while (e && e.nodeType === 1 && teile.length < 6) {
      if (e.id && /^[A-Za-z][\w-]*$/.test(e.id)) { teile.unshift(`#${e.id}`); break; }
      let s = e.localName;
      const kl = [...e.classList].filter((c) => /^[A-Za-z][\w-]*$/.test(c)).slice(0, 2);
      if (kl.length) s += '.' + kl.join('.');
      const p = e.parentElement;
      if (p) {
        const gleiche = [...p.children].filter((c) => c.localName === e.localName);
        if (gleiche.length > 1) s += `:nth-of-type(${gleiche.indexOf(e) + 1})`;
      }
      teile.unshift(s);
      e = e.parentElement;
    }
    return teile.join(' > ');
  }
  function kurztext(el) {
    const t = (el.innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();
    const name = el.getAttribute?.('aria-label') || el.getAttribute?.('title') || el.getAttribute?.('placeholder') || '';
    return (t || name).slice(0, 80);
  }
  const sichtbar = (el) => {
    if (!el.checkVisibility || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const srOnly = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2) return true;
    const cs = getComputedStyle(el);
    return cs.clip === 'rect(0px, 0px, 0px, 0px)' || cs.clipPath === 'inset(50%)';
  };
  const css = (el, p) => getComputedStyle(el).getPropertyValue(p);
  const posFest = (el) => {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const p = getComputedStyle(e).position;
      if (p === 'fixed' || p === 'sticky') return e;
    }
    return null;
  };

  // Farben robust über ein Canvas auflösen (rgb, oklch, color-mix ...)
  const leinwand = document.createElement('canvas');
  leinwand.width = leinwand.height = 1;
  const ctx = leinwand.getContext('2d', { willReadFrequently: true });
  const farbCache = new Map();
  function farbe(s) {
    if (farbCache.has(s)) return farbCache.get(s);
    let f = null;
    const m = s.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
    if (m) {
      let a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      f = [+m[1], +m[2], +m[3], a];
    } else if (s === 'transparent') f = [0, 0, 0, 0];
    else {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = s;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      f = [d[0], d[1], d[2], d[3] / 255];
    }
    farbCache.set(s, f);
    return f;
  }
  const mische = (oben, unten) => {
    const a = oben[3] + unten[3] * (1 - oben[3]);
    if (a === 0) return [0, 0, 0, 0];
    return [0, 1, 2].map((i) => (oben[i] * oben[3] + unten[i] * unten[3] * (1 - oben[3])) / a).concat(a);
  };
  const lum = ([r, g, b]) => {
    const k = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * k(r) + 0.7152 * k(g) + 0.0722 * k(b);
  };
  const kontrast = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const canvasFarbe = (() => {
    const p = document.createElement('div');
    p.style.cssText = 'position:absolute;width:1px;height:1px;background:Canvas;color:CanvasText';
    document.body.appendChild(p);
    const f = farbe(getComputedStyle(p).backgroundColor);
    p.remove();
    return f;
  })();
  /** Effektiver Hintergrund: Ebenen nach oben mischen; null, wenn ein Bild/Verlauf dazwischen liegt. */
  function hintergrund(el) {
    const ebenen = [];
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return null;
      const f = farbe(cs.backgroundColor);
      if (f[3] > 0) { ebenen.push(f); if (f[3] >= 0.999) break; }
    }
    let ergebnis = [canvasFarbe[0], canvasFarbe[1], canvasFarbe[2], 1];
    for (let i = ebenen.length - 1; i >= 0; i--) ergebnis = mische(ebenen[i], ergebnis);
    return ergebnis;
  }
  const deckkraft = (el) => { let o = 1; for (let e = el; e; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity); return o; };

  const alle = [...document.body.querySelectorAll('*')].filter((e) => !['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT'].includes(e.tagName));
  const sichtbare = alle.filter(sichtbar);
  const INTERAKTIV = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=link], [role=switch], [role=checkbox]';
  // Offener modaler Dialog (showModal): alles außerhalb ist inert und wird nicht geprüft
  const modal = document.querySelector(':modal') ?? [...document.querySelectorAll('[aria-modal=true]')].find(sichtbar) ?? null;
  const imModal = (el) => !modal || modal.contains(el);
  const interaktive = [...document.querySelectorAll(INTERAKTIV)].filter((e) => sichtbar(e) && !e.closest('[inert]') && imModal(e));
  // Haupt-Scrollbereich: Dokument oder ein inneres Element (z. B. #scroller der App, Körper eines Dialogs)
  const scrollbar = (e) => { const cs = getComputedStyle(e); return /(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 20 && e.clientHeight > vh * 0.3; };
  const scroller = (() => {
    const kandidaten = [...(modal ?? document.body).querySelectorAll('*')].filter((e) => scrollbar(e) && sichtbar(e));
    if (modal && scrollbar(modal)) kandidaten.push(modal);
    const se0 = document.scrollingElement;
    if (!modal && se0.scrollHeight > se0.clientHeight + 20) return se0;
    return kandidaten.sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)[0] ?? se0;
  })();
  const imPapier = (el) => !!el.closest(opt.papierSelektor || '#preview .paper, .paper, .invoice-paper, .preview-page');

  // ---------- 1 Horizontaler Überlauf ----------
  const se = document.scrollingElement;
  const ueberlauf = se.scrollWidth - se.clientWidth;
  if (ueberlauf > 1) fund('ueberlauf-horizontal', 'P1', null, `Seite ist ${ueberlauf}px breiter als der Viewport (${se.scrollWidth} > ${se.clientWidth}), waagerechtes Scrollen möglich.`);
  if (scroller !== se && /(auto|scroll)/.test(getComputedStyle(scroller).overflowX) && scroller.scrollWidth > scroller.clientWidth + 1) {
    fund('ueberlauf-horizontal', 'P1', scroller, `Scrollbereich ist ${scroller.scrollWidth - scroller.clientWidth}px breiter als sichtbar, waagerechtes Scrollen möglich.`);
  }

  // ---------- 2 Elemente teilweise außerhalb des Viewports ----------
  const geklippt = (el) => {
    for (let e = el.parentElement; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.overflowX !== 'visible' || cs.contain.includes('paint')) {
        const r = e.getBoundingClientRect();
        if (r.left >= -1 && r.right <= vw + 1) return true;
      }
    }
    return false;
  };
  const draussen = new Set();
  for (const el of sichtbare) {
    if (imPapier(el) && !opt.papierPruefen) continue;
    if (!imModal(el)) continue;
    const r = el.getBoundingClientRect();
    const raus = r.left < -1 || r.right > vw + 1;
    if (!raus) continue;
    if (r.right <= 0 || r.left >= vw) continue; // ganz draußen: z. B. Schublade außerhalb, nicht teilweise
    if (srOnly(el) || geklippt(el)) continue;
    if (el.parentElement && draussen.has(el.parentElement)) { draussen.add(el); continue; }
    draussen.add(el);
    const fest = posFest(el);
    const wichtig = el.matches(INTERAKTIV) || !!el.innerText?.trim();
    fund('ausserhalb-viewport', fest || wichtig ? 'P1' : 'P2', el,
      `Ragt ${r.left < -1 ? `${Math.round(-r.left)}px links` : `${Math.round(r.right - vw)}px rechts`} aus dem Viewport${fest ? ' (festes Element)' : ''}.`);
  }
  // feste Elemente unten/oben abgeschnitten
  const festeElemente = sichtbare.filter((e) => { const p = getComputedStyle(e).position; return p === 'fixed' || p === 'sticky'; })
    .filter((e) => !e.parentElement?.closest('*') || !posFest(e.parentElement));
  for (const el of festeElemente) {
    if (getComputedStyle(el).position !== 'fixed') continue;
    const r = el.getBoundingClientRect();
    if ((r.bottom > vh + 1 && r.top < vh) || (r.top < -1 && r.bottom > 0)) {
      fund('ausserhalb-viewport', 'P1', el, `Festes Element ragt ${r.bottom > vh + 1 ? `${Math.round(r.bottom - vh)}px unten` : `${Math.round(-r.top)}px oben`} aus dem Viewport.`);
    }
  }

  // ---------- 3 Überlappende feste Elemente ----------
  const festRects = festeElemente.map((e) => ({ e, r: e.getBoundingClientRect() }));
  for (let i = 0; i < festRects.length; i++) {
    for (let j = i + 1; j < festRects.length; j++) {
      const a = festRects[i]; const b = festRects[j];
      if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (w > 4 && h > 4 && modal && (a.e === modal || b.e === modal || modal.contains(a.e) || modal.contains(b.e) || !imModal(a.e) || !imModal(b.e))) {
        // Bei offenem Dialog zählt nur, was sichtbar über dem Dialog liegt
        const mx = Math.max(a.r.left, b.r.left) + w / 2; const my = Math.max(a.r.top, b.r.top) + h / 2;
        const oben = document.elementFromPoint(mx, my);
        const anderes = modal.contains(a.e) || a.e === modal ? b.e : a.e;
        if (!oben || !anderes.contains(oben)) continue;
      }
      if (w > 4 && h > 4) {
        fund('feste-elemente-ueberlappen', 'P1', b.e, `Überlappt mit ${selektor(a.e)} („${kurztext(a.e).slice(0, 40)}“) auf ${Math.round(w)}x${Math.round(h)}px.`, { partner: selektor(a.e) });
      }
    }
  }

  // ---------- 4 Interaktive Elemente überdeckt (an jeder Scrollposition) ----------
  const stand = new Map(); // el → { frei, verdeckt, durch }
  const maxY = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  const positionen = [];
  for (let y = 0; y < maxY; y += 100) positionen.push(y);
  positionen.push(maxY);
  const vorher = scroller.scrollTop;
  for (const y of positionen) {
    scroller.scrollTo({ top: y, behavior: 'instant' });
    for (const el of interaktive) {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2; const cy = r.top + r.height / 2;
      if (cx < 0 || cy < 0 || cx > vw || cy > vh) continue;
      const s = stand.get(el) ?? { frei: false, verdeckt: 0, durch: null };
      const treffer = document.elementFromPoint(cx, cy);
      const ok = !treffer || treffer === el || el.contains(treffer) || treffer.contains(el)
        || (el.labels && [...el.labels].some((l) => l.contains(treffer)))
        || (treffer.closest('label') && treffer.closest('label').control === el);
      if (ok) s.frei = true;
      else { s.verdeckt++; s.durch = treffer; }
      stand.set(el, s);
    }
  }
  scroller.scrollTo({ top: vorher, behavior: 'instant' });
  for (const [el, s] of stand) {
    if (s.frei || !s.verdeckt) continue;
    const fest = posFest(s.durch);
    fund('ueberdeckt', 'P1', el, `Mittelpunkt an keiner Scrollposition klickbar, überdeckt von ${selektor(fest ?? s.durch)}${fest ? ' (fixed/sticky)' : ''}.`, { durch: selektor(fest ?? s.durch) });
  }

  // ---------- 5 Trefferflächen < 44x44 ----------
  const fliesstext = (el) => {
    if (el.localName !== 'a') return false;
    const p = el.parentElement;
    if (!p) return false;
    const disp = getComputedStyle(el).display;
    if (!disp.startsWith('inline') || disp === 'inline-flex' || disp === 'inline-block') return false;
    const eigen = (el.textContent ?? '').trim().length;
    const umgebung = (p.textContent ?? '').trim().length;
    return umgebung > eigen + 15; // Link steht in einem Satz
  };
  // Bezugsrahmen eines absolut positionierten ::before/::after: das Element selbst, wenn es positioniert ist,
  // sonst der nächste positionierte Vorfahr (z. B. Name als Knopf, dessen Fläche die ganze Listenzeile abdeckt).
  const bezugsRahmen = (el) => {
    let a = el;
    while (a && a !== document.body && getComputedStyle(a).position === 'static') a = a.parentElement;
    return (a ?? el).getBoundingClientRect();
  };
  const pseudoErweiterung = (el, r) => {
    let x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom;
    for (const ps of ['::before', '::after']) {
      const cs = getComputedStyle(el, ps);
      if (!cs || cs.content === 'none' || cs.position !== 'absolute' || cs.pointerEvents === 'none') continue;
      const t = parseFloat(cs.top); const l = parseFloat(cs.left); const rr = parseFloat(cs.right); const b = parseFloat(cs.bottom);
      if ([t, l, rr, b].some(Number.isNaN)) continue;
      const cb = bezugsRahmen(el);
      const p = { x0: cb.left + l, y0: cb.top + t, x1: cb.right - rr, y1: cb.bottom - b };
      // Nur zählen, wenn die Fläche über dem Element liegt (sonst ist es Schmuck an anderer Stelle)
      const mx = (r.left + r.right) / 2; const my = (r.top + r.bottom) / 2;
      if (p.x0 > mx || p.x1 < mx || p.y0 > my || p.y1 < my) continue;
      x0 = Math.min(x0, p.x0); y0 = Math.min(y0, p.y0); x1 = Math.max(x1, p.x1); y1 = Math.max(y1, p.y1);
    }
    return { w: x1 - x0, h: y1 - y0 };
  };
  const maus = innerWidth > 640 && matchMedia('(pointer: fine)').matches; // wie konto.css: Touch oder schmal 44 px, sonst Mausgrößen
  for (const el of interaktive) {
    if (imPapier(el) || srOnly(el)) continue; // visuell versteckte Eingaben (z. B. Datei-Upload hinter Label)
    if (el.matches('input[type=checkbox], input[type=radio]') && el.closest('label')) continue;
    if (el.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]), select, textarea')) {
      // Eingabefelder: nur auffällig flache melden
      const r = el.getBoundingClientRect();
      if (r.height < 32) fund('trefferflaeche', r.height < 24 ? 'P2' : 'P3', el, `Eingabefeld nur ${Math.round(r.height)}px hoch.`, { masse: [Math.round(r.width), Math.round(r.height)] });
      continue;
    }
    if (fliesstext(el)) continue;
    const r = el.getBoundingClientRect();
    const { w, h } = pseudoErweiterung(el, r);
    // Ziel: Touch und schmale Fenster 44 px. Ab 1024 px mit Maus sind Knöpfe absichtlich kleiner (40 px, klein 36 px),
    // Textlinks mindestens 24 px (WCAG 2.5.8); dort gilt erst darunter ein P3 und unter 24 px P2.
    const ziel = maus ? (el.matches('button, [role=button], .btn, .icon-btn, input') ? 36 : 24) : 44;
    if (w < ziel || h < ziel) {
      fund('trefferflaeche', (w < 24 || h < 24) ? 'P2' : 'P3', el, `Trefferfläche ${Math.round(w)}x${Math.round(h)}px (Ziel ${ziel}x${ziel}, WCAG 2.2 Minimum 24x24).`, { masse: [Math.round(w), Math.round(h)] });
    }
  }

  // ---------- 6 Kontrast ----------
  const textElemente = sichtbare.filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
  for (const el of textElemente) {
    if (srOnly(el)) continue;
    if (el.closest('[disabled], [aria-disabled=true]')) continue;
    const cs = getComputedStyle(el);
    const bg = hintergrund(el);
    if (!bg) continue;
    const vg = farbe(cs.color);
    const alpha = vg[3] * deckkraft(el);
    const sichtbareFarbe = mische([vg[0], vg[1], vg[2], alpha], bg);
    const k = kontrast(sichtbareFarbe, bg);
    const groesse = parseFloat(cs.fontSize);
    const fett = parseInt(cs.fontWeight, 10) >= 700;
    const gross = groesse >= 24 || (fett && groesse >= 18.66);
    const soll = gross ? 3 : 4.5;
    if (k < soll) {
      const gedimmt = deckkraft(el) < 0.99;
      const prio = gedimmt || imPapier(el) ? 'P3' : k < 2 ? 'P1' : k < 3 ? 'P2' : 'P3';
      fund('kontrast', prio, el, `Kontrast ${k.toFixed(2)}:1 (Soll ${soll}:1), Text ${cs.color} auf rgb(${bg.slice(0, 3).map(Math.round).join(', ')}), ${groesse}px${gedimmt ? ', per opacity abgedunkelt (inaktiver Bereich?)' : ''}.`, { kontrast: +k.toFixed(2) });
    }
  }

  // ---------- 7 Eingaben ohne Label ----------
  const name = (el) => {
    const ids = el.getAttribute('aria-labelledby');
    if (ids) {
      const t = ids.split(/\s+/).map((i) => document.getElementById(i)?.textContent ?? '').join(' ').trim();
      if (t) return t;
    }
    const al = el.getAttribute('aria-label');
    if (al && al.trim()) return al.trim();
    if (el.labels && el.labels.length) {
      const t = [...el.labels].map((l) => l.textContent).join(' ').trim();
      if (t) return t;
    }
    if (!el.matches('input, select, textarea')) {
      const t = (el.innerText ?? '').trim() || [...el.querySelectorAll('img[alt]')].map((i) => i.alt).join(' ').trim()
        || [...el.querySelectorAll('svg title')].map((i) => i.textContent).join(' ').trim();
      if (t) return t;
    }
    const ti = el.getAttribute('title');
    return ti && ti.trim() ? ti.trim() : '';
  };
  for (const el of document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]), select, textarea')) {
    if (!sichtbar(el) && !(el.matches('input[type=checkbox], input[type=radio]') && el.closest('label') && sichtbar(el.closest('label')))) continue;
    const n = name(el);
    if (!n) {
      const ph = el.getAttribute('placeholder');
      fund('eingabe-ohne-label', 'P2', el, ph ? `Nur Platzhalter „${ph}“ als Name, kein Label.` : 'Kein Label, kein aria-label, kein title.');
    }
  }

  // ---------- 8 Icon-Knöpfe ohne Namen ----------
  for (const el of interaktive) {
    if (!el.matches('a[href], button, [role=button], [role=tab], [role=link]')) continue;
    if (!name(el)) fund('knopf-ohne-name', 'P2', el, 'Knopf oder Link ohne zugänglichen Namen (kein Text, kein aria-label).');
  }

  // ---------- 8b Sichtbarer Text im Namen (WCAG 2.5.3 Label in Name) ----------
  // aria-label ersetzt den sichtbaren Text: jede sichtbare Zeile muss im Namen vorkommen (Sprachsteuerung).
  const norm = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  for (const el of interaktive) {
    if (!el.matches('a[href], button, [role=button], [role=tab], [role=link]')) continue;
    const al = el.getAttribute('aria-label');
    if (!al || !al.trim()) continue;
    // jede sichtbare Zeile (z. B. Kunde, Nummer, Betrag in einer Listenzeile) muss im Namen stehen
    const zeile = (el.innerText ?? '').split('\n').map((z) => z.trim()).filter(Boolean).slice(0, 5).find((z) => !norm(al).includes(norm(z).slice(0, 40)));
    if (zeile) fund('name-ohne-text', 'P2', el, `aria-label „${al.trim().slice(0, 60)}“ enthält den sichtbaren Text „${zeile.slice(0, 40)}“ nicht (WCAG 2.5.3).`);
  }

  // ---------- 9 Abgeschnittener Text ----------
  for (const el of textElemente) {
    if (srOnly(el) || el.matches('input, textarea, select')) continue;
    const cs = getComputedStyle(el);
    const clampt = cs.webkitLineClamp && cs.webkitLineClamp !== 'none';
    const versteckt = ['hidden', 'clip'].includes(cs.overflowX) || ['hidden', 'clip'].includes(cs.overflowY);
    if (cs.textOverflow === 'ellipsis' || versteckt || clampt) {
      const breit = el.scrollWidth > el.clientWidth + 1;
      const hoch = el.scrollHeight > el.clientHeight + 2 && (clampt || cs.overflowY !== 'visible');
      if (breit || hoch) {
        // Bewusst gekürzt, voller Text als title am Element oder Vorfahren (Maus-Tooltip): nur Feinschliff
        const titel = el.closest('[title]')?.getAttribute('title') ?? '';
        const mitTitel = !!titel && norm(titel).includes(norm(el.textContent ?? '').slice(0, 40));
        fund('text-abgeschnitten', imPapier(el) || mitTitel ? 'P3' : 'P2', el, `Text abgeschnitten (${cs.textOverflow === 'ellipsis' ? 'Ellipse' : clampt ? 'line-clamp' : 'overflow hidden'}), sichtbar ${el.clientWidth}x${el.clientHeight} von ${el.scrollWidth}x${el.scrollHeight}px${mitTitel ? ', voller Text im title' : ''}.`);
      }
    }
  }
  // Text eines Kindes durch Vorfahren mit overflow:hidden gekappt
  for (const el of interaktive) {
    const r = el.getBoundingClientRect();
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      if (['auto', 'scroll'].includes(cs.overflowX) || ['auto', 'scroll'].includes(cs.overflowY)) break;
      const p = e.getBoundingClientRect();
      if (r.left < p.left - 1 || r.right > p.right + 1 || r.top < p.top - 1 || r.bottom > p.bottom + 1) {
        if (r.right > p.left && r.left < p.right && r.bottom > p.top && r.top < p.bottom) {
          fund('text-abgeschnitten', 'P1', el, `Bedienelement von ${selektor(e)} (overflow hidden) teilweise abgeschnitten.`);
        }
      }
      break;
    }
  }

  /** Liegt der Punkt innerhalb aller kappenden Vorfahren (overflow ≠ visible, clip, clip-path)? */
  function sichtbarerPunkt(el, px, py) {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      const kappt = cs.overflowX !== 'visible' || cs.overflowY !== 'visible' || (cs.clip && cs.clip !== 'auto') || (cs.clipPath && cs.clipPath !== 'none');
      if (!kappt) continue;
      const r = e.getBoundingClientRect();
      if (r.width <= 2 || r.height <= 2) return false;
      if (px < r.left || px > r.right || py < r.top || py > r.bottom) return false;
    }
    return true;
  }

  // ---------- 9b Text von einem anderen Element derselben Ebene überdeckt (z. B. Markenname unter Firmenwahl) ----------
  for (const el of textElemente) {
    if (imPapier(el) || srOnly(el) || !imModal(el)) continue;
    const ebene = posFest(el);
    const rects = [];
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      rects.push(...[...rg.getClientRects()].filter((x) => x.width > 4));
    }
    let gemeldet = false;
    for (const x of rects) {
      if (gemeldet) break;
      if (x.top < 0 || x.bottom > vh || x.left < 0 || x.right > vw) continue;
      for (const px of [x.left + 2, x.left + x.width / 2, x.right - 2]) {
        const py = x.top + x.height / 2;
        if (!sichtbarerPunkt(el, px, py)) continue; // vom Vorfahren gekappt (Scroller, visuell versteckt), nicht überdeckt
        const hit = document.elementFromPoint(px, py);
        if (!hit || hit === el || el.contains(hit) || hit.contains(el)) continue;
        if (posFest(hit) !== ebene) continue; // andere feste Ebene: Thema der Scroll-Prüfung
        // Vergrößerte Trefferfläche (::after mit negativem Inset) über Nachbartext ist gewollt und unsichtbar
        const box = (hit.closest(INTERAKTIV) ?? hit).getBoundingClientRect();
        if (px < box.left || px > box.right || py < box.top || py > box.bottom) continue;
        const hs = getComputedStyle(hit);
        if (hs.opacity === '0' || hs.visibility === 'hidden') continue;
        fund('text-ueberdeckt', 'P1', el, `Text „${(el.innerText || '').trim().slice(0, 30)}“ wird von ${selektor(hit)} („${kurztext(hit).slice(0, 30)}“) überdeckt.`, { durch: selektor(hit) });
        gemeldet = true;
        break;
      }
    }
  }

  // ---------- 10 Modus (hell/dunkel) ----------
  const seitenGrund = (() => {
    const b = farbe(getComputedStyle(document.body).backgroundColor);
    const h = farbe(getComputedStyle(document.documentElement).backgroundColor);
    let g = [canvasFarbe[0], canvasFarbe[1], canvasFarbe[2], 1];
    if (h[3] > 0) g = mische(h, g);
    if (b[3] > 0) g = mische(b, g);
    return g;
  })();
  const grundLum = lum(seitenGrund);
  const istDunkel = grundLum < 0.2;
  if (opt.modus === 'dunkel' && !istDunkel) fund('modus-bruch', 'P1', null, `Dunkelmodus angefordert, Seite bleibt hell (Hintergrund rgb(${seitenGrund.slice(0, 3).map(Math.round).join(', ')})).`);
  if (opt.modus === 'hell' && istDunkel) fund('modus-bruch', 'P1', null, `Hellmodus angefordert, Seite ist dunkel (Hintergrund rgb(${seitenGrund.slice(0, 3).map(Math.round).join(', ')})).`);

  // ---------- 11 Versatz: Text und Link in einer Zeile nicht auf einer Grundlinie ----------
  const textRect = (el) => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent.trim() ? 1 : 2) });
    const n = w.nextNode();
    if (!n) return null;
    const rg = document.createRange();
    rg.selectNodeContents(n);
    const rs = rg.getClientRects();
    return rs.length ? rs[0] : null;
  };
  for (const el of interaktive) {
    if (!el.matches('a, button')) continue;
    const vor = el.previousElementSibling ?? null;
    let vorText = null;
    let knoten = el.previousSibling;
    while (knoten && knoten.nodeType === 3 && !knoten.textContent.trim()) knoten = knoten.previousSibling;
    if (knoten && knoten.nodeType === 3) { const rg = document.createRange(); rg.selectNodeContents(knoten); vorText = rg.getClientRects()[0] ?? null; }
    else if (vor && knoten === vor) {
      const d = getComputedStyle(vor).display;
      const pcs = getComputedStyle(el.parentElement);
      const zeile = d.startsWith('inline') || (pcs.display.includes('flex') && pcs.flexDirection.startsWith('row'));
      const rg = document.createRange(); rg.selectNodeContents(vor);
      const zeilen = new Set([...rg.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size;
      if (sichtbar(vor) && !vor.matches(INTERAKTIV) && zeile && zeilen === 1) vorText = textRect(vor);
    }
    const eigen = textRect(el);
    if (!vorText || !eigen) continue;
    const ueberlappt = Math.min(vorText.bottom, eigen.bottom) - Math.max(vorText.top, eigen.top) > -4;
    const nebeneinander = eigen.left >= vorText.right - 2;
    if (!ueberlappt || !nebeneinander) continue;
    const d = Math.abs(eigen.bottom - vorText.bottom);
    if (d > 2) fund('versatz', 'P2', el, `Steht ${Math.round(d)}px versetzt zum Text davor („${(knoten?.textContent ?? vor?.innerText ?? '').trim().slice(0, 30)}“).`);
  }

  // ---------- 12 Uneinheitliche Beschriftung in Knopfgruppen (z. B. Stepper) ----------
  const gruppen = new Map();
  for (const el of interaktive) {
    if (!el.matches('button, [role=tab], a')) continue;
    const basisKlassen = [...el.classList].filter((c) => !/^(is-|has-)|active|aktiv|current|selected/i.test(c)).sort().join('.');
    const key = `${selektor(el.parentElement)}|${el.localName}.${basisKlassen}`;
    if (!gruppen.has(key)) gruppen.set(key, []);
    gruppen.get(key).push(el);
  }
  for (const [, els] of gruppen) {
    if (els.length < 2) continue;
    const mitWort = els.filter((e) => /\p{L}{2,}/u.test(e.innerText ?? ''));
    const ohne = els.filter((e) => !/\p{L}{2,}/u.test(e.innerText ?? ''));
    if (mitWort.length && ohne.length) {
      fund('beschriftung-uneinheitlich', 'P2', ohne[0].parentElement,
        `${ohne.length} von ${els.length} gleichartigen Knöpfen ohne sichtbare Beschriftung (${ohne.map((e) => `„${(e.innerText || '').trim() || '∅'}“`).join(', ')}), andere mit (${mitWort.map((e) => `„${e.innerText.trim().slice(0, 20)}“`).join(', ')}).`);
    }
  }

  // ---------- 13 Texte: Gedankenstriche und Sie-Form (Regel aus CLAUDE.md) ----------
  for (const el of textElemente) {
    if (imPapier(el) || srOnly(el)) continue;
    const t = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ');
    if (/\s[–—]\s|—/.test(t)) fund('text-gedankenstrich', 'P3', el, `Gedankenstrich im Text: „${t.trim().slice(0, 60)}“.`);
    if (/(^|[\s(])(Sie|Ihre?[mnrs]?|Ihnen)\s/.test(t) && !/\bSie-Ton\b/.test(t)) fund('text-sie-form', 'P3', el, `Sie-Form statt Du-Form: „${t.trim().slice(0, 60)}“.`);
  }

  // ---------- Kennzahlen für den Konsistenz-Vergleich ----------
  const marke = document.querySelector('header [class*=marke], header [class*=brand], header [class*=logo], [class*=brand-mark], .k-marke');
  let markeSig = null;
  if (marke) {
    const img = marke.querySelector('img');
    const use = marke.querySelector('use');
    const pfad = marke.querySelector('path');
    const d = pfad?.getAttribute('d') ?? '';
    const beleg = (use && /receipt|beleg/i.test(use.getAttribute('href') ?? '')) || d.startsWith('M4 2v20');
    markeSig = {
      selektor: selektor(marke),
      art: img ? `img:${img.getAttribute('src')}` : use ? `use:${use.getAttribute('href')}` : pfad ? `path:${d.slice(0, 24)}` : 'text',
      belegIcon: !!beleg,
      text: (marke.innerText ?? '').trim().slice(0, 40),
      farbe: getComputedStyle(marke.querySelector('svg, img') ?? marke).color,
      hintergrund: getComputedStyle(marke.querySelector('[class*=zeichen], [class*=mark]') ?? marke).backgroundColor,
    };
  }
  const favicon = document.querySelector('link[rel~=icon]')?.getAttribute('href') ?? null;
  const primaer = [...document.querySelectorAll('.btn-primary, .k-knopf:not(.k-knopf--geist):not(.k-knopf--zweit):not(.k-knopf--klein), button[type=submit]')].find(sichtbar);
  const stil = (el) => {
    if (!el) return null;
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    return {
      selektor: selektor(el), text: kurztext(el), bg: cs.backgroundColor, farbe: cs.color, radius: cs.borderRadius,
      hoehe: Math.round(r.height), schrift: cs.fontSize, gewicht: cs.fontWeight, padding: cs.padding, rahmen: cs.border,
    };
  };
  const link = [...document.querySelectorAll('main a[href], .k-link')].find((a) => sichtbar(a) && !a.className.includes('knopf') && !a.className.includes('btn'));
  const h1 = [...document.querySelectorAll('h1')].find(sichtbar);
  const knopfTexte = [...new Set(interaktive.filter((e) => e.matches('a, button, [role=button], [role=tab]')).map((e) => name(e)).filter(Boolean).map((t) => t.replace(/\s+/g, ' ').slice(0, 50)))];
  // Knopfstile: alle sichtbaren Knöpfe nach Aussehen gruppieren (Hintergrund, Rahmen, Radius, Höhe, Schrift)
  const knopfStile = {};
  for (const el of interaktive) {
    if (!el.matches('button, .btn, [class*=knopf], [role=button]') || el.closest('.paper')) continue;
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    if (cs.backgroundColor === 'rgba(0, 0, 0, 0)' && cs.borderStyle === 'none') continue; // reine Textknöpfe/Icons
    const sig = `bg ${cs.backgroundColor} · Rahmen ${cs.borderTopWidth} ${cs.borderTopColor} · Radius ${cs.borderRadius} · ${Math.round(r.height)}px hoch · ${cs.fontSize}/${cs.fontWeight}`;
    knopfStile[sig] = (knopfStile[sig] ?? 0) + 1;
  }
  const kennzahlen = {
    knopfStile,
    lang: document.documentElement.lang,
    titel: document.title,
    theme: document.documentElement.dataset.theme ?? null,
    seitenGrund: `rgb(${seitenGrund.slice(0, 3).map(Math.round).join(', ')})`,
    istDunkel,
    marke: markeSig,
    favicon: favicon ? favicon.slice(0, 120) : null,
    primaerKnopf: stil(primaer),
    link: link ? { farbe: getComputedStyle(link).color, unterstrichen: getComputedStyle(link).textDecorationLine } : null,
    schrift: getComputedStyle(document.body).fontFamily.split(',')[0].trim(),
    grundgroesse: getComputedStyle(document.body).fontSize,
    h1: h1 ? { text: h1.innerText.trim().slice(0, 60), groesse: getComputedStyle(h1).fontSize, gewicht: getComputedStyle(h1).fontWeight } : null,
    knopfTexte,
    anzahlInteraktiv: interaktive.length,
    hoehe: se.scrollHeight,
  };
  return { funde, zaehler, kennzahlen };
};
