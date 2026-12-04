#!/usr/bin/env python3
"""Detaillierter Plan-Vergleich auf den Preisseiten (DE/EN/TR).

Schreibt den Abschnitt zwischen <!-- compare:start --> und <!-- compare:end --> in
de/preise/index.html, pricing/index.html und tr/fiyatlar/index.html (vor dem FAQ).
Breite Bildschirme: eine Tabelle mit drei Spalten. Schmale: pro Plan gestapelt.
Preise nach Surhays Regel (Centpreise auf ,99). Plus und Pro sind als "bald" markiert,
weil es sie noch nicht gibt. Nach Änderungen: python3 tools/pricing_compare.py
"""
import html
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
FILES = {"de": "de/preise/index.html", "en": "pricing/index.html", "tr": "tr/fiyatlar/index.html"}
START, END = "<!-- compare:start -->", "<!-- compare:end -->"

# Preise: (Normalpreis, Gründerpreis) pro Monat, Jahressumme Gründerpreis
PRICE = {
    "plus": {"yearly": ("5.99", "2.99"), "monthly": ("8.99", "3.99"), "year_total": "35.99"},
    "pro": {"yearly": ("11.99", "3.99"), "monthly": ("17.99", "4.99"), "year_total": "47.99"},
}

T = {
    "de": {
        "h": "Alle Funktionen im Vergleich",
        "lead": "Free kannst du heute nutzen. Plus und Pro starten bald.",
        "legend": "Abrechnung wählen", "monthly": "Monatlich", "yearly": "Jährlich", "save": "2 Monate gratis",
        "caption": "Funktionen von Free, Plus und Pro im Vergleich",
        "feature": "Funktion",
        "free_for": "Zum Ausprobieren und für wenige Rechnungen.",
        "plus_for": "Für Selbstständige, die Zeit sparen wollen.",
        "pro_for": "Für Teams und mehrere Firmen.",
        "pick": "Unsere Empfehlung", "soon": "bald",
        "free_note": "Für immer. Ohne Anmeldung.",
        "per": "/ Monat", "normal": "Normalpreis", "founder": "Gründerpreis",
        "y_note": "Gründerpreis: {t} im Jahr", "m_note": "Gründerpreis. Monatlich kündbar.",
        "free_btn": "Kostenlos starten", "wait_btn": "Auf die Warteliste",
        "wait": "/de/warteliste/",
        "yes": "Enthalten", "no": "Nicht enthalten",
        "unlimited": "Unbegrenzt", "device": "Auf deinem Gerät", "online": "Gerät und online",
        "one": "1", "three": "Bis zu 3", "mail_help": "Per E-Mail", "personal": "Persönlich",
        "groups": [
            ("Rechnungen schreiben", [
                ("Rechnungen", "unlimited", "unlimited", "unlimited"),
                ("E-Rechnung (XRechnung, ZUGFeRD) und PDF", 1, 1, 1),
                ("Prüfung aller Pflichtangaben vor dem Versand", 1, 1, 1),
                ("19 %, 7 % oder Kleinunternehmer", 1, 1, 1),
                ("Stammkunden mit einem Klick", 1, 1, 1),
                ("QR-Code zum Bezahlen", 1, 1, 1),
                ("Angebote", 0, 1, 1),
            ]),
            ("Versand und Zahlung", [
                ("Direkt per E-Mail senden", 0, 1, 1),
                ("Sehen, wer schon bezahlt hat", 0, 1, 1),
                ("Automatische Zahlungserinnerungen", 0, 1, 1),
                ("Automatische Mahnungen", 0, 0, 1),
            ]),
            ("Daten und Archiv", [
                ("Speicherort", "device", "online", "online"),
                ("Sicherung als Datei", 1, 1, 1),
                ("Online-Archiv für 8 Jahre", 0, 1, 1),
                ("Keine Werbung", 1, 1, 1),
            ]),
            ("Team und Hilfe", [
                ("Nutzer", "one", "one", "three"),
                ("Firmen", "one", "one", "three"),
                ("Zugang für deinen Steuerberater", 0, 0, 1),
                ("Hilfe", "mail_help", "personal", "personal"),
                ("Wir ziehen deine Daten für dich um", 0, 0, 1),
            ]),
        ],
    },
    "en": {
        "h": "Compare every feature",
        "lead": "Free works today. Plus and Pro launch soon.",
        "legend": "Choose billing", "monthly": "Monthly", "yearly": "Yearly", "save": "2 months free",
        "caption": "Features of Free, Plus and Pro compared",
        "feature": "Feature",
        "free_for": "To try it out and for a few invoices.",
        "plus_for": "For freelancers who want to save time.",
        "pro_for": "For teams and several businesses.",
        "pick": "Our pick", "soon": "soon",
        "free_note": "Forever. No sign-up.",
        "per": "/ month", "normal": "Regular price", "founder": "founder price",
        "y_note": "Founder price: {t} a year", "m_note": "Founder price. Cancel monthly.",
        "free_btn": "Start for free", "wait_btn": "Join the waiting list",
        "wait": "/waitlist/",
        "yes": "Included", "no": "Not included",
        "unlimited": "Unlimited", "device": "On your device", "online": "Device and online",
        "one": "1", "three": "Up to 3", "mail_help": "By email", "personal": "Personal",
        "groups": [
            ("Writing invoices", [
                ("Invoices", "unlimited", "unlimited", "unlimited"),
                ("E-invoice (XRechnung, ZUGFeRD) and PDF", 1, 1, 1),
                ("Every required detail checked before sending", 1, 1, 1),
                ("19 %, 7 % or small business scheme", 1, 1, 1),
                ("Regular customers in one click", 1, 1, 1),
                ("QR code for payment", 1, 1, 1),
                ("Quotes", 0, 1, 1),
            ]),
            ("Sending and payment", [
                ("Send straight by email", 0, 1, 1),
                ("See who has paid", 0, 1, 1),
                ("Automatic payment reminders", 0, 1, 1),
                ("Automatic dunning", 0, 0, 1),
            ]),
            ("Data and archive", [
                ("Storage", "device", "online", "online"),
                ("Backup as a file", 1, 1, 1),
                ("8-year online archive", 0, 1, 1),
                ("No ads", 1, 1, 1),
            ]),
            ("Team and help", [
                ("Users", "one", "one", "three"),
                ("Businesses", "one", "one", "three"),
                ("Access for your tax adviser", 0, 0, 1),
                ("Help", "mail_help", "personal", "personal"),
                ("We move your data for you", 0, 0, 1),
            ]),
        ],
    },
    "tr": {
        "h": "Tüm özellikler karşılaştırmalı",
        "lead": "Free bugün kullanılabilir. Plus ve Pro yakında geliyor.",
        "legend": "Ödeme şeklini seç", "monthly": "Aylık", "yearly": "Yıllık", "save": "2 ay bedava",
        "caption": "Free, Plus ve Pro özelliklerinin karşılaştırması",
        "feature": "Özellik",
        "free_for": "Denemek ve az sayıda fatura için.",
        "plus_for": "Zaman kazanmak isteyen serbest çalışanlar için.",
        "pro_for": "Ekipler ve birden fazla firma için.",
        "pick": "Önerimiz", "soon": "yakında",
        "free_note": "Süresiz. Kayıt gerekmez.",
        "per": "/ ay", "normal": "Normal fiyat", "founder": "kurucu fiyatı",
        "y_note": "Kurucu fiyatı: yılda {t}", "m_note": "Kurucu fiyatı. Aylık iptal edilebilir.",
        "free_btn": "Ücretsiz başla", "wait_btn": "Bekleme listesine katıl",
        "wait": "/tr/bekleme-listesi/",
        "yes": "Dahil", "no": "Dahil değil",
        "unlimited": "Sınırsız", "device": "Cihazında", "online": "Cihaz ve çevrimiçi",
        "one": "1", "three": "En fazla 3", "mail_help": "E-posta ile", "personal": "Kişisel",
        "groups": [
            ("Fatura yazmak", [
                ("Faturalar", "unlimited", "unlimited", "unlimited"),
                ("E-fatura (XRechnung, ZUGFeRD) ve PDF", 1, 1, 1),
                ("Göndermeden önce tüm zorunlu bilgilerin kontrolü", 1, 1, 1),
                ("%19, %7 veya küçük işletme", 1, 1, 1),
                ("Düzenli müşteriler tek tıkla", 1, 1, 1),
                ("Ödeme için QR kod", 1, 1, 1),
                ("Teklifler", 0, 1, 1),
            ]),
            ("Gönderim ve ödeme", [
                ("Doğrudan e-postayla gönder", 0, 1, 1),
                ("Kimin ödediğini gör", 0, 1, 1),
                ("Otomatik ödeme hatırlatmaları", 0, 1, 1),
                ("Otomatik ihtarlar", 0, 0, 1),
            ]),
            ("Veriler ve arşiv", [
                ("Saklama yeri", "device", "online", "online"),
                ("Dosya olarak yedek", 1, 1, 1),
                ("8 yıllık çevrimiçi arşiv", 0, 1, 1),
                ("Reklam yok", 1, 1, 1),
            ]),
            ("Ekip ve yardım", [
                ("Kullanıcılar", "one", "one", "three"),
                ("Firmalar", "one", "one", "three"),
                ("Mali müşavirin için erişim", 0, 0, 1),
                ("Yardım", "mail_help", "personal", "personal"),
                ("Verilerini senin için taşırız", 0, 0, 1),
            ]),
        ],
    },
}

