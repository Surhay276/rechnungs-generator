// Saldwell Preisseite: Umschalter monatlich / jährlich und freie Gründerplätze.
// Ohne JS zeigt die Seite beide Preise. Die Wahl merkt sich der Browser (localStorage "saldwell-billing",
// gemeinsam mit der Startseite), Standard ist jährlich.
(() => {
  const boxes = document.querySelectorAll('[data-pricing]');
  const box = boxes[0];
  if (!box) return;

  // Alle Umschalter (oben und im Vergleich) bleiben synchron
  const switches = document.querySelectorAll('[data-period-switch]');
  const radios = document.querySelectorAll('[data-period-switch] input[type="radio"]');
  const links = document.querySelectorAll('a[data-waitlist][data-base]');

  const KEY = 'saldwell-billing';
  const stored = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  const setPeriod = (period, from) => {
    const mode = period === 'monthly' ? 'monthly' : 'yearly';
    if (from) { try { localStorage.setItem(KEY, mode); } catch (e) { /* egal */ } }
    boxes.forEach((b) => b.setAttribute('data-period', mode));
    radios.forEach((r) => { r.checked = r.value === mode; });
    links.forEach((a) => { a.href = `${a.dataset.base}&billing=${mode}`; });
    // Ansage für Screenreader nur im benutzten Umschalter, nicht beim Laden
    const live = from ? from.querySelector('[data-period-live]') : null;
    if (live) live.textContent = (mode === 'monthly' ? box.dataset.liveMonthly : box.dataset.liveYearly) || '';
  };

  if (switches.length && radios.length) {
    switches.forEach((sw) => { sw.hidden = false; });
    radios.forEach((r) => r.addEventListener('change', () => { if (r.checked) setPeriod(r.value, r.closest('[data-period-switch]')); }));
    setPeriod(stored());
  }

  // Vergleich am Handy: Plan-Umschalter zeigt nur einen Plan (Standard Plus)
  const planSwitch = document.querySelector('[data-plan-switch]');
  const stack = document.querySelector('[data-plan-stack]');
  if (planSwitch && stack) {
    const planRadios = planSwitch.querySelectorAll('input[type="radio"]');
    const show = (plan) => stack.setAttribute('data-show', plan);
    // Alle Pläne haben dieselben Zeilen. Beim Wechsel bleibt die Zeile, die gerade oben steht, an derselben Stelle.
    const parts = (plan) => [...stack.querySelectorAll(`.cmp-card[data-plan="${plan}"] .cmp-card-head, .cmp-card[data-plan="${plan}"] .cmp-card-group, .cmp-card[data-plan="${plan}"] .cmp-item, .cmp-card[data-plan="${plan}"] .cmp-card-foot`)];
    const switchTo = (plan) => {
      const edge = planSwitch.getBoundingClientRect().bottom;
      const before = parts(stack.dataset.show);
      let i = before.findIndex((el) => el.getBoundingClientRect().bottom > edge);
      const y = i >= 0 ? before[i].getBoundingClientRect().top : 0;
      show(plan);
      if (i < 0) return;
      const after = parts(plan)[i];
      if (after) window.scrollBy({ top: after.getBoundingClientRect().top - y, behavior: 'instant' });
    };
    // Gleiche Zeile, gleiche Höhe in allen Plänen (z. B. wenn ein Wert länger ist und umbricht)
    const equalize = () => {
      const plan = stack.dataset.show;
      stack.removeAttribute('data-show');
      const cards = [...stack.querySelectorAll('.cmp-card')].map((c) => [...c.querySelectorAll('.cmp-card-head, .cmp-item')]);
      cards.flat().forEach((el) => { el.style.minHeight = ''; });
      const heights = cards[0].map((_, i) => Math.max(...cards.map((list) => list[i]?.getBoundingClientRect().height || 0)));
      cards.forEach((list) => list.forEach((el, i) => { el.style.minHeight = `${Math.ceil(heights[i])}px`; }));
      if (plan) show(plan);
    };
    let resizeTimer = 0;
    window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (!planSwitch.hidden) equalize(); }, 150); });
    planSwitch.hidden = false;
    planRadios.forEach((r) => r.addEventListener('change', () => { if (r.checked) switchTo(r.value); }));
    show([...planRadios].find((r) => r.checked)?.value || 'plus');
    equalize();
    if (document.fonts?.ready) document.fonts.ready.then(equalize);
  }

  // "i" im Vergleich: Antippen öffnet und schließt, Esc oder Tippen daneben schließt
  const infos = document.querySelectorAll('[data-info]');
  const closeAll = (except) => infos.forEach((b) => { if (b !== except) b.setAttribute('aria-expanded', 'false'); });
  // Pfeil der Sprechblase zeigt auf das "i" (die Blase beginnt am Anfang des Zeilennamens)
  const labelOf = (b) => b.closest('.cmp-label');
  const aim = (b) => {
    const first = labelOf(b).getClientRects()[0];
    if (!first) return;
    const r = b.getBoundingClientRect();
    const w = b.nextElementSibling?.offsetWidth || 260;
    const x = Math.max(12, Math.min(w - 12, r.left + r.width / 2 - first.left));
    labelOf(b).style.setProperty('--arrow-x', `${Math.round(x)}px`);
  };
  infos.forEach((b) => {
    const label = labelOf(b);
    ['mouseenter', 'focus'].forEach((t) => b.addEventListener(t, () => aim(b)));
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const open = b.getAttribute('aria-expanded') !== 'true';
      closeAll(b);
      b.setAttribute('aria-expanded', String(open));
      label.classList.remove('is-dismissed');
      aim(b);
    });
    label.addEventListener('mouseleave', () => label.classList.remove('is-dismissed'));
    b.addEventListener('blur', () => label.classList.remove('is-dismissed'));
  });
  if (infos.length) {
    document.addEventListener('click', (ev) => { if (!ev.target.closest('.cmp-tip')) closeAll(); });
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      closeAll();
      infos.forEach((b) => { if (b.matches(':hover, :focus-visible') || labelOf(b).matches(':hover')) labelOf(b).classList.add('is-dismissed'); });
    });
  }

  // Freie Gründerplätze (von /warteliste.php), gleiche Zählweise wie die Startseite.
  // Bei Fehler, ohne Anmeldungen oder ohne freie Plätze bleibt alles unsichtbar.
  const out = box.querySelector('[data-founder-count]');
  const tpl = box.dataset.founderText;
  if (!out || !tpl || !('fetch' in window)) return;
  const ctrl = 'AbortController' in window ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 5000) : 0;
  fetch('/warteliste.php?action=count', { headers: { Accept: 'application/json' }, signal: ctrl?.signal, credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      if (!j || !Number.isInteger(j.confirmed) || !Number.isInteger(j.remaining)) return;
      if (j.confirmed < 1 || j.remaining < 1) return;
      const fmt = new Intl.NumberFormat(document.documentElement.lang || 'de').format(j.remaining);
      out.textContent = tpl.replace('{n}', fmt);
      out.hidden = false;
    })
    .catch(() => {})
    .finally(() => clearTimeout(timer));
})();
