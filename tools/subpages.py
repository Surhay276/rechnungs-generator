#!/usr/bin/env python3
"""Gleicht Navigation, Footer und Cache-Versionen aller Unterseiten an.

Von den Startseiten (index.html, de/index.html, tr/index.html) gleicht es nur den Footer an; deren Navigation
pflegt man in de/index.html (EN/TR per tools/i18n.py).
Nach tools/ratgeber/build.py und tools/waitlist_pages.py immer erneut ausführen:

    python3 tools/subpages.py

Der Sprachumschalter jeder Seite bleibt, wie er ist (er verlinkt seitenbezogen).
"""
from __future__ import annotations

import pathlib
import re
import sys

from applinks import LOGIN, app_url, with_lang

ROOT = pathlib.Path(__file__).resolve().parent.parent

# Aktuelle Versionen der gemeinsamen Dateien (wie auf de/index.html)
VERSIONS = {"tokens.css": None, "site.css": None, "theme.js": None, "site.js": None}

SUBPAGE_DIRS = [
    "de/preise", "de/wechseln", "de/ratgeber", "de/warteliste", "de/e-rechnung-lesen",
    "pricing", "switch", "guide", "waitlist", "e-invoice-viewer",
    "tr/fiyatlar", "tr/gecis", "tr/rehber", "tr/bekleme-listesi", "tr/e-fatura-goruntule",
    "about", "contact", "terms", "imprint", "privacy", "withdrawal", "dpa", "toms",
    "tr/hakkimizda", "tr/iletisim", "tr/kullanim-kosullari", "tr/kunye", "tr/gizlilik", "tr/cayma-hakki",
    "tr/veri-isleme-sozlesmesi", "tr/teknik-tedbirler",
    "design",
]

# Kündigungsbutton (§ 312k BGB) und Widerrufsbutton (§ 356a BGB) der Konto-App, im Footer jeder Seite
KUENDIGEN = "https://app.saldwell.com/konto/kuendigen.html"
WIDERRUFEN = "https://app.saldwell.com/konto/widerrufen.html"

# Einzelne Seiten außerhalb der Unterordner (deutsche Rechtsseiten, Über uns, 404 je Sprache)
# 404: /404.html Englisch, /de/404.html Deutsch, /tr/404.html Türkisch (Auswahl per /404.php)
ROOT_PAGES = ["impressum.html", "datenschutz.html", "nutzungsbedingungen.html", "widerrufsbelehrung.html", "avv.html", "toms.html", "ueber-uns.html", "kontakt.html", "404.html", "de/404.html", "tr/404.html"]

