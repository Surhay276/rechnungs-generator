// Interne Rundmail: sendet Schwung für Schwung, mit Pause dazwischen. Ohne JavaScript geht es per Knopf.
(() => {
  const box = document.querySelector('[data-mail-run]');
  if (!box) return;
  const form = box.querySelector('[data-mail-form]');
  const btn = box.querySelector('[data-mail-next]');
  const state = box.querySelector('[data-mail-state]');
  const title = box.querySelector('[data-mail-title]');
  const out = {
    sent: box.querySelector('[data-mail-sent]'),
    open: box.querySelector('[data-mail-open]'),
  };
  const pause = Number(box.dataset.pause) || 3000;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  if (btn) btn.hidden = true;

  const run = async () => {
    for (;;) {
      let data;
      try {
        const res = await fetch(form.action, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' }, credentials: 'same-origin' });
        data = await res.json();
        if (!res.ok || !data.ok) throw new Error('status ' + res.status);
      } catch {
        state.textContent = 'Unterbrochen. Mit dem Knopf geht es weiter, niemand bekommt die Mail doppelt.';
        if (btn) btn.hidden = false;
        return;
      }
      out.sent.textContent = data.sent;
      out.open.textContent = data.open;
      if (data.open === 0) {
        state.textContent = 'Fertig. Alle Mails sind raus.';
        if (title) title.textContent = 'Rundmail gesendet';
        return;
      }
      if (data.stopped) {
        state.textContent = 'Der Mail-Dienst hat gerade abgelehnt. Versuch es in ein paar Minuten mit dem Knopf weiter, niemand bekommt die Mail doppelt.';
        if (btn) btn.hidden = false;
        return;
      }
      await wait(pause);
    }
  };
  run();
})();
