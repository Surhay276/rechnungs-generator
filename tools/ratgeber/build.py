#!/usr/bin/env python3
"""Baut die Ratgeber-Seiten (DE, EN, TR) aus tools/ratgeber/content/*.html.

Jede Inhaltsdatei beginnt mit einem Kommentar <!--meta {JSON} --> und enthält danach den
Artikeltext als HTML-Fragment. Header, Footer, Inhaltsverzeichnis, Brotkrumen, FAQ, Quellen,
Weiterlesen, CTA und JSON-LD erzeugt dieses Skript. Aufruf aus dem Repo-Stamm:

    python3 tools/ratgeber/build.py

Die erzeugten index.html-Dateien werden mit eingecheckt (statische Website ohne Build auf dem Server).
"""
from __future__ import annotations

import html
import json
import re
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from applinks import with_lang  # noqa: E402  Links in die Konto-App bekommen ?lang= der Seite

ROOT = Path(__file__).resolve().parents[2]
CONTENT = Path(__file__).resolve().parent / 'content'
SITE = 'https://saldwell.com'
SITE_DE = 'https://saldwell.de'  # deutsche Seiten laufen unter saldwell.de ohne /de/
PUBLISHED = '2026-12-04'
DATE = '2026-12-05'  # zuletzt überarbeitet
CSS_V = 11