NAV = {
    "de": {
        "home": "/de/",
        "items": [("/de/preise/", "Preise"), ("/de/e-rechnung-lesen/", "E-Rechnung prüfen"),
                  ("/de/ratgeber/", "Ratgeber"), ("/de/wechseln/", "Wechseln"), ("/de/#kontakt", "Kontakt")],
        "wait": ("/de/warteliste/", "Warteliste"),
        "cta": "Kostenlos Rechnung schreiben",
        "claim": "Rechnungen in 5 Minuten. Gemacht in Berlin.",
        "pages_label": "Produkt", "info_label": "Info", "legal_label": "Rechtliches", "home_label": "Saldwell Startseite",
        "pages": [(app_url("registrieren.html", "de"), "Kostenlos starten"), (app_url("anmelden.html", "de"), LOGIN["de"]), ("/de/preise/", "Preise"), ("/de/e-rechnung-lesen/", "E-Rechnung prüfen"),
                  ("/de/wechseln/", "Wechseln"), ("/de/warteliste/", "Warteliste")],
        "info": [("/de/ratgeber/", "Ratgeber"), ("/ueber-uns.html", "Über uns"), ("/kontakt.html", "Kontakt")],
        "legal": [("/impressum.html", "Impressum"), ("/datenschutz.html", "Datenschutz"),
                  ("/nutzungsbedingungen.html", "Nutzungsbedingungen"), ("/avv.html", "AVV"), ("/widerrufsbelehrung.html", "Widerrufsbelehrung"),
                  (KUENDIGEN, "Verträge hier kündigen"), (WIDERRUFEN, "Vertrag widerrufen")],
    },
    "en": {
        "home": "/",
        "items": [("/pricing/", "Pricing"), ("/e-invoice-viewer/", "Check e-invoice"),
                  ("/guide/", "Guide"), ("/switch/", "Switch"), ("/#kontakt", "Contact")],
        "wait": ("/waitlist/", "Waitlist"),
        "cta": "Write an invoice for free",
        "claim": "Invoices in 5 minutes. Made in Berlin.",
        "pages_label": "Product", "info_label": "Info", "legal_label": "Legal", "home_label": "Saldwell home",
        "pages": [(app_url("registrieren.html", "en"), "Start for free"), (app_url("anmelden.html", "en"), LOGIN["en"]), ("/pricing/", "Pricing"), ("/e-invoice-viewer/", "Check e-invoice"),
                  ("/switch/", "Switch"), ("/waitlist/", "Waitlist")],
        "info": [("/guide/", "Guide"), ("/about/", "About us"), ("/contact/", "Contact")],
        "legal": [("/imprint/", "Legal notice"), ("/privacy/", "Privacy policy"),
                  ("/terms/", "Terms of use"), ("/dpa/", "Data processing agreement"), ("/withdrawal/", "Right of withdrawal"),
                  (KUENDIGEN, "Terminate contracts here"), (WIDERRUFEN, "Withdraw from contract")],
    },
    "tr": {
        "home": "/tr/",
        "items": [("/tr/fiyatlar/", "Fiyatlar"), ("/tr/e-fatura-goruntule/", "E-fatura kontrol"),
                  ("/tr/rehber/", "Rehber"), ("/tr/gecis/", "Geçiş"), ("/tr/#kontakt", "İletişim")],
        "wait": ("/tr/bekleme-listesi/", "Bekleme listesi"),
        "cta": "Ücretsiz fatura oluşturun",
        "claim": "5 dakikada fatura. Berlin’de yapıldı.",
        "pages_label": "Ürün", "info_label": "Bilgi", "legal_label": "Yasal", "home_label": "Saldwell ana sayfa",
        "pages": [(app_url("registrieren.html", "tr"), "Ücretsiz başlayın"), (app_url("anmelden.html", "tr"), LOGIN["tr"]), ("/tr/fiyatlar/", "Fiyatlar"), ("/tr/e-fatura-goruntule/", "E-fatura kontrol"),
                  ("/tr/gecis/", "Geçiş"), ("/tr/bekleme-listesi/", "Bekleme listesi")],
        "info": [("/tr/rehber/", "Rehber"), ("/tr/hakkimizda/", "Hakkımızda"), ("/tr/iletisim/", "İletişim")],
        "legal": [("/tr/kunye/", "Künye"), ("/tr/gizlilik/", "Gizlilik"),
                  ("/tr/kullanim-kosullari/", "Kullanım koşulları"), ("/tr/veri-isleme-sozlesmesi/", "Veri işleme sözleşmesi"), ("/tr/cayma-hakki/", "Cayma hakkı"),
                  (KUENDIGEN, "Sözleşmeleri buradan feshedin"), (WIDERRUFEN, "Sözleşmeden cayma")],
    },
}


def page_url(path: pathlib.Path) -> str:
    rel = path.relative_to(ROOT).as_posix()
    return "/" + rel[: -len("index.html")] if rel.endswith("index.html") else "/" + rel


def current(url: str, href: str) -> str:
    if href.startswith("https://") or "#" in href or href in ("/", "/de/", "/tr/"):
        return ""
    return ' aria-current="page"' if url.startswith(href) else ""