CHECK = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="9.25"/><path d="m8 12.4 2.7 2.6L16 9.6"/></svg>'
DASH = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M8 12h8"/></svg>'
PLANS = ("free", "plus", "pro")


def eur(lang, x):
    return f"€{x}" if lang == "en" else x.replace(".", ",") + " €"


def e(s):
    return html.escape(s, quote=False)


def cell_value(t, v):
    if v == 1:
        return f'<span class="cmp-yes">{CHECK}<span class="sr-only">{e(t["yes"])}</span></span>'
    if v == 0:
        return f'<span class="cmp-no">{DASH}<span class="sr-only">{e(t["no"])}</span></span>'
    return f'<span class="cmp-txt">{e(t[v])}</span>'


def head(lang, t, plan, tag):
    """Kopf eines Plans: Name, Satz, Preis (Umschalter), Button."""
    name = {"free": "Free", "plus": "Plus", "pro": "Pro"}[plan]
    out = [f'<div class="cmp-name"><{tag} class="cmp-plan">{name}</{tag}>']
    if plan == "plus":
        out.append(f' <span class="cmp-pick">{e(t["pick"])}</span>')
    if plan != "free":
        out.append(f' <span class="soon">{e(t["soon"])}</span>')
    out.append("</div>")
    out.append(f'<p class="cmp-for">{e(t[plan + "_for"])}</p>')
    if plan == "free":
        out.append(f'<div class="cmp-price"><p class="plan-price"><span class="amount mono">{eur(lang, "0")}</span></p><p class="cmp-note">{e(t["free_note"])}</p></div>')
        out.append(f'<a class="btn btn-ghost" href="/app/">{e(t["free_btn"])}</a>')
    else:
        p = PRICE[plan]
        out.append('<div class="cmp-price">')
        for mode in ("yearly", "monthly"):
            normal, founder = p[mode]
            note = t["y_note"].format(t=eur(lang, p["year_total"])) if mode == "yearly" else t["m_note"]
            out.append(
                f'<div class="pr-opt" data-for="{mode}"><p class="plan-price"><span class="sr-only">{e(t["normal"])}</span>'
                f'<s class="anchor mono">{eur(lang, normal)}</s><span class="sr-only">, {e(t["founder"])}</span>'
                f'<span class="amount mono">{eur(lang, founder)}</span><span class="per">{e(t["per"])}</span></p>'
                f'<p class="cmp-note">{e(note)}</p></div>')
        out.append("</div>")
        cls = "btn-primary" if plan == "plus" else "btn-ghost"
        base = f'{t["wait"]}?plan={plan}'
        out.append(f'<a class="btn {cls}" href="{base}&amp;billing=yearly" data-waitlist data-base="{base}">{e(t["wait_btn"])}</a>')
    return "".join(out)