L = {
  'de': {
    'home': '/de/', 'skip': 'Zum Inhalt springen', 'logo': 'Saldwell Startseite', 'nav_label': 'Hauptnavigation',
    'nav': [('Funktionen', '/de/#funktionen'), ('E-Rechnung', '/de/#e-rechnung'), ('Preise', '/de/#preise'), ('FAQ', '/de/#faq'), ('Kontakt', '/de/#kontakt')],
    'nav_cta': 'Kostenlos Rechnung schreiben', 'lang_label': 'Sprache wählen: Deutsch', 'flag': 'de', 'code': 'DE',
    'theme': 'Dunkles Design einschalten', 'head_cta': 'Kostenlos starten', 'menu': 'Menü öffnen',
    'claim': 'Rechnungen nach deutschem Recht und EU-Norm. Gemacht in Berlin.',
    'f_pages': 'Seiten', 'f_legal': 'Rechtliches',
    'f_links': [('Funktionen', '/de/#funktionen'), ('Preise', '/de/#preise'), ('Ratgeber', '/de/ratgeber/'), ('FAQ', '/de/#faq'), ('Kontakt', '/de/#kontakt'), ('Zur App', 'https://app.saldwell.com/konto/anmelden.html')],
    'f_legal_links': [('Impressum', '/impressum.html'), ('Datenschutz', '/datenschutz.html')],
    'og_locale': 'de_DE', 'crumb_label': 'Brotkrumen', 'crumb_home': 'Startseite', 'hub_name': 'Ratgeber', 'hub': '/de/ratgeber/',
    'toc': 'Inhalt', 'stand': 'Stand: Dezember 2026', 'read': 'Lesezeit: {n} Min.', 'faq': 'Häufige Fragen', 'sources': 'Quellen',
    'sources_note': 'Alle Links zuletzt geprüft am 4. Dezember 2026.',
    'disclaimer': '<strong>Keine Rechts- oder Steuerberatung.</strong> Dieser Ratgeber ist eine allgemeine Information nach bestem Wissen, Stand Dezember 2026. Gesetze und Schreiben der Finanzverwaltung können sich ändern. Für Ihren Einzelfall fragen Sie bitte Ihre Steuerberatung oder Ihr Finanzamt.',
    'related': 'Weiterlesen', 'read_more': 'Lesen',
    'cta_h': 'Ihre nächste Rechnung. Ganz entspannt.', 'cta_p': 'Im Browser, mit kostenlosem Konto.',
    'cta_btn': 'Kostenlos starten', 'cta_2': 'Preise ansehen', 'pricing': '/de/preise/', 'reader': '/de/e-rechnung-lesen/',
    'author': 'Hüseyin Surhay Yilmaz',
  },
  'en': {
    'home': '/', 'skip': 'Skip to content', 'logo': 'Saldwell home', 'nav_label': 'Main navigation',
    'nav': [('Features', '/#funktionen'), ('E-invoicing', '/#e-rechnung'), ('Pricing', '/#preise'), ('FAQ', '/#faq'), ('Contact', '/#kontakt')],
    'nav_cta': 'Write an invoice for free', 'lang_label': 'Choose language: English', 'flag': 'gb', 'code': 'EN',
    'theme': 'Switch to dark mode', 'head_cta': 'Start for free', 'menu': 'Open menu',
    'claim': 'Invoices under German law and EU standard. Made in Berlin.',
    'f_pages': 'Pages', 'f_legal': 'Legal',
    'f_links': [('Features', '/#funktionen'), ('Pricing', '/#preise'), ('Guide', '/guide/'), ('FAQ', '/#faq'), ('Contact', '/#kontakt'), ('Open the app', 'https://app.saldwell.com/konto/anmelden.html')],
    'f_legal_links': [('Legal notice (German)', '/impressum.html'), ('Privacy policy (German)', '/datenschutz.html')],
    'og_locale': 'en_GB', 'crumb_label': 'Breadcrumb', 'crumb_home': 'Home', 'hub_name': 'Guide', 'hub': '/guide/',
    'toc': 'Contents', 'stand': 'Last updated: December 2026', 'read': 'Reading time: {n} min', 'faq': 'Frequently asked questions', 'sources': 'Sources',
    'sources_note': 'All links last checked on 4 December 2026. Most sources are in German.',
    'disclaimer': '<strong>Not legal or tax advice.</strong> This guide is general information to the best of our knowledge, as of December 2026. Laws and tax authority guidance can change. For your own case, please ask a tax adviser or your tax office.',
    'related': 'Read next', 'read_more': 'Read',
    'cta_h': 'Your next invoice. Totally relaxed.', 'cta_p': 'In your browser, with a free account.',
    'cta_btn': 'Start for free', 'cta_2': 'See pricing', 'pricing': '/pricing/', 'reader': '/e-invoice-viewer/',
    'author': 'Hüseyin Surhay Yilmaz',
  },
  'tr': {
    'home': '/tr/', 'skip': 'İçeriğe geç', 'logo': 'Saldwell ana sayfa', 'nav_label': 'Ana menü',
    'nav': [('Özellikler', '/tr/#funktionen'), ('E-fatura', '/tr/#e-rechnung'), ('Fiyatlar', '/tr/#preise'), ('FAQ', '/tr/#faq'), ('İletişim', '/tr/#kontakt')],
    'nav_cta': 'Ücretsiz fatura oluşturun', 'lang_label': 'Dil seçin: Türkçe', 'flag': 'tr', 'code': 'TR',
    'theme': 'Koyu temayı açın', 'head_cta': 'Ücretsiz başlayın', 'menu': 'Menüyü açın',
    'claim': 'Alman hukuku ve AB standardına uygun faturalar. Berlin’de yapıldı.',
    'f_pages': 'Sayfalar', 'f_legal': 'Yasal',
    'f_links': [('Özellikler', '/tr/#funktionen'), ('Fiyatlar', '/tr/#preise'), ('Rehber', '/tr/rehber/'), ('FAQ', '/tr/#faq'), ('İletişim', '/tr/#kontakt'), ('Uygulamaya gidin', 'https://app.saldwell.com/konto/anmelden.html')],
    'f_legal_links': [('Künye (Almanca)', '/impressum.html'), ('Gizlilik (Almanca)', '/datenschutz.html')],
    'og_locale': 'tr_TR', 'crumb_label': 'Sayfa yolu', 'crumb_home': 'Ana sayfa', 'hub_name': 'Rehber', 'hub': '/tr/rehber/',
    'toc': 'İçindekiler', 'stand': 'Güncelleme: Aralık 2026', 'read': 'Okuma süresi: {n} dk.', 'faq': 'Sık sorulan sorular', 'sources': 'Kaynaklar',
    'sources_note': 'Tüm bağlantılar en son 4 Aralık 2026’da kontrol edildi. Kaynakların çoğu Almancadır.',
    'disclaimer': '<strong>Hukuki veya vergi danışmanlığı değildir.</strong> Bu rehber, Aralık 2026 itibarıyla bildiğimiz kadarıyla genel bilgi verir. Kanunlar ve maliye idaresinin açıklamaları değişebilir. Kendi durumunuz için lütfen vergi danışmanınıza veya vergi dairenize danışın.',
    'related': 'Devamını okuyun', 'read_more': 'Okuyun',
    'cta_h': 'Sıradaki faturanız. Hiç stressiz.', 'cta_p': 'Tarayıcıda, ücretsiz hesapla.',
    'cta_btn': 'Ücretsiz başlayın', 'cta_2': 'Fiyatları görün', 'pricing': '/tr/fiyatlar/', 'reader': '/tr/e-fatura-goruntule/',
    'author': 'Hüseyin Surhay Yilmaz',
  },
}
LANG_NAMES = [('de', 'Deutsch', 'de'), ('en', 'English', 'gb'), ('tr', 'Türkçe', 'tr')]


