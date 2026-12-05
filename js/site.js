// Saldwell Website: Umschalter, Menü, Header-Linie, Preise, Einblenden beim Scrollen.
const root = document.documentElement;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Design hell/dunkel
const themeBtn = document.querySelector('[data-theme-toggle]');
const isDark = () => root.getAttribute('data-theme') === 'dark';
// Beschriftung nach Seitensprache, gleicher Wortlaut wie im HTML: [hell einschalten, dunkel einschalten]
const themeLabels = {
  de: ['Helles Design einschalten', 'Dunkles Design einschalten'],
  en: ['Switch to light mode', 'Switch to dark mode'],
  tr: ['Açık temayı açın', 'Koyu temayı açın'],
}[(root.lang || 'de').slice(0, 2)] || ['Helles Design einschalten', 'Dunkles Design einschalten'];
const syncThemeLabel = () => themeBtn?.setAttribute('aria-label', themeLabels[isDark() ? 0 : 1]);
syncThemeLabel();
themeBtn?.addEventListener('click', () => {
  if (isDark()) root.removeAttribute('data-theme'); else root.setAttribute('data-theme', 'dark');
  // Auch für die App unter /app/ (gleiche Domain): sie startet dann im selben Design
  try { var t = isDark() ? 'dark' : 'light'; localStorage.setItem('saldwell-theme', t); localStorage.setItem('rechnungen:theme', t); } catch (e) { /* egal */ }
  syncThemeLabel();
});

// Mobiles Menü: Fokus ins Menü beim Öffnen, Klick daneben schließt, Escape gibt den Fokus an den Knopf zurück
const menuBtn = document.querySelector('[data-menu-toggle]');
const nav = document.querySelector('[data-nav]');
const menuLabels = {
  de: ['Menü öffnen', 'Menü schließen'],
  en: ['Open menu', 'Close menu'],
  tr: ['Menüyü açın', 'Menüyü kapatın'],
}[(root.lang || 'de').slice(0, 2)] || ['Menü öffnen', 'Menü schließen'];
const menuOpen = () => !!nav?.classList.contains('open');
const setMenu = (open) => {
  nav?.classList.toggle('open', open);
  menuBtn?.setAttribute('aria-expanded', String(open));
  menuBtn?.setAttribute('aria-label', menuLabels[open ? 1 : 0]);
};
menuBtn?.addEventListener('click', () => {
  const open = !menuOpen();
  setMenu(open);
  // Das Menü steht im DOM vor dem Knopf, daher den Fokus auf den ersten Link setzen
  if (open) requestAnimationFrame(() => nav?.querySelector('a')?.focus());
});
nav?.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !menuOpen()) return;
  setMenu(false);
  menuBtn?.focus();
});
document.addEventListener('click', (e) => {
  if (menuOpen() && !nav.contains(e.target) && !menuBtn?.contains(e.target)) setMenu(false);
});
// Verlässt der Fokus Menü und Knopf (z. B. per Tab), schließt das Menü
const onMenuFocusOut = (e) => {
  if (!menuOpen()) return;
  const next = e.relatedTarget;
  // Ohne neues Ziel (Klick ins Leere, Fenster verlassen) entscheidet der Klick-Handler
  if (!next || nav.contains(next) || menuBtn?.contains(next)) return;
  setMenu(false);
};
nav?.addEventListener('focusout', onMenuFocusOut);
menuBtn?.addEventListener('focusout', onMenuFocusOut);
// Tab vom letzten Menülink zurück zum Knopf, Shift+Tab vom ersten Link ebenfalls
nav?.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || !menuOpen() || !menuBtn || menuBtn.offsetParent === null) return;
  const links = nav.querySelectorAll('a');
  const first = links[0];
  const last = links[links.length - 1];
  if ((!e.shiftKey && document.activeElement === last) || (e.shiftKey && document.activeElement === first)) {
    e.preventDefault();
    menuBtn.focus();
  }
});

// Linie unter dem Header beim Scrollen
const header = document.querySelector('[data-header]');
const onScroll = () => header?.classList.toggle('scrolled', window.scrollY > 8);
onScroll();
window.addEventListener('scroll', onScroll, { passive: true });

// Preise monatlich / jährlich
const billingBtns = document.querySelectorAll('[data-billing]');
billingBtns.forEach((btn) => btn.addEventListener('click', () => {
  const mode = btn.dataset.billing;
  if (btn.getAttribute('aria-pressed') === 'true') return;
  billingBtns.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
  document.querySelectorAll('[data-monthly][data-yearly]').forEach((el) => {
    if (reduceMotion) { el.textContent = el.dataset[mode]; return; }
    el.classList.add('swap');
    setTimeout(() => { el.textContent = el.dataset[mode]; el.classList.remove('swap'); }, 180);
  });
}));