def button(lang, t, plan):
    if plan == "free":
        return f'<a class="btn btn-ghost" href="/app/">{e(t["free_btn"])}</a>'
    cls = "btn-primary" if plan == "plus" else "btn-ghost"
    base = f'{t["wait"]}?plan={plan}'
    return f'<a class="btn {cls}" href="{base}&amp;billing=yearly" data-waitlist data-base="{base}">{e(t["wait_btn"])}</a>'


def build(lang):
    t = T[lang]
    o = [START,
         '    <section class="section cmp" id="vergleich" aria-labelledby="cmp-h" data-pricing>',
         '      <div class="wrap">',
         '        <div class="cmp-intro">',
         f'          <h2 id="cmp-h">{e(t["h"])}</h2>',
         f'          <p class="lead">{e(t["lead"])}</p>',
         '        </div>',
         '        <div class="pr-switch" data-period-switch hidden>',
         '          <fieldset class="pr-billing">',
         f'            <legend class="sr-only">{e(t["legend"])}</legend>',
         f'            <label><input type="radio" name="period-cmp" value="monthly"><span>{e(t["monthly"])}</span></label>',
         f'            <label><input type="radio" name="period-cmp" value="yearly" checked><span>{e(t["yearly"])} <span class="save">{e(t["save"])}</span></span></label>',
         '          </fieldset>',
         '          <p class="sr-only" aria-live="polite" data-period-live></p>',
         '        </div>',
         '',
         '        <div class="cmp-table-wrap">',
         '          <table class="cmp-table">',
         f'            <caption class="sr-only">{e(t["caption"])}</caption>',
         '            <colgroup><col class="cmp-col-label"><col><col class="cmp-col-main"><col></colgroup>',
         '            <thead>',
         f'              <tr><td class="cmp-corner"></td>' + "".join(
             f'<th scope="col" class="cmp-head{" is-main" if p == "plus" else ""}">{head(lang, t, p, "span")}</th>' for p in PLANS) + '</tr>',
         '            </thead>']
    for g, (gname, rows) in enumerate(t["groups"]):
        o.append('            <tbody>')
        o.append(f'              <tr class="cmp-group"><th scope="rowgroup">{e(gname)}</th><td></td><td class="is-main"></td><td></td></tr>')
        for i, (label, *vals) in enumerate(rows):
            alt = " cmp-alt" if i % 2 == 0 else ""
            main_cls = ' class="is-main"'
            tds = "".join(f'<td{main_cls if j == 1 else ""}>{cell_value(t, v)}</td>' for j, v in enumerate(vals))
            o.append(f'              <tr class="cmp-row{alt}"><th scope="row">{e(label)}</th>{tds}</tr>')
        o.append('            </tbody>')
    o.append('            <tfoot>')
    o.append('              <tr><td></td>' + "".join(
        f'<td class="cmp-foot{" is-main" if p == "plus" else ""}">{button(lang, t, p)}</td>' for p in PLANS) + '</tr>')
    o.append('            </tfoot>')
    o.append('          </table>')
    o.append('        </div>')
    o.append('')
    # Schmale Bildschirme: pro Plan untereinander
    o.append('        <div class="cmp-stack">')
    for p in PLANS:
        main = " is-main" if p == "plus" else ""
        o.append(f'          <article class="cmp-card{main}" aria-label="{"Free" if p == "free" else p.capitalize()}">')
        o.append(f'            <div class="cmp-card-head">{head(lang, t, p, "h3")}</div>')
        for gname, rows in t["groups"]:
            o.append(f'            <h4 class="cmp-card-group">{e(gname)}</h4>')
            o.append('            <dl class="cmp-list">')
            for i, (label, *vals) in enumerate(rows):
                v = vals[PLANS.index(p)]
                alt = " cmp-alt" if i % 2 == 0 else ""
                o.append(f'              <div class="cmp-item{alt}"><dt>{e(label)}</dt><dd>{cell_value(t, v)}</dd></div>')
            o.append('            </dl>')
        o.append(f'            <div class="cmp-card-foot">{button(lang, t, p)}</div>')
        o.append('          </article>')
    o.append('        </div>')
    o.append('      </div>')
    o.append('    </section>')
    o.append('    ' + END)
    return "\n".join(o) + "\n"


def main():
    for lang, rel in FILES.items():
        path = ROOT / rel
        s = path.read_text(encoding="utf-8")
        block = build(lang)
        if START in s:
            s = re.sub(re.escape(START) + r".*?" + re.escape(END) + r"\n", lambda m: block.lstrip(), s, flags=re.S)
        else:
            anchor = '    <section class="section" id="faq"'
            if anchor not in s:
                raise SystemExit(f"{rel}: FAQ-Abschnitt nicht gefunden")
            s = s.replace(anchor, "    " + block.lstrip() + "\n" + anchor, 1)
        path.write_text(s, encoding="utf-8")
        print(rel, "ok")


if __name__ == "__main__":
    main()