def url(path: str) -> str:
  """Absolute Adresse: /de/… liegt unter saldwell.de (ohne /de), alles andere unter saldwell.com."""
  if path == '/de/' or path.startswith('/de/'):
    return SITE_DE + path[3:]
  return SITE + path


def esc(s: str) -> str:
  return html.escape(s, quote=True)


def strip_tags(s: str) -> str:
  return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', s))).strip()


def load(path: Path) -> dict:
  raw = path.read_text(encoding='utf-8')
  m = re.match(r'\s*<!--meta\s*(\{.*?\})\s*-->\s*', raw, re.S)
  if not m:
    raise SystemExit(f'{path.name}: meta-Kommentar fehlt')
  meta = json.loads(m.group(1))
  meta['body'] = raw[m.end():].strip()
  meta['file'] = path.name
  return meta


def nbsp(s: str) -> str:
  """Hält Paragrafen-Angaben zusammen (§ 14 Abs. 2), damit sie nicht am Zeilenende zerreißen."""
  s = re.sub(r'(§§?) (?=\d)', '\\1\u00a0', s)
  s = re.sub(r'(\d) (€|%)', '\\1\u00a0\\2', s)
  return re.sub(r'\b(Abs\.|Nr\.|Satz) (?=\d)', '\\1\u00a0', s)


def label_tables(body: str) -> str:
  """Gibt jeder Tabellenzelle data-label mit der Spaltenüberschrift (für die gestapelte Ansicht auf schmalen Displays)."""
  def one(m: re.Match) -> str:
    t = m.group(0)
    head = re.search(r'<thead>(.*?)</thead>', t, re.S)
    if not head:
      return t
    labels = [strip_tags(x) for x in re.findall(r'<th[^>]*>(.*?)</th>', head.group(1), re.S)]
    def row(rm: re.Match) -> str:
      i = -1
      def cell(cm: re.Match) -> str:
        nonlocal i
        i += 1
        attrs = cm.group(2) or ''
        if 'data-label' in attrs or i >= len(labels):
          return cm.group(0)
        return f'<{cm.group(1)}{attrs} data-label="{esc(labels[i])}">'
      return re.sub(r'<(td|th)(\s[^>]*)?>', cell, rm.group(0))
    tbody = re.sub(r'<tbody>.*?</tbody>', lambda b: re.sub(r'<tr[^>]*>.*?</tr>', row, b.group(0), flags=re.S), t, flags=re.S)
    return tbody
  return re.sub(r'<table.*?</table>', one, body, flags=re.S)