// Gesamtbetrag in der Hero-Rechnung zählt hoch
const total = document.querySelector('[data-count]');
if (total && !reduceMotion) {
  const target = Number(total.dataset.count);
  const fmt = (v) => v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  total.textContent = fmt(0);
  setTimeout(() => {
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / 650);
      total.textContent = fmt(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, 1080);
}

// Einblenden beim Scrollen, Häkchen nacheinander setzen
const checklist = document.querySelector('[data-checklist]');
const tickAll = () => checklist?.querySelectorAll('li').forEach((li, i) => setTimeout(() => li.classList.add('done'), reduceMotion ? 0 : 160 * i));
const targets = document.querySelectorAll('.reveal, [data-ruler]');
const show = (el) => {
  if (el.classList.contains('in')) return;
  el.classList.add('in');
  if (checklist && el.contains(checklist)) tickAll();
};
if ('IntersectionObserver' in window && !reduceMotion) {
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      show(entry.target);
      io.unobserve(entry.target);
    });
  }, { threshold: 0, rootMargin: '0px 0px -6% 0px' });
  targets.forEach((el) => io.observe(el));
  // Sicherheitsnetz: alles, was schon über dem unteren Rand liegt (auch beim schnellen Springen), sichtbar machen
  let ticking = false;
  const sweep = () => {
    ticking = false;
    const limit = window.innerHeight;
    targets.forEach((el) => { if (el.getBoundingClientRect().top < limit) show(el); });
  };
  window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(sweep); } }, { passive: true });
  window.addEventListener('load', sweep);
} else {
  targets.forEach(show);
  tickAll();
}

// Jahr im Footer
const year = document.querySelector('[data-year]');
if (year) year.textContent = String(new Date().getFullYear());

// Sprachumschalter schließen bei Klick daneben oder Escape
const langBox = document.querySelector('[data-lang]');
document.addEventListener('click', (e) => { if (langBox?.open && !langBox.contains(e.target)) langBox.open = false; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && langBox?.open) langBox.open = false; });

// Kontaktformular: per fetch senden, ohne JS klassisch per Weiterleitung
const form = document.querySelector('[data-contact]');
if (form) {
  const status = form.querySelector('[data-status]');
  const t = JSON.parse(form.dataset.msgs || '{}');
  let hideTimer;
  const show = (txt, ok, brief) => {
    clearTimeout(hideTimer);
    status.textContent = txt; status.className = 'form-status ' + (ok ? 'ok' : 'err');
    if (brief) hideTimer = setTimeout(() => { status.textContent = ''; status.className = 'form-status'; }, 6000);
  };
  const q = new URLSearchParams(location.search).get('kontakt');
  if (q) show(q === 'ok' ? t.ok : t.err, q === 'ok');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    let firstBad = null;
    form.querySelectorAll('input[required], textarea[required]').forEach((el) => {
      const bad = el.type === 'checkbox' ? !el.checked : !el.value.trim() || (el.type === 'email' && !el.checkValidity());
      el.setAttribute('aria-invalid', bad ? 'true' : 'false');
      if (bad && !firstBad) firstBad = el;
    });
    if (firstBad) {
      const msg = firstBad.type === 'checkbox' ? t.consent : (firstBad.type === 'email' && firstBad.value.trim() && t.mail) ? t.mail : t.fields;
      show(msg, false); firstBad.focus(); return;
    }
    const btn = form.querySelector('button[type="submit"]'); btn.disabled = true; show(t.sending, true);
    try {
      const r = await fetch(form.action, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } });
      const j = await r.json().catch(() => ({}));
      if (j.ok) { form.reset(); show(t.ok, true); } else { show(j.code === 'rate' ? t.rate : t.err, false); }
    } catch { show(t.err, false); }
    btn.disabled = false;
  });
}

// Nach oben: erscheint nach etwa zwei Bildschirmhöhen, Beschriftung nach Seitensprache
(() => {
  const labels = { de: 'Nach oben', en: 'Back to top', tr: 'Başa dön' };
  const lang = (root.lang || 'de').slice(0, 2);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'to-top';
  btn.setAttribute('aria-label', labels[lang] || labels.de);
  btn.tabIndex = -1;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M12 19V5M5 12l7-7 7 7');
  svg.appendChild(path); btn.appendChild(svg);
  document.body.appendChild(btn);
  const sync = () => {
    const on = window.scrollY > window.innerHeight * 2;
    btn.classList.toggle('show', on);
    btn.tabIndex = on ? 0 : -1;
  };
  sync();
  window.addEventListener('scroll', sync, { passive: true });
  btn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  });
})();

