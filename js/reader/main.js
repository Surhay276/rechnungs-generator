// E-Rechnungs-Leser: Bedienung der Seite. Alles passiert im Browser, nichts wird hochgeladen.
import { analyze } from './analyze.js?v=2';
import { parseXmlBrowser } from './xml.js?v=1';
import { MAX_BYTES } from './detect.js?v=1';
import { pageLang, ui, fill } from './i18n.js?v=3';
import { Renderer, h, safeFileName } from './render.js?v=4';
import { reportText, reportObject } from './report.js?v=3';
import { MAX_HISTORY, toEntry, loadHistory, saveHistory } from './history.js?v=1';

const SAMPLES = {
  ubl: '/assets/samples/muster-xrechnung-ubl.xml',
  cii: '/assets/samples/muster-xrechnung-cii.xml',
  pdf: '/assets/samples/muster-zugferd.pdf',
};

const root = document.querySelector('[data-reader]');
if (root) init(root);

function init(box) {
  const lang = pageLang();
  const t = ui(lang);
  const renderer = new Renderer(lang);
  const input = box.querySelector('[data-file]');
  const zone = box.querySelector('[data-drop]');
  const live = box.querySelector('[data-live]');
  const out = document.querySelector('[data-output]');
  const hist = document.querySelector('[data-history]');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const items = [];
  let active = null;
  let seq = 0;
  let busy = false;

  // Verlauf aus dem sessionStorage: nach dem Neuladen nur Name, Art und Ergebnis (past), ohne Inhalt
  const store = (() => { try { return window.sessionStorage; } catch { return null; } })();
  for (const e of loadHistory(store)) items.push({ id: ++seq, past: true, fileName: e.name, kind: e.kind, status: e.status });
  const persist = () => saveHistory(store, items.map((x) => (x.past ? { name: x.fileName, kind: x.kind, status: x.status } : toEntry(x))));

  const say = (msg) => { live.textContent = ''; window.setTimeout(() => { live.textContent = msg; }, 30); };

  function renderHistory() {
    hist.replaceChildren();
    if (!items.some((r) => r !== active)) { hist.hidden = true; return; }
    hist.hidden = false;
    const ul = h('ul', { class: 'rd-hist-list' });
    for (const r of items) {
      if (r.past) {
        ul.append(h('li', {}, h('span', { class: `rd-hist-btn rd-hist-past rd-${r.status}` },
          h('span', { class: 'rd-dot', 'aria-hidden': 'true' }), h('span', { class: 'rd-hist-name' }, r.fileName || '?'),
          r.kind ? h('span', { class: 'rd-hist-kind' }, r.kind.toUpperCase()) : null)));
        continue;
      }
      const st = r.ok ? r.result.summary.status : 'error';
      ul.append(h('li', {}, h('button', { type: 'button', class: `rd-hist-btn rd-${st}`, 'data-open': String(r.id), 'aria-current': r === active ? 'true' : null },
        h('span', { class: 'rd-dot', 'aria-hidden': 'true' }), h('span', { class: 'rd-hist-name' }, r.fileName || '?'))));
    }
    hist.append(h('div', { class: 'rd-hist-head' }, h('p', { class: 'rd-label' }, t.history), h('button', { type: 'button', class: 'rd-linkbtn', 'data-clear': '' }, t.clear)), ul);
    if (items.some((r) => r.past)) hist.append(h('p', { class: 'rd-hist-note' }, t.historyPast));
  }

  function show(r, { scroll = true } = {}) {
    active = r;
    out.replaceChildren(r.ok ? renderer.result(r) : (renderer.release(), renderer.error(r)));
    out.hidden = false;
    renderHistory();
    if (scroll) out.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  function add(r) {
    r.id = ++seq;
    items.unshift(r);
    if (items.length > MAX_HISTORY) items.length = MAX_HISTORY;
    persist();
    show(r);
    if (r.ok) {
      const s = r.result.summary;
      say(`${fill(t.loaded, { name: r.fileName })} ${{ ok: t.statusOk, warning: t.statusWarning, error: t.statusError }[s.status]}.`);
    } else {
      say(fill(t.errors[r.error.code] || t.errors['read-failed'], { detail: r.error.detail || '' }));
    }
  }

  async function openBytes(bytes, name) {
    const r = await analyze(bytes, { name, parseXml: parseXmlBrowser });
    add(r);
  }

  async function openFiles(list) {
    if (busy || !list?.length) return;
    busy = true;
    box.classList.add('is-busy');
    try {
      for (const file of Array.from(list)) {
        say(fill(t.reading, { name: file.name }));
        if (file.size > MAX_BYTES) { add({ ok: false, fileName: file.name, fileSize: file.size, error: { code: 'too-big' } }); continue; }
        try {
          await openBytes(new Uint8Array(await file.arrayBuffer()), file.name);
        } catch {
          add({ ok: false, fileName: file.name, fileSize: file.size, error: { code: 'read-failed' } });
        }
      }
    } finally {
      busy = false;
      box.classList.remove('is-busy');
      input.value = '';
    }
  }

  async function openSample(key) {
    if (busy || !SAMPLES[key]) return;
    busy = true;
    box.classList.add('is-busy');
    say(t.readingSample);
    const name = SAMPLES[key].split('/').pop();
    try {
      const res = await fetch(SAMPLES[key], { credentials: 'same-origin' });
      if (!res.ok) throw new Error(String(res.status));
      await openBytes(new Uint8Array(await res.arrayBuffer()), name);
    } catch {
      add({ ok: false, fileName: name, fileSize: 0, error: { code: 'sample-failed' } });
    } finally {
      busy = false;
      box.classList.remove('is-busy');
    }
  }

  function download(text, name, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = h('a', { href: url, download: name, class: 'sr-only' });
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  renderHistory();

  // Bedienung
  box.querySelector('[data-pick]')?.addEventListener('click', () => input.click());
  input.addEventListener('change', () => openFiles(input.files));
  box.querySelectorAll('[data-sample]').forEach((b) => b.addEventListener('click', () => openSample(b.dataset.sample)));

  // Ziehen und Ablegen (auf der Fläche und überall auf der Seite, damit der Browser die Datei nicht selbst öffnet)
  const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
  let depth = 0;
  document.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); depth += 1; zone.classList.add('is-over'); });
  document.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  document.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) zone.classList.remove('is-over'); });
  document.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    zone.classList.remove('is-over');
    openFiles(e.dataTransfer.files);
  });

  // Werkzeugleiste und Verlauf
  out.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn || !active?.ok) return;
    const base = safeFileName((active.invoice.number || active.fileName || 'rechnung').replace(/[^\w.-]+/g, '-'), 'rechnung');
    const prefix = { de: 'pruefbericht', en: 'check-report', tr: 'kontrol-raporu' }[lang];
    if (btn.dataset.action === 'print') window.print();
    if (btn.dataset.action === 'report-txt') download(reportText(active, lang), `${prefix}-${base}.txt`, 'text/plain;charset=utf-8');
    if (btn.dataset.action === 'report-json') download(`${JSON.stringify(reportObject(active, lang), null, 2)}\n`, `${prefix}-${base}.json`, 'application/json');
  });
  hist.addEventListener('click', (e) => {
    if (e.target.closest('[data-clear]')) {
      const keep = active;
      items.length = 0;
      if (keep) items.push(keep);
      persist();
      renderHistory();
      say(t.removed);
      return;
    }
    const b = e.target.closest('[data-open]');
    if (!b) return;
    const r = items.find((x) => !x.past && String(x.id) === b.dataset.open);
    if (r) show(r);
  });
}