def toc(body: str) -> list[tuple[str, str]]:
  return [(i, strip_tags(t)) for i, t in re.findall(r'<h2 id="([^"]+)"[^>]*>(.*?)</h2>', body, re.S)]


def words(s: str) -> int:
  return len(strip_tags(s).split())


def header(lang: str, alts: dict) -> str:
  c = L[lang]
  nav = ''.join(f'<li><a href="{h}">{esc(t)}</a></li>' for t, h in c['nav'])
  langs = []
  for code, name, flag in LANG_NAMES:
    href = url(alts.get(code, L[code]['hub']))
    cur = ' aria-current="true"' if code == lang else ''
    langs.append(f'<li><a href="{href}" hreflang="{code}" lang="{code}"{cur}><img src="/assets/img/flag-{flag}.svg" alt="" width="20" height="14">{name}</a></li>')
  return f'''  <header class="site-header" data-header>
    <div class="wrap header-inner">
      <a href="{c['home']}" class="logo" aria-label="{esc(c['logo'])}">
        <img src="/assets/img/logo-mark.svg" alt="" width="28" height="28">
        <span>Saldwell</span>
      </a>
      <nav class="main-nav" id="main-nav" aria-label="{esc(c['nav_label'])}" data-nav>
        <ul>
          {nav}
          <li class="nav-cta"><a class="btn btn-primary" href="https://app.saldwell.com/konto/registrieren.html">{esc(c['nav_cta'])}</a></li>
        </ul>
      </nav>
      <div class="header-actions">
        <details class="lang" data-lang>
          <summary aria-label="{esc(c['lang_label'])}"><img src="/assets/img/flag-{c['flag']}.svg" alt="" width="20" height="14"><span class="lang-code">{c['code']}</span></summary>
          <ul class="lang-menu">
            {''.join(langs)}
          </ul>
        </details>
        <button class="icon-btn" type="button" data-theme-toggle aria-label="{esc(c['theme'])}">
          <svg class="i-moon" viewBox="0 0 24 24" width="18" height="18" stroke-width="1.75" aria-hidden="true"><path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/></svg>
          <svg class="i-sun" viewBox="0 0 24 24" width="18" height="18" stroke-width="1.75" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>
        </button>
        <a class="btn btn-primary btn-sm header-cta" href="https://app.saldwell.com/konto/registrieren.html">{esc(c['head_cta'])}</a>
        <button class="icon-btn menu-btn" type="button" aria-expanded="false" aria-controls="main-nav" data-menu-toggle aria-label="{esc(c['menu'])}">
          <svg viewBox="0 0 24 24" width="20" height="20" stroke-width="1.75" aria-hidden="true"><path class="i-bars" d="M4 5h16M4 12h16M4 19h16"/><path class="i-x" d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </div>
    </div>
  </header>'''


def footer(lang: str, path: str) -> str:
  c = L[lang]
  def li(t, h):
    cur = ' aria-current="page"' if h == path else ''
    return f'<li><a href="{h}"{cur}>{esc(t)}</a></li>'
  pages = ''.join(li(t, h) for t, h in c['f_links'])
  legal = ''.join(li(t, h) for t, h in c['f_legal_links'])
  return f'''  <footer class="site-footer">
    <div class="wrap footer-grid">
      <div>
        <a href="{c['home']}" class="logo" aria-label="{esc(c['logo'])}">
          <img src="/assets/img/logo-mark.svg" alt="" width="24" height="24">
          <span>Saldwell</span>
        </a>
        <p class="footer-claim">{esc(c['claim'])}</p>
      </div>
      <nav aria-label="{esc(c['f_pages'])}">
        <ul>
          {pages}
        </ul>
      </nav>
      <nav aria-label="{esc(c['f_legal'])}">
        <ul>
          {legal}
          <li><a href="mailto:kontakt@saldwell.com">kontakt@saldwell.com</a></li>
        </ul>
      </nav>
    </div>
    <div class="wrap footer-bottom">
      <p>© <span data-year>2026</span> Hüseyin Surhay Yilmaz - Surhay</p>
    </div>
  </footer>'''


