// Nachrichtenvorlagen beim Versand (wie Qonto): kompakte Zeile über der Nachricht mit
//   „Vorlage“ (Menü mit gespeicherten Vorlagen, Löschen je Eintrag) und „Als Vorlage speichern“
//   (Name in einem kleinen Inline-Feld).
// Aufruf (z. B. aus konto/js/senden.js):
//   const m = await import('./nachrichtenvorlagen.js?v=…');
//   m.bindeVorlagen(platz, { betreff, nachricht, werte: { nummer, kunde, betrag, faellig, firma } });
// werte sind fertig formatierte Texte. Gespeichert wird mit Platzhaltern ({nummer} …), eingesetzt mit Werten.
// Kann die Liste nicht geladen werden, bleibt der Platz still verborgen. Ausgabe nur über textContent (CSP).
import { api } from './api.js';
import { ikon } from './ikonen.js';
import {
  einsetzen, vorlageAusFeldern, nameAus, nachrichtGeaendert, sortiert, vorschau, MAX_NAME, MAX_VORLAGEN,
} from './nachrichtenvorlagen-logik.js';

const PFAD = '/api/versand/vorlagen';
let zaehler = 0;

/** Stylesheet einmal einhängen (gleiche Version wie dieses Modul). */
function stilEinhaengen() {
  if (typeof document === 'undefined') return;
  if (document.querySelector('link[data-nachrichtenvorlagen]')) return;
  const basis = new URL(import.meta.url);
  const href = new URL(`../css/nachrichtenvorlagen.css${basis.search}`, basis).href;
  const vorhanden = [...document.querySelectorAll('link[rel="stylesheet"]')]
    .some((l) => l.href.split('?')[0].endsWith('/css/nachrichtenvorlagen.css'));
  if (vorhanden) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.dataset.nachrichtenvorlagen = '';
  document.head.append(link);
}

function el(tag, klasse, text) {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text !== undefined) e.textContent = text;
  return e;
}

function knopf(klasse, text, ikonName) {
  const b = el('button', klasse);
  b.type = 'button';
  if (ikonName) b.append(ikon(ikonName));
  if (text) b.append(el('span', 'nv-knopf-text', text));
  return b;
}