def nav_ul(lang: str, url: str) -> str:
    n = NAV[lang]
    items = "\n".join(f'          <li><a href="{h}"{current(url, h)}>{t}</a></li>' for h, t in n["items"])
    wh, wt = n["wait"]
    return (f"<ul>\n{items}\n"
            f'          <li class="nav-login"><a href="{app_url("anmelden.html", lang)}">{LOGIN[lang]}</a></li>\n'
            f'          <li class="nav-wait"><a class="btn btn-ghost btn-sm" href="{wh}"{current(url, wh)}>{wt}</a></li>\n'
            f'          <li class="nav-cta"><a class="btn btn-primary" href="{app_url("registrieren.html", lang)}">{n["cta"]}</a></li>\n'
            "        </ul>")


LANGS = {
    "de": {"label": "Sprache", "city": "Berlin"},
    "en": {"label": "Language", "city": "Berlin, Germany"},
    "tr": {"label": "Dil", "city": "Berlin, Almanya"},
}


LANG_HOME = [("de", "https://saldwell.de/", "Deutsch"), ("en", "https://saldwell.com/", "English"), ("tr", "https://saldwell.com/tr/", "Türkçe")]


def alternates(html: str) -> dict[str, str]:
    """hreflang-Adressen der Seite (de/en/tr) aus den <link rel="alternate">-Tags im Kopf."""
    alt = {}
    for tag in re.findall(r'<link\b[^>]*\brel="alternate"[^>]*>', html):
        c = re.search(r'\bhreflang="([a-z]{2})"', tag)
        h = re.search(r'\bhref="([^"]+)"', tag)
        if c and h and c.group(1) in NAV:
            alt[c.group(1)] = h.group(1)
    return alt


def lang_links(lang: str, alt: dict[str, str] | None = None) -> str:
    # Wie der Sprachumschalter im Kopf: gleiche Seite in der anderen Sprache (absolute hreflang-Adressen,
    # denn auf saldwell.de zeigt "/" Deutsch). Ohne Gegenstück (404, Design) die jeweilige Startseite.
    alt = alt or {}
    return "".join(
        f'<li><a href="{alt.get(c, h)}" hreflang="{c}" lang="{c}"{" aria-current=\"true\"" if c == lang else ""}>{t}</a></li>'
        for c, h, t in LANG_HOME)


def footer(lang: str, url: str = "", alt: dict[str, str] | None = None) -> str:
    """Footer nach Untitled-UI-Muster: Marke mit kurzem Satz, drei Spalten mit Überschrift, ganz unten die Signatur."""
    n = NAV[lang]

    def col(label: str, links: list[tuple[str, str]]) -> str:
        # Aktuelle Seite wie im Kopf mit aria-current="page" markieren
        items = "\n".join(f'          <li><a href="{h}"{current(url, h)}>{t}</a></li>' for h, t in links)
        return (f'      <nav class="footer-col" aria-label="{label}">\n        <p class="footer-h">{label}</p>\n'
                f'        <ul>\n{items}\n        </ul>\n      </nav>')

    return f'''<footer class="site-footer">
    <div class="wrap footer-grid">
      <div class="footer-brand">
        <a href="{n["home"]}" class="logo" aria-label="{n["home_label"]}">
          <img src="/assets/img/logo-mark.svg" alt="" width="24" height="24">
          <span>Saldwell</span>
        </a>
        <p class="footer-claim">{n["claim"]}</p>
        <p class="footer-contact"><a href="mailto:kontakt@saldwell.com">kontakt@saldwell.com</a></p>
      </div>
{col(n["pages_label"], n["pages"])}
{col(n["info_label"], n["info"])}
{col(n["legal_label"], n["legal"])}
    </div>
    <div class="wrap footer-bottom">
      <p>© <span data-year>2026</span> Hüseyin Surhay Yilmaz - Surhay, {LANGS[lang]["city"]}</p>
      <ul class="footer-lang" aria-label="{LANGS[lang]["label"]}">{lang_links(lang, alt)}</ul>
    </div>
    <p class="wrap footer-by" lang="en">by SurhayDesign</p>
  </footer>'''