def jsonld(data) -> str:
  s = json.dumps(data, ensure_ascii=False, separators=(', ', ': '))
  return s.replace('</', '<\\/')


def page(m: dict, body_main: str, ld: list) -> str:
  lang = m['lang']
  c = L[lang]
  alts = m.get('alt', {lang: m['path']})
  links = [f'<link rel="canonical" href="{url(m["path"])}">']
  for code in ('de', 'en', 'tr'):
    if code in alts:
      links.append(f'<link rel="alternate" hreflang="{code}" href="{url(alts[code])}">')
  xdef = alts.get('en', alts.get(lang))
  links.append(f'<link rel="alternate" hreflang="x-default" href="{url(xdef)}">')
  link_html = '\n  '.join(links)
  return f'''<!doctype html>
<html lang="{lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{esc(m['title'])}</title>
  <meta name="description" content="{esc(m['description'])}">
  <meta name="robots" content="index, follow">
  {link_html}
  <meta name="theme-color" content="#0F6E63">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">
  <meta property="og:type" content="{'article' if m['type'] == 'article' else 'website'}">
  <meta property="og:locale" content="{c['og_locale']}">
  <meta property="og:site_name" content="Saldwell">
  <meta property="og:title" content="{esc(m.get('og_title', m['h1']))}">
  <meta property="og:description" content="{esc(m['description'])}">
  <meta property="og:url" content="{url(m['path'])}">
  <meta property="og:image" content="{SITE}/assets/img/og.png">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="preload" href="/assets/fonts/schibsted-grotesk-var.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/assets/fonts/inter-var.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/css/tokens.css?v=12">
  <link rel="stylesheet" href="/css/site.css?v=29">
  <link rel="stylesheet" href="/css/pages/ratgeber.css?v={CSS_V}">
  <script src="/js/theme.js?v=11"></script>
  <script src="/js/site.js?v=19" defer></script>
  <script type="application/ld+json">{jsonld(ld)}</script>
</head>
<body>
  <a class="skip-link" href="#main">{esc(c['skip'])}</a>

{header(lang, alts)}

{body_main}

{footer(lang, m['path'])}
</body>
</html>
'''


def crumbs(lang: str, items: list[tuple[str, str]]) -> tuple[str, dict]:
  c = L[lang]
  lis = []
  for i, (name, href) in enumerate(items):
    if i == len(items) - 1:
      lis.append(f'<li><span aria-current="page">{esc(name)}</span></li>')
    else:
      lis.append(f'<li><a href="{href}">{esc(name)}</a></li>')
  nav = f'<nav class="crumbs" aria-label="{esc(c["crumb_label"])}"><ol>{"".join(lis)}</ol></nav>'
  ld = {'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [
    {'@type': 'ListItem', 'position': i + 1, 'name': n, 'item': url(h)} for i, (n, h) in enumerate(items)]}
  return nav, ld


ARROW = '<svg class="arr" viewBox="0 0 24 24" width="18" height="18" stroke-width="1.75" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>'


def cards(lang: str, items: list[dict], heading_tag: str = 'h2') -> str:
  c = L[lang]
  out = []
  for a in items:
    out.append(f'''<li class="g-card">
          <p class="g-card-kicker">{esc(a['kicker'])}</p>
          <{heading_tag} class="g-card-title"><a href="{a['path']}">{esc(a['card_title'])}</a></{heading_tag}>
          <p class="g-card-text">{esc(a['teaser'])}</p>
          <span class="g-card-more" aria-hidden="true">{esc(c['read_more'])} {ARROW}</span>
        </li>''')
  return '<ul class="g-cards">\n        ' + '\n        '.join(out) + '\n      </ul>'


