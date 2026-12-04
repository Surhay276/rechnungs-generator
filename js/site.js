// Saldwell Website: Design-Umschalter, Menü, Header-Linie, Preis-Umschalter.
const root = document.documentElement;

// Design hell/dunkel
const themeBtn = document.querySelector('[data-theme-toggle]');
const isDark = () => root.getAttribute('data-theme') === 'dark';
const syncThemeLabel = () => {
  if (themeBtn) themeBtn.setAttribute('aria-label', isDark() ? 'Helles Design einschalten' : 'Dunkles Design einschalten');
};
syncThemeLabel();
themeBtn?.addEventListener('click', () => {
  const next = isDark() ? 'light' : 'dark';
  root.setAttribute('data-theme', next);
  try { localStorage.setItem('saldwell-theme', next); } catch (e) { /* egal */ }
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
  billingBtns.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
  document.querySelectorAll('[data-monthly][data-yearly]').forEach((el) => {
    el.textContent = el.dataset[mode];
  });
}));

// Jahr im Footer
const year = document.querySelector('[data-year]');
if (year) year.textContent = String(new Date().getFullYear());
