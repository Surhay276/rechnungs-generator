"""Links in die Konto-App (app.saldwell.com/konto/...) mit Sprache der Seite.

Vertrag mit dem App-Team: Jeder Link auf https://app.saldwell.com/konto/... trägt ?lang=de|en|tr
(Sprache der Seite), optional &plan=free|plus|pro (Preisseite) und &von=... .
Die Generatoren (subpages.py, i18n.py, ratgeber/build.py, waitlist_pages.py, pricing_compare.py) rufen
with_lang() auf ihr fertiges HTML auf; js/site.js ergänzt im Browser nur noch, was trotzdem fehlt.
"""
from __future__ import annotations

import html as _html
import re
from urllib.parse import parse_qsl, quote

APP = "https://app.saldwell.com/konto/"
LANGS = ("de", "en", "tr")
LOGIN = {"de": "Anmelden", "en": "Log in", "tr": "Giriş yap"}

_HREF = re.compile(r'href="(https://app\.saldwell\.com/konto/[^"?#]*)(\?[^"#]*)?(#[^"]*)?"')


def app_url(page: str, lang: str, **params: str) -> str:
    """Adresse in die Konto-App, fertig für ein href-Attribut (&amp; als Trenner)."""
    q = [("lang", lang)] + [(k, v) for k, v in params.items() if v]
    return APP + page + "?" + "&amp;".join(f"{k}={quote(v, safe='')}" for k, v in q)


def with_lang(html: str, lang: str) -> str:
    """Setzt lang=<lang> in allen href-Links auf die Konto-App (vorhandene lang-Werte werden ersetzt)."""
    if lang not in LANGS:
        return html

    def fix(m: re.Match) -> str:
        base, query, frag = m.group(1), m.group(2) or "", m.group(3) or ""
        pairs = [(k, v) for k, v in parse_qsl(_html.unescape(query[1:]), keep_blank_values=True) if k != "lang"]
        q = [("lang", lang)] + pairs
        return 'href="' + base + "?" + "&amp;".join(f"{k}={quote(v, safe='')}" for k, v in q) + frag + '"'

    return _HREF.sub(fix, html)