APP_REG = 'https://app.saldwell.com/konto/registrieren.html?lang={lang}'


def cta(lang: str) -> str:
  c = L[lang]
  # Abschluss wie auf Startseite, Preise und Wechseln: grüne Leiste über die volle Breite, zwei Knöpfe
  return f'''<section class="closing g-cta" aria-labelledby="cta-h">
      <div class="wrap closing-inner">
        <h2 id="cta-h">{esc(c['cta_h']).replace('-', '\u2011')}</h2>
        <div class="closing-actions">
          <a class="btn btn-light btn-lg" href="{APP_REG.format(lang=lang)}">{esc(c['cta_btn'])} {ARROW}</a>
          <a class="btn btn-ghost-light btn-lg" href="{c['pricing']}">{esc(c['cta_2'])}</a>
        </div>
      </div>
    </section>'''


def next_step(m: dict) -> str:
  """Themenbezogener nächster Schritt am Artikelende. Meta: "next": {"to": "reader" oder "app", "label": "..."}."""
  n = m.get('next')
  if not n:
    return ''
  lang = m['lang']
  if n['to'] == 'reader':
    href = L[lang]['reader']
  elif n['to'] == 'app':
    href = APP_REG.format(lang=lang)
  else:
    raise SystemExit(f'{m["file"]}: unbekanntes Ziel in next: {n["to"]}')
  return f'''
            <p class="g-next"><a class="btn btn-primary" href="{esc(href)}">{esc(n['label'])} {ARROW}</a></p>'''


def publisher() -> dict:
  return {'@type': 'Organization', 'name': 'Saldwell', 'url': SITE + '/', 'logo': {'@type': 'ImageObject', 'url': SITE + '/assets/img/apple-touch-icon.png'}}


def build_article(m: dict, by_slug: dict) -> str:
  lang = m['lang']
  c = L[lang]
  body = nbsp(label_tables(m['body']))
  t = toc(body)
  faq = m.get('faq', [])
  sources = m.get('sources', [])
  n_words = words(body) + sum(words(q) + words(a) for q, a in faq)
  minutes = max(2, round(n_words / 200))
  nav, crumb_ld = crumbs(lang, [(c['crumb_home'], c['home']), (c['hub_name'], c['hub']), (m['crumb'], m['path'])])
  toc_items = [(i, n) for i, n in t]
  if faq:
    toc_items.append(('faq', c['faq']))
  toc_html = ''.join(f'<li><a href="#{i}">{esc(n)}</a></li>' for i, n in toc_items)
  faq_html = ''
  if faq:
    det = ''.join(f'<details><summary>{esc(q)}</summary><p>{a}</p></details>' for q, a in faq)
    faq_html = f'''<section class="g-faq" aria-labelledby="faq">
          <h2 id="faq">{esc(c['faq'])}</h2>
          <div class="faq">{det}</div>
        </section>'''
  src = ''.join(f'<li><a href="{esc(u)}" rel="noopener">{esc(lbl)}</a></li>' for lbl, u in sources)
  related = [by_slug[s] for s in m.get('related', []) if s in by_slug]
  rel_html = ''
  if related:
    rel_html = f'''<section class="g-related" aria-labelledby="rel-h">
        <h2 id="rel-h">{esc(c['related'])}</h2>
        {cards(lang, related, 'h3')}
      </section>'''
  main = f'''  <main id="main" class="guide">
    <div class="wrap">
      {nav}
      <article class="g-article">
        <header class="g-head">
          <h1>{m['h1']}</h1>
          <p class="lead">{m['lead']}</p>
          <p class="g-meta"><span>{esc(c['stand'])}</span></p>
        </header>
        <div class="g-layout">
          <nav class="toc" aria-labelledby="toc-h">
            <h2 id="toc-h" class="toc-title">{esc(c['toc'])}</h2>
            <ol>{toc_html}</ol>
          </nav>
          <div class="prose g-short">
{body}{next_step(m)}
            {faq_html}
            <details class="g-sources" id="quellen">
              <summary>{esc(c['sources'])}</summary>
              <ol>{src}</ol>
              <p class="hint">{esc(c['sources_note'])}</p>
            </details>
            <p class="g-disclaimer">{c['disclaimer']}</p>
          </div>
        </div>
      </article>
      {rel_html}
    </div>
    {cta(lang)}
  </main>'''
  ld = [{
    '@context': 'https://schema.org', '@type': 'Article', 'headline': strip_tags(m['h1']), 'description': m['description'],
    'inLanguage': lang, 'datePublished': PUBLISHED, 'dateModified': DATE, 'url': url(m['path']),
    'mainEntityOfPage': {'@type': 'WebPage', '@id': url(m['path'])}, 'image': SITE + '/assets/img/og.png',
    'author': {'@type': 'Person', 'name': c['author'], 'url': SITE + '/impressum.html'}, 'publisher': publisher(),
  }, crumb_ld]
  if faq:
    ld.append({'@context': 'https://schema.org', '@type': 'FAQPage', 'mainEntity': [
      {'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': strip_tags(a)}} for q, a in faq]})
  return page(m, nbsp(main), ld)


