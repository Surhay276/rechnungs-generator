// Warteliste: Formular per fetch senden (ohne JavaScript klassisch per Weiterleitung), echter Zähler,
// Vorauswahl aus der Adresse (?plan=plus&billing=yearly), Platzangabe auf der Bestätigungsseite.
(() => {
  const params = new URLSearchParams(location.search);
  const lang = document.documentElement.lang || 'de';
  const locale = { de: 'de-DE', en: 'en-GB', tr: 'tr-TR' }[lang] || 'de-DE';
  const fmt = (n) => Number(n).toLocaleString(locale);
  const readJson = (el, key) => { try { return JSON.parse(el.dataset[key] || '{}'); } catch { return {}; } };

  // Zähler: nur zeigen, wenn die Abfrage klappt und eine echte Zahl liefert
  const counter = document.querySelector('[data-wl-counter]');
  if (counter && 'fetch' in window) {
    const t = readJson(counter, 'msgs');
    fetch('/warteliste.php?action=count', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j) => {
        const n = Number(j.confirmed);
        const limit = Number(j.limit);
        if (!Number.isInteger(n) || n < 0 || !Number.isInteger(limit) || limit <= 0) return;
        const taken = Math.min(n, limit);
        const bar = counter.querySelector('[data-wl-progress]');
        bar.max = limit;
        bar.value = taken;
        bar.textContent = `${taken}/${limit}`;
        const text = taken >= limit ? t.full : String(t.count || '').replace('{n}', fmt(taken)).replace('{free}', fmt(limit - taken));
        // Alle Plätze weg: Knopf verspricht keinen Gründerpreis mehr
        const btn = document.querySelector('[data-waitlist] button[data-full-label]');
        if (btn && taken >= limit) btn.textContent = btn.dataset.fullLabel;
        counter.querySelector('[data-wl-count-text]').textContent = text;
        bar.setAttribute('aria-label', text);
        counter.hidden = false;
      })
      .catch(() => { counter.hidden = true; });
  }

  // Formular
  const form = document.querySelector('[data-waitlist]');
  if (form) {
    const t = readJson(form, 'msgs');
    const status = form.querySelector('[data-status]');
    const show = (txt, ok) => { status.textContent = txt; status.className = 'form-status ' + (ok ? 'ok' : 'err'); };

    // Vorauswahl aus der Adresse
    const pick = (name, value) => {
      if (!value) return;
      const input = Array.from(form.querySelectorAll(`input[name="${name}"]`)).find((el) => el.value === value);
      if (input) input.checked = true;
    };
    pick('plan', params.get('plan'));
    pick('billing', params.get('billing'));

    // Angebot links passend zu Plan und Zahlweise
    const offers = Array.from(document.querySelectorAll('[data-offer]'));
    const syncOffer = () => {
      const plan = form.querySelector('input[name="plan"]:checked')?.value || 'plus';
      const billing = form.querySelector('input[name="billing"]:checked')?.value || 'yearly';
      const key = `${plan}-${billing}`;
      offers.forEach((el) => { el.hidden = el.dataset.offer !== key; });
    };
    form.addEventListener('change', (e) => { if (['plan', 'billing'].includes(e.target.name)) syncOffer(); });
    document.querySelectorAll('[data-wl-yearly]').forEach((b) => b.addEventListener('click', () => { pick('billing', 'yearly'); syncOffer(); }));
    syncOffer();

    // Fehler nach Weiterleitung ohne fetch (#fehler-code): in der Statuszeile zeigen, statt der Box für ohne JavaScript
    form.classList.add('wl-js');
    const hashCode = location.hash.startsWith('#fehler-') ? location.hash.slice(8) : '';

    // Fehlertext direkt am Feld (per aria-describedby verknüpft), leer = kein Fehler
    const fieldError = (key, bad) => {
      const input = form.querySelector(`input[name="${key}"]`);
      const out = form.querySelector(`[data-field-error="${key}"]`);
      if (input) input.setAttribute('aria-invalid', String(bad));
      if (out) out.textContent = bad ? t[key] || '' : '';
    };
    form.addEventListener('input', (e) => {
      if (['name', 'email', 'consent'].includes(e.target.name) && e.target.getAttribute('aria-invalid') === 'true') fieldError(e.target.name, false);
    });
    form.addEventListener('change', (e) => {
      if (e.target.name === 'consent' && e.target.checked) fieldError('consent', false);
    });

    if (hashCode) {
      if (['email', 'name', 'consent'].includes(hashCode)) fieldError(hashCode, true);
      show(['email', 'name', 'consent', 'rate'].includes(hashCode) ? t[hashCode] : t.err, false);
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = form.querySelector('input[name="email"]');
      const consent = form.querySelector('input[name="consent"]');
      const name = form.querySelector('input[name="name"]');
      const badName = name ? !name.value.trim() : false;
      const badMail = !email.value.trim() || !email.checkValidity();
      fieldError('name', badName);
      fieldError('email', badMail);
      fieldError('consent', !consent.checked);
      const first = [badName && name, badMail && email, !consent.checked && consent].find(Boolean);
      if (first) { show('', false); first.focus(); return; }

      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      show(t.sending, true);
      try {
        const r = await fetch(form.action, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } });
        const j = await r.json().catch(() => ({}));
        if (j.ok) {
          // E-Mail bleibt stehen, damit man sieht, wohin der Link ging (Surhay-Vorgabe).
          // recent: Adresse hat gerade schon eine Mail bekommen (gleicher Text wie ohne JavaScript auf "Mail prüfen").
          show(j.code === 'recent' ? t.recent : t.ok, true);
        } else {
          if (['email', 'name', 'consent'].includes(j.code)) fieldError(j.code, true);
          show(t[j.code] && ['email', 'name', 'consent', 'rate'].includes(j.code) ? t[j.code] : t.err, false);
        }
      } catch {
        show(t.err, false);
      }
      btn.disabled = false;
    });
  }

  // Fehlerseite: neuen Link anfordern (nur E-Mail). Antwort ist neutral, gleiche Texte wie ohne JavaScript.
  const resend = document.querySelector('[data-wl-resend]');
  if (resend) {
    const t = readJson(resend, 'msgs');
    const status = resend.querySelector('[data-status]');
    const email = resend.querySelector('input[name="email"]');
    const err = resend.querySelector('[data-field-error="email"]');
    const show = (txt, ok) => { status.textContent = txt; status.className = 'form-status ' + (ok ? 'ok' : 'err'); };
    const bad = (on) => { email.setAttribute('aria-invalid', String(on)); err.textContent = on ? t.email || '' : ''; };
    resend.classList.add('wl-js');
    const code = location.hash.startsWith('#fehler-') ? location.hash.slice(8) : '';
    if (code) {
      if (code === 'email') bad(true);
      show(t[code] || t.err, false);
    }
    email.addEventListener('input', () => { if (email.getAttribute('aria-invalid') === 'true') bad(false); });
    resend.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!email.value.trim() || !email.checkValidity()) { bad(true); show('', false); email.focus(); return; }
      bad(false);
      const btn = resend.querySelector('button[type="submit"]');
      btn.disabled = true;
      show(t.sending, true);
      try {
        const r = await fetch(resend.action, { method: 'POST', body: new FormData(resend), headers: { Accept: 'application/json' } });
        const j = await r.json().catch(() => ({}));
        if (j.ok) show(j.code === 'recent' ? t.recent : t.resent, true);
        else {
          if (j.code === 'email') bad(true);
          show(['email', 'rate'].includes(j.code) ? t[j.code] : t.err, false);
        }
      } catch {
        show(t.err, false);
      }
      btn.disabled = false;
    });
  }

  // Bestätigungsseite: Platz anzeigen (nur 1 bis 100, sonst nichts)
  const rank = document.querySelector('[data-wl-rank]');
  if (rank) {
    const p = Number(params.get('p'));
    if (Number.isInteger(p) && p >= 1 && p <= 100) {
      rank.textContent = String(rank.dataset.msg || '').replace('{n}', fmt(p));
      rank.hidden = false;
    }
  }

  // Fehlerseite: technischer Fehler statt abgelaufener Link
  const server = document.querySelector('[data-wl-server]');
  if (server && ['server', 'origin'].includes(params.get('r'))) {
    server.hidden = false;
    server.nextElementSibling?.setAttribute('hidden', '');
  }
})();