/** Feld setzen und ein input-Ereignis schicken (Zähler, Vorschau usw. der Seite reagieren). */
function feldSetzen(feld, wert) {
  if (!feld) return;
  feld.value = wert;
  feld.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Bindet die Vorlagen an Betreff und Nachricht.
 * @param {HTMLElement} platz Element über der Nachricht (wird gefüllt)
 * @param {{ betreff: HTMLInputElement, nachricht: HTMLTextAreaElement, werte?: object }} opts
 * @returns {{ bereit: Promise<boolean>, setzeWerte(werte: object): void, entfernen(): void }}
 */
export function bindeVorlagen(platz, { betreff, nachricht, werte = {} } = {}) {
  stilEinhaengen();
  const id = `nv-${++zaehler}`;
  let aktuelleWerte = { ...werte };
  let vorlagen = [];
  let max = MAX_VORLAGEN;
  // Stand der Nachricht nach dem letzten Einsetzen (oder beim Öffnen): Rückfrage nur, wenn geändert
  let ausgang = nachricht?.value ?? '';

  platz.replaceChildren();
  platz.hidden = true;
  platz.classList.add('nv');

  // ---- Zeile: Vorlage wählen | Als Vorlage speichern
  const zeile = el('div', 'nv-zeile');
  const waehler = el('div', 'nv-waehler');
  const menueKnopf = knopf('nv-knopf', 'Vorlage', 'file-text');
  menueKnopf.append(ikon('chevron-down', 'k-ikon nv-pfeil'));
  menueKnopf.setAttribute('aria-expanded', 'false');
  menueKnopf.setAttribute('aria-controls', `${id}-liste`);
  menueKnopf.setAttribute('aria-haspopup', 'true');
  const anzahl = el('span', 'nv-anzahl');
  anzahl.setAttribute('aria-hidden', 'true');
  menueKnopf.append(anzahl);

  const menue = el('div', 'nv-menue');
  menue.id = `${id}-liste`;
  menue.hidden = true;
  menue.setAttribute('role', 'group');
  menue.setAttribute('aria-label', 'Gespeicherte Vorlagen');
  const liste = el('ul', 'nv-liste');
  const leer = el('p', 'nv-leer', 'Noch keine Vorlagen. Schreib deine Nachricht und speichere sie als Vorlage.');
  menue.append(liste, leer);
  waehler.append(menueKnopf, menue);

  const speichernKnopf = knopf('nv-knopf nv-knopf--geist', 'Als Vorlage speichern', 'bookmark-plus');
  speichernKnopf.dataset.schreibt = '';
  speichernKnopf.setAttribute('aria-expanded', 'false');
  speichernKnopf.setAttribute('aria-controls', `${id}-form`);

  zeile.append(waehler, speichernKnopf);

  // ---- Inline-Formular für den Namen
  const form = el('form', 'nv-form');
  form.id = `${id}-form`;
  form.hidden = true;
  form.noValidate = true;
  form.dataset.schreibt = '';
  const nameLabel = el('label', 'k-nur-sr', 'Name der Vorlage');
  nameLabel.htmlFor = `${id}-name`;
  const nameFeld = el('input', 'k-eingabe nv-name');
  nameFeld.id = `${id}-name`;
  nameFeld.type = 'text';
  nameFeld.maxLength = MAX_NAME;
  nameFeld.autocomplete = 'off';
  nameFeld.placeholder = 'Name, z. B. Standard';
  nameFeld.setAttribute('aria-describedby', `${id}-meldung`);
  const sichern = knopf('k-knopf k-knopf--klein nv-sichern', 'Speichern');
  sichern.type = 'submit';
  const abbrechen = knopf('nv-icon-knopf', '', 'x');
  abbrechen.setAttribute('aria-label', 'Abbrechen');
  form.append(nameLabel, nameFeld, sichern, abbrechen);

  // ---- Rückfrage vor dem Ersetzen einer geänderten Nachricht
  const frage = el('div', 'nv-frage');
  frage.hidden = true;
  frage.setAttribute('role', 'group');
  frage.setAttribute('aria-labelledby', `${id}-frage`);
  const frageText = el('p', 'nv-frage-text');
  frageText.id = `${id}-frage`;
  const ersetzen = knopf('k-knopf k-knopf--klein', 'Ersetzen');
  const behalten = knopf('k-knopf k-knopf--zweit k-knopf--klein', 'Behalten');
  const frageKnoepfe = el('div', 'nv-frage-knoepfe');
  frageKnoepfe.append(behalten, ersetzen);
  frage.append(frageText, frageKnoepfe);

  // ---- Meldung (Fehler am Namensfeld, kurze Bestätigungen)
  const meldung = el('p', 'nv-meldung');
  meldung.id = `${id}-meldung`;
  meldung.setAttribute('aria-live', 'polite');

  platz.append(zeile, form, frage, meldung);

  let meldungTimer = 0;
  function melden(text, art = 'ok') {
    clearTimeout(meldungTimer);
    meldung.textContent = text;
    meldung.dataset.art = art;
    if (text && art === 'ok') meldungTimer = setTimeout(() => { meldung.textContent = ''; }, 3500);
  }

  // ---- Menü
  function menueOffen() { return !menue.hidden; }
  function menueSchliessen({ fokus = false } = {}) {
    if (!menueOffen()) return;
    menue.hidden = true;
    menueKnopf.setAttribute('aria-expanded', 'false');
    if (fokus) menueKnopf.focus();
  }
  function menueOeffnen() {
    formSchliessen();
    menue.hidden = false;
    menueKnopf.setAttribute('aria-expanded', 'true');
    const erster = liste.querySelector('.nv-eintrag-waehlen');
    (erster ?? menueKnopf).focus();
  }
  menueKnopf.addEventListener('click', () => (menueOffen() ? menueSchliessen() : menueOeffnen()));

  menue.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { ev.preventDefault(); menueSchliessen({ fokus: true }); return; }
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    const alle = [...liste.querySelectorAll('.nv-eintrag-waehlen')];
    if (!alle.length) return;
    ev.preventDefault();
    const i = alle.indexOf(document.activeElement.closest('.nv-eintrag')?.querySelector('.nv-eintrag-waehlen'));
    const n = ev.key === 'ArrowDown' ? (i + 1) % alle.length : (i - 1 + alle.length) % alle.length;
    alle[n].focus();
  });
  menueKnopf.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' && !menueOffen()) { ev.preventDefault(); menueOeffnen(); }
  });

  const draussen = (ev) => {
    if (!platz.contains(ev.target)) { menueSchliessen(); }
  };
  document.addEventListener('pointerdown', draussen);
  const fokusWeg = (ev) => { if (menueOffen() && !waehler.contains(ev.relatedTarget) && ev.relatedTarget) menueSchliessen(); };
  waehler.addEventListener('focusout', fokusWeg);

  function zeichnen() {
    const sort = sortiert(vorlagen);
    liste.replaceChildren();
    for (const v of sort) {
      const li = el('li', 'nv-eintrag');
      const waehlen = knopf('nv-eintrag-waehlen');
      waehlen.append(el('span', 'nv-eintrag-name', v.name));
      const vs = vorschau(v, aktuelleWerte);
      if (vs) waehlen.append(el('span', 'nv-eintrag-vorschau', vs));
      waehlen.addEventListener('click', () => waehle(v));

      const loeschen = knopf('nv-icon-knopf nv-eintrag-loeschen', '', 'trash');
      loeschen.dataset.schreibt = '';
      loeschen.setAttribute('aria-label', `Vorlage „${v.name}“ löschen`);

      const sicher = el('div', 'nv-eintrag-sicher');
      sicher.hidden = true;
      const ja = knopf('k-knopf k-knopf--gefahr k-knopf--klein', 'Löschen');
      const nein = knopf('k-knopf k-knopf--geist k-knopf--klein', 'Abbrechen');
      sicher.append(ja, nein);

      loeschen.addEventListener('click', () => {
        li.classList.add('ist-loeschen');
        sicher.hidden = false;
        loeschen.hidden = true;
        ja.focus();
      });
      nein.addEventListener('click', () => {
        li.classList.remove('ist-loeschen');
        sicher.hidden = true;
        loeschen.hidden = false;
        loeschen.focus();
      });
      ja.addEventListener('click', async () => {
        ja.setAttribute('aria-busy', 'true');
        ja.disabled = true;
        try {
          await api('DELETE', `${PFAD}/${encodeURIComponent(v.id)}`);
          vorlagen = vorlagen.filter((x) => x.id !== v.id);
          zeichnen();
          melden(`Vorlage „${v.name}“ gelöscht.`);
          (liste.querySelector('.nv-eintrag-waehlen') ?? menueKnopf).focus();
        } catch (err) {
          ja.removeAttribute('aria-busy');
          ja.disabled = false;
          melden(err?.status === 404 ? 'Die Vorlage gibt es nicht mehr.' : 'Löschen hat nicht geklappt.', 'fehler');
          if (err?.status === 404) { vorlagen = vorlagen.filter((x) => x.id !== v.id); zeichnen(); }
        }
      });

      li.append(waehlen, loeschen, sicher);
      liste.append(li);
    }
    leer.hidden = sort.length > 0;
    anzahl.textContent = sort.length ? String(sort.length) : '';
    menueKnopf.setAttribute('aria-label', sort.length ? `Vorlage wählen, ${sort.length} gespeichert` : 'Vorlage wählen');
  }

  // ---- Vorlage einsetzen
  let wartend = null;
  function einsetzenJetzt(v) {
    const b = einsetzen(v.betreff, aktuelleWerte);
    const n = einsetzen(v.nachricht, aktuelleWerte);
    if (b) feldSetzen(betreff, b);
    feldSetzen(nachricht, n);
    ausgang = nachricht?.value ?? n;
    melden(`Vorlage „${v.name}“ eingesetzt.`);
  }
  function frageSchliessen() { frage.hidden = true; wartend = null; }
  function waehle(v) {
    menueSchliessen();
    if (nachricht && nachrichtGeaendert(nachricht.value, ausgang) && nachricht.value.trim()) {
      wartend = v;
      frageText.textContent = `Deine Nachricht durch „${v.name}“ ersetzen?`;
      frage.hidden = false;
      ersetzen.focus();
      return;
    }
    einsetzenJetzt(v);
    nachricht?.focus();
  }
  ersetzen.addEventListener('click', () => { const v = wartend; frageSchliessen(); if (v) einsetzenJetzt(v); nachricht?.focus(); });
  behalten.addEventListener('click', () => { frageSchliessen(); menueKnopf.focus(); });
  frage.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); frageSchliessen(); menueKnopf.focus(); } });

  // ---- Als Vorlage speichern
  function formOffen() { return !form.hidden; }
  function formSchliessen({ fokus = false } = {}) {
    if (!formOffen()) return;
    form.hidden = true;
    speichernKnopf.hidden = false;
    speichernKnopf.setAttribute('aria-expanded', 'false');
    nameFeld.removeAttribute('aria-invalid');
    if (meldung.dataset.art === 'fehler') melden('');
    if (fokus) speichernKnopf.focus();
  }
  speichernKnopf.addEventListener('click', () => {
    menueSchliessen();
    frageSchliessen();
    if (!(betreff?.value.trim() || nachricht?.value.trim())) {
      melden('Schreib zuerst einen Betreff oder eine Nachricht.', 'fehler');
      return;
    }
    if (vorlagen.length >= max) {
      melden(`Du hast schon ${max} Vorlagen. Lösch eine, um eine neue zu speichern.`, 'fehler');
      return;
    }
    melden('');
    form.hidden = false;
    speichernKnopf.hidden = true;
    speichernKnopf.setAttribute('aria-expanded', 'true');
    nameFeld.value = '';
    nameFeld.focus();
  });
  abbrechen.addEventListener('click', () => formSchliessen({ fokus: true }));
  form.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); formSchliessen({ fokus: true }); } });
  nameFeld.addEventListener('input', () => {
    if (nameFeld.getAttribute('aria-invalid') === 'true') { nameFeld.removeAttribute('aria-invalid'); melden(''); }
  });
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (sichern.getAttribute('aria-busy') === 'true') return;
    const n = nameAus(nameFeld.value, vorlagen);
    if (n.fehler) {
      nameFeld.setAttribute('aria-invalid', 'true');
      melden(n.fehler, 'fehler');
      nameFeld.focus();
      return;
    }
    const inhalt = vorlageAusFeldern({ betreff: betreff?.value, nachricht: nachricht?.value }, aktuelleWerte);
    sichern.setAttribute('aria-busy', 'true');
    try {
      const antwort = await api('POST', PFAD, { name: n.name, ...inhalt });
      if (antwort?.vorlage) vorlagen = [...vorlagen, antwort.vorlage];
      zeichnen();
      ausgang = nachricht?.value ?? '';
      formSchliessen({ fokus: true });
      melden(`Als „${n.name}“ gespeichert.`);
    } catch (err) {
      const text = err?.code === 'name_taken' ? 'Den Namen gibt es schon.'
        : err?.code === 'limit_reached' ? `Du hast schon ${max} Vorlagen. Lösch eine, um eine neue zu speichern.`
          : err?.code === 'read_only' ? 'Als Steuerberater kannst du hier nur lesen.'
            : err?.status === 400 ? (err.message || 'Das lässt sich so nicht speichern.')
              : 'Speichern hat nicht geklappt. Versuch es gleich noch einmal.';
      if (err?.code === 'name_taken') nameFeld.setAttribute('aria-invalid', 'true');
      melden(text, 'fehler');
      nameFeld.focus();
    } finally {
      sichern.removeAttribute('aria-busy');
    }
  });

  // ---- Laden: bei Fehler still verborgen lassen
  const bereit = (async () => {
    try {
      const antwort = await api('GET', PFAD);
      vorlagen = Array.isArray(antwort?.vorlagen) ? antwort.vorlagen : [];
      if (Number.isInteger(antwort?.max) && antwort.max > 0) max = antwort.max;
      zeichnen();
      platz.hidden = false;
      return true;
    } catch {
      platz.hidden = true;
      return false;
    }
  })();

  return {
    bereit,
    /** Neue Werte (z. B. nach Sprachwechsel); gilt fürs nächste Einsetzen und Speichern. */
    setzeWerte(neu) { aktuelleWerte = { ...aktuelleWerte, ...neu }; zeichnen(); },
    /** Ausgangsstand der Nachricht neu setzen (z. B. wenn die Seite selbst einen Text eingesetzt hat). */
    merkeNachricht() { ausgang = nachricht?.value ?? ''; },
    entfernen() {
      document.removeEventListener('pointerdown', draussen);
      clearTimeout(meldungTimer);
      platz.replaceChildren();
      platz.hidden = true;
    },
  };
}
