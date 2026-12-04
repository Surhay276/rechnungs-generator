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
        "lead": "Free kannst du heute nutzen. Plus und Pro kommen bald.",
        "legend": "Abrechnung wählen", "monthly": "Monatlich", "yearly": "Jährlich", "save": "bis zu 4 Monate gratis",
        "caption": "Funktionen von Free, Plus und Pro im Vergleich",
        "feature": "Funktion",
        "free_for": "Rechnungen schreiben und selbst versenden.",
        "plus_for": "Für Selbstständige, die Zeit sparen wollen.",
        "pro_for": "Für Teams und mehrere Firmen.",
        "pick": "Unsere Empfehlung", "soon": "bald",
        "free_note": "Für immer. Ohne Anmeldung.",
        "per": "/ Monat inkl. USt.", "normal": "Normalpreis", "founder": "Gründerpreis",
        "y_note": "Gründerpreis: {t} im Jahr", "m_note": "Gründerpreis. Monatlich kündbar.",
        "free_btn": "Kostenlos starten", "wait_btn": "Gründerpreis sichern",
        "wait": "/de/warteliste/",
        "yes": "Enthalten", "no": "Nicht enthalten",
        "unlimited": "Unbegrenzt", "b3": "3 Rechnungen im Monat", "b200": "200 Rechnungen im Monat", "b800": "800 Rechnungen im Monat", "info": "Erklärung",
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
                ("Sicherung im Konto", "b3*", "b200", "b800"),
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
        "lead": "Free works today. Plus and Pro are coming soon.",
        "legend": "Choose billing", "monthly": "Monthly", "yearly": "Yearly", "save": "up to 4 months free",
        "caption": "Features of Free, Plus and Pro compared",
        "feature": "Feature",
        "free_for": "Write invoices and send them yourself.",
        "plus_for": "For freelancers who want to save time.",
        "pro_for": "For teams and several businesses.",
        "pick": "Our pick", "soon": "soon",
        "free_note": "Forever. No sign-up.",
        "per": "/ month incl. VAT", "normal": "Regular price", "founder": "founder price",
        "y_note": "Founder price: {t} a year", "m_note": "Founder price. Cancel monthly.",
        "free_btn": "Start for free", "wait_btn": "Claim founder price",
        "wait": "/waitlist/",
        "yes": "Included", "no": "Not included",
        "unlimited": "Unlimited", "b3": "3 invoices a month", "b200": "200 invoices a month", "b800": "800 invoices a month", "info": "Explanation",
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
                ("Backup in your account", "b3*", "b200", "b800"),
                ("Backup as a file", 1, 1, 1),
                ("8-year online archive", 0, 1, 1),
                ("No ads", 1, 1, 1),
            ]),
            ("Team and help", [
                ("Users", "one", "one", "three"),
                ("Businesses", "one", "one", "three"),
                ("Access for your tax adviser", 0, 0, 1),
                ("Help", "mail_help", "personal", "personal"),
                ("We move your data over for you", 0, 0, 1),
            ]),
        ],
    },
    "tr": {
        "h": "Tüm özellikler karşılaştırmalı",
        "lead": "Free bugün kullanılabilir. Plus ve Pro yakında geliyor.",
        "legend": "Ödeme şeklini seç", "monthly": "Aylık", "yearly": "Yıllık", "save": "4 aya kadar bedava",
        "caption": "Free, Plus ve Pro özelliklerinin karşılaştırması",
        "feature": "Özellik",
        "free_for": "Fatura yaz ve kendin gönder.",
        "plus_for": "Zaman kazanmak isteyen serbest çalışanlar için.",
        "pro_for": "Ekipler ve birden fazla firma için.",
        "pick": "Önerimiz", "soon": "yakında",
        "free_note": "Süresiz. Kayıt gerekmez.",
        "per": "/ ay, KDV dahil", "normal": "Normal fiyat", "founder": "kurucu fiyatı",
        "y_note": "Kurucu fiyatı: yılda {t}", "m_note": "Kurucu fiyatı. Aylık iptal edilebilir.",
        "free_btn": "Ücretsiz başla", "wait_btn": "Kurucu fiyatını al",
        "wait": "/tr/bekleme-listesi/",
        "yes": "Dahil", "no": "Dahil değil",
        "unlimited": "Sınırsız", "b3": "Ayda 3 fatura", "b200": "Ayda 200 fatura", "b800": "Ayda 800 fatura", "info": "Açıklama",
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
                ("Hesapta yedek", "b3*", "b200", "b800"),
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


# Kurze Erklärungen für das "i" (nur bei Zeilen, die nicht selbsterklärend sind)
INFO = {
    "de": {
        "E-Rechnung (XRechnung, ZUGFeRD) und PDF": "Eine E-Rechnung ist eine Rechnung als Datei, die Programme lesen können. Firmen in Deutschland müssen sie seit 2025 annehmen. Ein PDF bekommst du dazu.",
        "Prüfung aller Pflichtangaben vor dem Versand": "Saldwell prüft vor dem Senden, ob alles drinsteht, was das Gesetz verlangt, zum Beispiel Steuernummer, Datum und Leistung.",
        "19 %, 7 % oder Kleinunternehmer": "Saldwell rechnet die passende Umsatzsteuer. Als Kleinunternehmer ohne Steuer, mit dem nötigen Hinweis auf der Rechnung.",
        "Stammkunden mit einem Klick": "Kunden, die du öfter hast, wählst du aus einer Liste, statt alles neu einzutippen.",
        "QR-Code zum Bezahlen": "Dein Kunde scannt den Code mit seiner Banking-App. Betrag und IBAN sind schon ausgefüllt.",
        "Automatische Zahlungserinnerungen": "Ist eine Rechnung fällig und noch offen, schickt Saldwell deinem Kunden eine freundliche Erinnerung.",
        "Automatische Mahnungen": "Bleibt die Zahlung auch nach der Erinnerung aus, verschickt Saldwell die Mahnungen für dich.",
        "Sicherung im Konto": "Eine Kopie deiner Rechnungen in deinem Saldwell-Konto. So sind sie sicher, auch wenn dein Gerät kaputtgeht. Ohne Konto speichert Saldwell nur in deinem Browser.",
        "Sicherung als Datei": "Du lädst alle Daten als eine Datei herunter und kannst sie jederzeit wieder einspielen, auch auf einem anderen Gerät.",
        "Online-Archiv für 8 Jahre": "Rechnungen musst du 8 Jahre aufbewahren. Saldwell hebt sie für dich sicher auf, auf Servern in Deutschland.",
        "Zugang für deinen Steuerberater": "Dein Steuerberater bekommt einen eigenen Zugang und sieht deine Rechnungen, ohne dass du etwas schicken musst.",
        "Wir ziehen deine Daten für dich um": "Du kommst von einem anderen Programm? Wir übertragen deine Kunden und Rechnungen für dich.",
    },
    "en": {
        "E-invoice (XRechnung, ZUGFeRD) and PDF": "An e-invoice is an invoice as a file that software can read. Businesses in Germany must accept them since 2025. You get a PDF as well.",
        "Every required detail checked before sending": "Before you send, Saldwell checks that everything the law asks for is there, such as tax number, date and service.",
        "19 %, 7 % or small business scheme": "Saldwell works out the right VAT. Under the small business scheme without VAT, with the note the invoice needs.",
        "Regular customers in one click": "Customers you invoice often are picked from a list instead of typed in again.",
        "QR code for payment": "Your customer scans the code with their banking app. Amount and IBAN are already filled in.",
        "Automatic payment reminders": "When an invoice is due and still open, Saldwell sends your customer a friendly reminder.",
        "Automatic dunning": "If payment still does not arrive after the reminder, Saldwell sends the dunning letters for you.",
        "Backup in your account": "A copy of your invoices in your Saldwell account, so they stay safe even if your device breaks. Without an account, Saldwell only saves in your browser.",
        "Backup as a file": "Download all your data as one file and restore it any time, even on another device.",
        "8-year online archive": "You have to keep invoices for 8 years. Saldwell keeps them safe for you, on servers in Germany.",
        "Access for your tax adviser": "Your tax adviser gets their own access and sees your invoices without you sending anything.",
        "We move your data over for you": "Coming from another program? We transfer your customers and invoices for you.",
    },
    "tr": {
        "E-fatura (XRechnung, ZUGFeRD) ve PDF": "E-fatura, programların okuyabildiği dosya biçiminde bir faturadır. Almanya’daki firmalar 2025’ten beri bunu kabul etmek zorunda. Ayrıca bir PDF de alırsın.",
        "Göndermeden önce tüm zorunlu bilgilerin kontrolü": "Saldwell göndermeden önce yasanın istediği her şeyin, örneğin vergi numarası, tarih ve hizmetin, faturada olup olmadığını kontrol eder.",
        "%19, %7 veya küçük işletme": "Saldwell doğru KDV’yi hesaplar. Küçük işletmede KDV’siz ve faturada gereken notla.",
        "Düzenli müşteriler tek tıkla": "Sık fatura kestiğin müşterileri her şeyi yeniden yazmak yerine bir listeden seçersin.",
        "Ödeme için QR kod": "Müşterin kodu bankacılık uygulamasıyla tarar. Tutar ve IBAN hazır doldurulmuştur.",
        "Otomatik ödeme hatırlatmaları": "Vadesi gelen bir fatura hâlâ ödenmediyse Saldwell müşterine nazik bir hatırlatma gönderir.",
        "Otomatik ihtarlar": "Hatırlatmadan sonra da ödeme gelmezse ihtarları Saldwell senin yerine gönderir.",
        "Hesapta yedek": "Faturalarının Saldwell hesabındaki bir kopyası. Cihazın bozulsa bile güvende kalır. Hesap olmadan Saldwell yalnızca tarayıcında saklar.",
        "Dosya olarak yedek": "Tüm verilerini tek bir dosya olarak indirir ve istediğin zaman, başka bir cihazda bile geri yüklersin.",
        "8 yıllık çevrimiçi arşiv": "Faturaları 8 yıl saklaman gerekir. Saldwell onları senin için Almanya’daki sunucularda güvenle saklar.",
        "Mali müşavirin için erişim": "Mali müşavirin kendi erişimini alır ve sen bir şey göndermeden faturalarını görür.",
        "Verilerini senin için taşırız": "Başka bir programdan mı geliyorsun? Müşterilerini ve faturalarını senin için aktarırız.",
    },
}

CHECK = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="9.25"/><path d="m8 12.4 2.7 2.6L16 9.6"/></svg>'
DASH = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M8 12h8"/></svg>'
PLANS = ("free", "plus", "pro")


def eur(lang, x):
    return f"€{x}" if lang == "en" else x.replace(".", ",") + " €"


def amount(lang, x):
    """Betrag wie auf der Startseite: Zahl und Währung getrennt, in EN steht € vorn."""
    num = x if lang == "en" else x.replace(".", ",")
    if lang == "en":
        return f'<span class="cur">€</span><span class="amount">{num}</span>'
    return f'<span class="amount">{num}</span><span class="cur">€</span>'


def e(s):
    return html.escape(s, quote=False)


def cell_value(t, v):
    if v == 1:
        return f'<span class="cmp-yes">{CHECK}<span class="sr-only">{e(t["yes"])}</span></span>'
    if v == 0:
        return f'<span class="cmp-no">{DASH}<span class="sr-only">{e(t["no"])}</span></span>'
    soon = v.endswith("*")
    key = v.rstrip("*")
    chip = f' <span class="soon">{e(t["soon"])}</span>' if soon else ""
    return f'<span class="cmp-txt">{e(t[key])}{chip}</span>'


# Dasselbe Info-Icon wie in der App (app/index.html, Symbol "i-info")
INFO_ICON = ('<svg class="cmp-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
             '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>')


def label_html(lang, t, label, uid):
    """Zeilenname, bei Bedarf mit "i" und kurzer Erklärung (Hover, Fokus, Antippen)."""
    info = INFO[lang].get(label)
    if not info:
        return e(label)
    return (f'<span class="cmp-label">{e(label)}<button type="button" class="cmp-info" aria-expanded="false" '
            f'aria-label="{e(t["info"])}: {html.escape(label)}" aria-describedby="{uid}" data-info>'
            f'{INFO_ICON}</button>'
            f'<span class="cmp-tip" id="{uid}" role="tooltip">{e(info)}</span></span>')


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
        out.append(f'<div class="cmp-price"><p class="plan-price">{amount(lang, "0")}</p><p class="cmp-note">{e(t["free_note"])}</p></div>')
        out.append(f'<a class="btn btn-ghost" href="/app/">{e(t["free_btn"])}</a>')
    else:
        p = PRICE[plan]
        out.append('<div class="cmp-price">')
        for mode in ("yearly", "monthly"):
            normal, founder = p[mode]
            note = t["y_note"].format(t=eur(lang, p["year_total"])) if mode == "yearly" else t["m_note"]
            out.append(
                f'<div class="pr-opt" data-for="{mode}"><p class="plan-price"><span class="sr-only">{e(t["normal"])}</span>'
                f'<s class="anchor">{eur(lang, normal)}</s><span class="sr-only">, {e(t["founder"])}</span>'
                f'{amount(lang, founder)}<span class="per">{e(t["per"])}</span></p>'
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
         f'            <label><input type="radio" name="period-cmp" value="yearly" checked><span>{e(t["yearly"])} <span class="save">{e(t["save"])}</span></span></label>',
         f'            <label><input type="radio" name="period-cmp" value="monthly"><span>{e(t["monthly"])}</span></label>',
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
            uid = f"tip-{g}-{i}"
            o.append(f'              <tr class="cmp-row{alt}"><th scope="row">{label_html(lang, t, label, uid)}</th>{tds}</tr>')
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
        for g, (gname, rows) in enumerate(t["groups"]):
            o.append(f'            <h4 class="cmp-card-group">{e(gname)}</h4>')
            o.append('            <dl class="cmp-list">')
            for i, (label, *vals) in enumerate(rows):
                v = vals[PLANS.index(p)]
                alt = " cmp-alt" if i % 2 == 0 else ""
                uid = f"tip-{p}-{g}-{i}"
                o.append(f'              <div class="cmp-item{alt}"><dt>{label_html(lang, t, label, uid)}</dt><dd>{cell_value(t, v)}</dd></div>')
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