def login_links(html: str, lang: str) -> str:
    """Dezenter Anmelden-Link: im Kopf neben dem Haupt-Knopf (Desktop) und im Menü (Handy)."""
    href = app_url("anmelden.html", lang)
    html = re.sub(r'\n[ \t]*<a class="header-login"[^>]*>[^<]*</a>', "", html)
    html = re.sub(r'(\n([ \t]*)<a class="btn btn-primary btn-sm header-cta")',
                  lambda m: f'\n{m.group(2)}<a class="header-login" href="{href}">{LOGIN[lang]}</a>{m.group(1)}', html, count=1)
    html = re.sub(r'\n[ \t]*<li class="nav-login">.*?</li>', "", html)
    html = re.sub(r'(\n([ \t]*)<li class="nav-wait">)',
                  lambda m: f'\n{m.group(2)}<li class="nav-login"><a href="{href}">{LOGIN[lang]}</a></li>{m.group(1)}', html, count=1)
    return html


def main() -> int:
    home = (ROOT / "de/index.html").read_text(encoding="utf-8")
    for name in VERSIONS:
        m = re.search(re.escape(name) + r"\?v=(\d+)", home)
        if not m:
            print(f"Version von {name} nicht gefunden", file=sys.stderr)
            return 1
        VERSIONS[name] = m.group(1)

    changed = 0
    files = []
    for d in SUBPAGE_DIRS:
        base = ROOT / d
        if base.exists():
            files += sorted(base.rglob("index.html"))
    files += [ROOT / f for f in ROOT_PAGES if (ROOT / f).exists()]
    homes = {ROOT / "index.html", ROOT / "de/index.html", ROOT / "tr/index.html"}
    files += sorted(homes)
    for f in files:
        html = f.read_text(encoding="utf-8")
        m = re.search(r'<html[^>]*\blang="([a-z]{2})', html)
        lang = m.group(1) if m and m.group(1) in NAV else "de"
        url = page_url(f)
        new = html.replace("https://saldwell.de/", "https://saldwell.de/")  # deutsche Seiten laufen unter saldwell.de
        for name, v in VERSIONS.items():
            new = re.sub(r'(/(?:css|js)/' + re.escape(name) + r')\?v=\d+', rf"\1?v={v}", new)
        # Skip-Link springt immer zum Inhalt der eigenen Seite, nie auf die Startseite
        new = re.sub(r'(<a class="skip-link" href=")[^"#]*(#main")', r"\1\2", new)
        if f in homes:  # Startseiten: Kopf pflegt de/index.html, hier nur der Footer
            new = re.sub(r'<footer class="site-footer">.*?</footer>', lambda _: footer(lang, url, alternates(html)), html, count=1, flags=re.S)
            new = with_lang(login_links(new, lang), lang)
            if new != html:
                f.write_text(new, encoding="utf-8")
                changed += 1
            continue
        new = re.sub(r'(<nav class="main-nav"[^>]*>\s*)<ul>.*?</ul>', lambda mm: mm.group(1) + nav_ul(lang, url),
                     new, count=1, flags=re.S)
        new = re.sub(r'<footer class="site-footer">.*?</footer>', lambda _: footer(lang, url, alternates(html)), new, count=1, flags=re.S)
        new = with_lang(login_links(new, lang), lang)
        if new != html:
            f.write_text(new, encoding="utf-8")
            changed += 1
    # Die Knopf-Seiten der Warteliste rendert PHP, dort nur die Versionen angleichen
    lib = ROOT / "lib/waitlist.php"
    if lib.exists():
        src = lib.read_text(encoding="utf-8")
        new = src
        for name, v in VERSIONS.items():
            new = re.sub(r'(/(?:css|js)/' + re.escape(name) + r')\?v=\d+', rf"\1?v={v}", new)
        if new != src:
            lib.write_text(new, encoding="utf-8")
            changed += 1
    print(f"{len(files)} Unterseiten geprüft, {changed} aktualisiert")
    return 0


if __name__ == "__main__":
    sys.exit(main())
