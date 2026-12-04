// Saldwell Website: Umschalter, Menü, Header-Linie, Preise, Einblenden beim Scrollen.
const root = document.documentElement;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Design hell/dunkel
const themeBtn = document.querySelector('[data-theme-toggle]');
const isDark = () => root.getAttribute('data-theme') === 'dark';
const syncThemeLabel = () => themeBtn?.setAttribute('aria-label', isDark() ? 'Helles Design einschalten' : 'Dunkles Design einschalten');
syncThemeLabel();
themeBtn?.addEventListener('click', () => {
  if (isDark()) root.removeAttribute('data-theme'); else root.setAttribute('data-theme', 'dark');
  try { localStorage.setItem('saldwell-theme', isDark() ? 'dark' : 'light'); } catch (e) { /* egal */ }
  syncThemeLabel();
});

// Mobiles Menü
const menuBtn = document.querySelector('[data-menu-toggle]');
const nav = document.querySelector('[data-nav]');
const setMenu = (open) => {
  nav?.classList.toggle('open', open);
  menuBtn?.setAttribute('aria-expanded', String(open));
  menuBtn?.setAttribute('aria-label', open ? 'Menü schließen' : 'Menü öffnen');
};
menuBtn?.addEventListener('click', () => setMenu(!nav.classList.contains('open')));
nav?.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });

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