def build_hub(m: dict, articles: list[dict]) -> str:
  lang = m['lang']
  c = L[lang]
  nav, crumb_ld = crumbs(lang, [(c['crumb_home'], c['home']), (c['hub_name'], c['hub'])])
  body = nbsp(label_tables(m['body']))
  main = f'''  <main id="main" class="guide">
    <div class="wrap">
      {nav}
      <header class="g-head g-hub-head">
        <h1>{m['h1']}</h1>
        <p class="lead">{m['lead']}</p>
        <p class="g-meta"><span>{esc(c['stand'])}</span></p>
      </header>
      <section aria-label="{esc(m['cards_label'])}">
      {cards(lang, articles)}
      </section>
      <div class="g-hub-more prose">
        <p class="g-disclaimer">{c['disclaimer']}</p>
      </div>
    </div>
    {cta(lang)}
  </main>'''
  ld = [{
    '@context': 'https://schema.org', '@type': 'CollectionPage', 'name': strip_tags(m['h1']), 'description': m['description'],
    'inLanguage': lang, 'url': url(m['path']), 'dateModified': DATE, 'publisher': publisher(),
    'mainEntity': {'@type': 'ItemList', 'itemListElement': [
      {'@type': 'ListItem', 'position': i + 1, 'url': url(a['path']), 'name': a['card_title']} for i, a in enumerate(articles)]},
  }, crumb_ld]
  return page(m, nbsp(main), ld)


def main() -> None:
  metas = [load(p) for p in sorted(CONTENT.glob('*.html'))]
  for m in metas:
    for k in ('title', 'description'):
      if re.search(r'[–—]| - ', m[k]):
        raise SystemExit(f'{m["file"]}: Gedankenstrich in {k}')
  by_slug = {(m['lang'], m['slug']): m for m in metas}
  written = []
  for m in metas:
    lang = m['lang']
    same = {s: a for (l, s), a in by_slug.items() if l == lang and a['type'] == 'article'}
    if m['type'] == 'hub':
      order = [same[s] for s in m['order'] if s in same]
      out = build_hub(m, order)
    else:
      out = build_article(m, same)
    if re.search(r'[–—]', out):
      bad = re.findall(r'.{0,40}[–—].{0,40}', out)
      raise SystemExit(f'{m["file"]}: Gedankenstrich gefunden: {bad[:3]}')
    target = ROOT / m['path'].strip('/') / 'index.html'
    target.parent.mkdir(parents=True, exist_ok=True)
    out = with_lang(out, lang)
    target.write_text(out, encoding='utf-8')
    written.append((m['path'], len(out)))
  for p, n in written:
    print(f'{p:48} {n:7} Bytes')


if __name__ == '__main__':
  main()
