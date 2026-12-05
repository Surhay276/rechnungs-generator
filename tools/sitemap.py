#!/usr/bin/env python3
"""Schreibt sitemap.xml aus den Köpfen der Seiten.

Für jede Seite zählt nur, was im HTML steht: die URL ist der canonical, die Sprachgruppe kommt aus den
<link rel="alternate" hreflang> der Seite (de = saldwell.de, en = saldwell.com, tr = saldwell.com/tr/, dazu x-default).
Seiten mit noindex, ohne canonical und interne Ordner bleiben draußen. Einsprachige Seiten bekommen keine hreflang-Gruppe.
Nach neuen oder übersetzten Seiten (z. B. tools/ratgeber/build.py) erneut ausführen:

    python3 tools/sitemap.py
"""
from __future__ import annotations

import datetime
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SKIP = ("intern/", "tools/", "design/", "app/docs/", ".git/")
ORDER = {"de": 0, "en": 1, "tr": 2, "x-default": 3}


def head_of(path: pathlib.Path) -> str:
    html = path.read_text(encoding="utf-8", errors="replace")
    end = html.find("</head>")
    return html[: end if end >= 0 else len(html)]


def pages() -> list[tuple[str, list[tuple[str, str]], str]]:
    out = {}
    for f in sorted(ROOT.rglob("*.html")):
        rel = f.relative_to(ROOT).as_posix()
        if rel.startswith(SKIP) or rel.endswith("404.html"):
            continue
        head = head_of(f)
        robots = re.search(r'<meta name="robots" content="([^"]+)"', head)
        if robots and "noindex" in robots.group(1):
            continue
        canon = re.search(r'<link rel="canonical" href="([^"]+)"', head)
        if not canon:
            continue
        loc = canon.group(1)
        alts = re.findall(r'<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"', head)
        langs = {h for h, _ in alts if h != "x-default"}
        if len(langs) < 2:
            alts = []
        else:
            if loc not in {u for _, u in alts}:
                print(f"{rel}: canonical {loc} fehlt in der eigenen hreflang-Gruppe", file=sys.stderr)
            alts = sorted(alts, key=lambda a: ORDER.get(a[0], 9))
        # Sortierschlüssel: Gruppe (x-default oder eigene URL), dann Sprache
        group = dict(alts).get("x-default", loc)
        out[loc] = (loc, alts, group)
    return list(out.values())


def main() -> int:
    today = datetime.date.today().isoformat()
    items = pages()
    # Startseiten zuerst, dann App, dann die übrigen Gruppen alphabetisch
    def key(it):
        loc, alts, group = it
        first = 0 if group == "https://saldwell.com/" else 1 if group == "https://saldwell.com/app/" else 2
        lang = next((ORDER[h] for h, u in alts if u == loc and h != "x-default"), 0)
        return (first, group, lang, loc)
    lines = ['<?xml version="1.0" encoding="UTF-8"?>',
             '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">']
    for loc, alts, _ in sorted(items, key=key):
        if alts:
            links = "".join(f'<xhtml:link rel="alternate" hreflang="{h}" href="{u}"/>' for h, u in alts)
            lines.append(f"  <url><loc>{loc}</loc><lastmod>{today}</lastmod>\n    {links}</url>")
        else:
            lines.append(f"  <url><loc>{loc}</loc><lastmod>{today}</lastmod></url>")
    lines.append("</urlset>")
    (ROOT / "sitemap.xml").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"sitemap.xml: {len(items)} URLs")
    return 0


if __name__ == "__main__":
    sys.exit(main())