// FAQ weich auf- und zuklappen (Höhe animiert, Text blendet, Pfeil dreht). Ohne Bewegung: normales Verhalten.
(() => {
  if (reduceMotion || !('animate' in Element.prototype)) return;
  const EASE = 'cubic-bezier(.22, .7, .2, 1)';
  document.querySelectorAll('.faq details').forEach((d) => {
    const sum = d.querySelector('summary');
    if (!sum) return;
    let anim = null;
    const done = () => { d.classList.remove('is-anim', 'is-closing'); anim = null; };
    sum.addEventListener('click', (ev) => {
      ev.preventDefault();
      const start = d.getBoundingClientRect().height;
      if (anim) anim.cancel();
      d.classList.add('is-anim');
      if (d.open && !d.classList.contains('is-closing')) {
        d.classList.add('is-closing');
        const end = sum.getBoundingClientRect().height;
        anim = d.animate({ height: [`${start}px`, `${end}px`] }, { duration: 300, easing: EASE });
        anim.onfinish = () => { d.open = false; done(); };
        anim.oncancel = () => d.classList.remove('is-closing');
      } else {
        d.classList.remove('is-closing');
        d.open = true;
        const end = d.getBoundingClientRect().height;
        anim = d.animate({ height: [`${start}px`, `${end}px`] }, { duration: 340, easing: EASE });
        anim.onfinish = done;
      }
    });
  });
})();

// Weg in die App (/app/): ohne harten Schnitt.
// 1. Beim Zeigen oder Antippen eines App-Links die App vorab laden, dann steht sie nach dem Klick sofort da.
// 2. Browser mit Seitenübergängen (@view-transition in site.css und in der App) blenden selbst über.
//    Alle anderen: Seite kurz ausblenden, dann wechseln. Ohne Bewegung (prefers-reduced-motion): direkt.
const appLinks = document.querySelectorAll('a[href="/app/"], a[href^="/app/?"]');
let appVorab = false;
const ladeAppVorab = () => {
  if (appVorab) return;
  appVorab = true;
  const l = document.createElement('link');
  l.rel = 'prefetch'; l.href = '/app/';
  document.head.appendChild(l);
};
const kannUeberblenden = 'CSSViewTransitionRule' in window;
appLinks.forEach((a) => {
  a.addEventListener('pointerenter', ladeAppVorab, { once: true });
  a.addEventListener('touchstart', ladeAppVorab, { once: true, passive: true });
  a.addEventListener('focus', ladeAppVorab, { once: true });
  a.addEventListener('click', (e) => {
    if (reduceMotion || kannUeberblenden || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target === '_blank') return;
    e.preventDefault();
    root.classList.add('zur-app');
    setTimeout(() => { location.href = a.href; }, 170);
  });
});
// Seitenübergang nur beim Weg in die App, nicht zwischen Website-Seiten (dort bleibt alles wie bisher).
// Abgebrochene Übergänge (z. B. Fenstergröße ändert sich) sind kein Fehler: Zusagen still abfangen.
window.addEventListener('pageswap', (e) => {
  const vt = e.viewTransition;
  if (!vt) return;
  vt.ready.catch(() => {}); vt.finished.catch(() => {}); vt.updateCallbackDone?.catch(() => {});
  let ziel = '';
  try { ziel = new URL(e.activation?.entry?.url || '', location.href).pathname; } catch (err) { /* egal */ }
  if (!ziel.startsWith('/app/')) vt.skipTransition();
});
window.addEventListener('pagereveal', (e) => {
  const vt = e.viewTransition;
  if (!vt) return;
  vt.ready.catch(() => {}); vt.finished.catch(() => {}); vt.updateCallbackDone?.catch(() => {});
  // Ankunft von der App zurück auf der Website: überblenden ist ok; sonst (Website zu Website) sofort zeigen
  let von = '';
  try { von = new URL(navigation?.activation?.from?.url || '', location.href).pathname; } catch (err) { /* egal */ }
  if (!von.startsWith('/app/')) vt.skipTransition();
});
// Zurück per Browser-Knopf (Seite aus dem Zwischenspeicher): wieder sichtbar machen
window.addEventListener('pageshow', () => root.classList.remove('zur-app'));
