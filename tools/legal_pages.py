#!/usr/bin/env python3
"""Baut die englischen und türkischen Fassungen der Rechts- und Info-Seiten
(Impressum, Datenschutz, Nutzungsbedingungen, Über uns, Kontakt) und verknüpft
alle drei Sprachen (Sprachumschalter, hreflang).

Deutsch ist die verbindliche Fassung (Dateien im Wurzelordner, z. B. impressum.html).
Ändert sich dort der Inhalt, die Übersetzung hier in TEXT nachziehen und dann ausführen:

    python3 tools/legal_pages.py && python3 tools/subpages.py
"""
from __future__ import annotations

import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = "https://saldwell.com"
BASE_DE = "https://saldwell.de"  # deutsche Seiten laufen unter saldwell.de

# Seite: deutsche Datei, englischer Pfad, türkischer Pfad
PAGES = {
    "imprint": ("/impressum.html", "/imprint/", "/tr/kunye/"),
    "privacy": ("/datenschutz.html", "/privacy/", "/tr/gizlilik/"),
    "terms": ("/nutzungsbedingungen.html", "/terms/", "/tr/kullanim-kosullari/"),
    "about": ("/ueber-uns.html", "/about/", "/tr/hakkimizda/"),
    "contact": ("/kontakt.html", "/contact/", "/tr/iletisim/"),
}
SHELL = {"en": "pricing/index.html", "tr": "tr/fiyatlar/index.html"}
LOCALE = {"en": "en_GB", "tr": "tr_TR"}

NOTE = {
    "en": '<p class="hint">This is a translation for your convenience. Only the <a href="{de}">German version</a> is legally binding.</p>',
    "tr": '<p class="hint">Bu metin kolaylık sağlamak için yapılmış bir çeviridir. Yalnızca <a href="{de}">Almanca metin</a> hukuken bağlayıcıdır.</p>',
}

ADDR_EN = "Hüseyin Surhay Yilmaz - Surhay<br>Kolonnenstraße 8<br>10827 Berlin<br>Germany"
ADDR_TR = "Hüseyin Surhay Yilmaz - Surhay<br>Kolonnenstraße 8<br>10827 Berlin<br>Almanya"
TEL = '<a href="tel:+4915251780665">+49 152 51780665</a>'
MAIL = '<a href="mailto:kontakt@saldwell.com">kontakt@saldwell.com</a>'

TEXT = {
"en": {
"imprint": ("Legal notice", "Legal notice of Saldwell: provider, contact and legal information.", f"""
      <h1>Legal notice</h1>
      <h2>Information according to § 5 of the German Digital Services Act (DDG)</h2>
      <p>{ADDR_EN}</p>
      <p>Saldwell is a product of Hüseyin Surhay Yilmaz - Surhay.</p>
      <h2>Contact</h2>
      <p>Phone: {TEL}<br>Email: {MAIL}</p>
      <h2>VAT ID</h2>
      <p>VAT identification number according to § 27 a of the German VAT Act: DE460132065</p>
      <h2>Responsible for editorial content according to § 18 (2) MStV</h2>
      <p>Responsible for the editorial content of this website, in particular the <a href="/guide/">guide</a>:<br>Hüseyin Surhay Yilmaz, Kolonnenstraße 8, 10827 Berlin, Germany</p>
      <h2>Consumer dispute resolution (§ 36 VSBG)</h2>
      <p>We are neither willing nor obliged to take part in dispute resolution proceedings before a consumer arbitration board.</p>
      <h2>Liability for content</h2>
      <p>We create the content of this website with care. However, we cannot guarantee that it is correct, complete and up to date. The guide articles and all notes on e-invoicing are general information as of the date given and are not tax or legal advice.</p>
      <p>We are responsible for our own content under general law. There is no general obligation to monitor third-party information that is transmitted or stored (Art. 8 of Regulation (EU) 2022/2065, Digital Services Act, in conjunction with § 7 (1) DDG). As soon as we learn of an infringement, we remove the content concerned without delay.</p>
      <h2>Liability for links</h2>
      <p>This website contains links to external websites whose content we cannot influence. The respective provider is responsible for that content. No infringements were apparent when the links were set. If we become aware of infringements, we remove such links without delay.</p>
      <h2>Copyright</h2>
      <p>The texts, design and logo of this website are protected by German copyright law. Any use beyond the limits of the law requires our consent.</p>
      <p class="hint">Last updated: 4 December 2026</p>"""),
"privacy": ("Privacy policy", "Privacy policy of Saldwell: no cookies, no tracking, what we process and your rights.", f"""
      <h1>Privacy policy</h1>
      <p class="lead">In short: this website sets no cookies, uses no tracking and loads nothing from third parties. We only process what is technically necessary to run it and what you send us yourself, for example through the contact form, the waitlist or your Saldwell account.</p>

      <h2>1. Controller</h2>
      <p>{ADDR_EN}<br>Phone: {TEL}<br>Email: {MAIL}</p>
      <p>A data protection officer is not required by law and has not been appointed.</p>

      <h2>2. Hosting and server log files</h2>
      <p>This website is hosted by Hostinger International Ltd., 61 Lordou Vironos Street, 6023 Larnaca, Cyprus. The server is located in a Hostinger data centre in Frankfurt am Main, Germany. Each time the site is accessed, the server automatically processes the following data: IP address, date and time, the page or file requested, the amount of data transferred, status code, referrer URL, and browser and operating system.</p>
      <p>The purpose is to deliver the website and keep it secure and stable, for example to fend off attacks. The legal basis is Art. 6 (1) (f) GDPR; our legitimate interest lies in secure and error-free operation. According to Hostinger, the access logs are kept for up to 7 days and then deleted automatically. We have a data processing agreement with Hostinger under Art. 28 GDPR.</p>
      <p><strong>Transfers to third countries:</strong> Hostinger delivers the website through its own network of delivery servers (content delivery network). Your request may be handled by a server near you, which can also be outside the EU. Hostinger also uses sub-processors, including providers based in the USA. For transfers to countries without an adequacy decision of the EU Commission, the EU Commission's standard contractual clauses apply (Art. 46 (2) (c) GDPR); they are part of the data processing agreement with Hostinger.</p>
      <p><strong>Test environment test.saldwell.com:</strong> At test.saldwell.com we run a test environment for the next version of the app. It is also hosted by Hostinger, is not publicly promoted and is not meant for customers. We do not process real customer data there. Opening it produces the same connection data as described above. In addition, the application logs each request (IP address, requested address, status code and response time) so that we can find errors. The legal basis here is also Art. 6 (1) (f) GDPR.</p>

      <h2>3. Encryption</h2>
      <p>This website is delivered only over an encrypted connection (TLS/HTTPS).</p>

      <h2>4. No cookies, no tracking</h2>
      <p>We use no cookies, no analytics or marketing tools and no social media plugins. Fonts, images and scripts are loaded from our own server.</p>
      <p>That is also why there is no cookie banner: we store nothing on your device that is not strictly necessary for a function you asked for (§ 25 (2) no. 2 TDDDG), and visiting the website sends no data to advertising or analytics services. The exceptions are your Saldwell account (see section 7) and the password-protected internal area at /intern/, used only by the operator: there the server sets a technically necessary session cookie (sw_admin) only when the operator logs in. It applies only to this area, protects the login against misuse and is deleted when the browser is closed. We set no cookies on the public pages of the website.</p>

      <h2>5. Setting stored in your browser</h2>
      <p>If you switch the design to light or dark, we store this choice in your browser's local storage (key "saldwell-theme"). It is not sent to us. Storing it is strictly necessary for the function you asked for (§ 25 (2) no. 2 TDDDG). You can delete it at any time in your browser settings.</p>

      <h2 id="kontakt">6. Contact form, email and phone</h2>
      <p><strong>Contact form:</strong> If you write to us through the form on this website, we process your name, your email address, your message, the selected language and the time. The details are forwarded as an email to our mailbox kontakt@saldwell.com via the server of our host Hostinger (see section 2). We do not store the message on the website itself.</p>
      <p>To prevent misuse, the server counts how many messages per hour come from one connection. For this, only a non-reversible number (hash) made from the IP address and the hour is stored for at most two hours. An invisible field also helps to recognise automated spam. The legal basis is Art. 6 (1) (f) GDPR; our legitimate interest is secure, spam-free operation.</p>
      <p><strong>Email and phone:</strong> If you contact us directly, we process your details (for example name, email address, phone number and the content of your enquiry) in the same way.</p>
      <p><strong>Legal basis and storage period:</strong> If your enquiry relates to a contract or pre-contractual measures, the legal basis is Art. 6 (1) (b) GDPR. In all other cases, processing is based on your consent via the checkbox in the form (Art. 6 (1) (a) GDPR) and on our legitimate interest in answering enquiries (Art. 6 (1) (f) GDPR). You can withdraw your consent at any time with effect for the future, for example by email to kontakt@saldwell.com. We delete your enquiry once it has been dealt with, unless statutory retention obligations (for example for business letters under commercial and tax law) apply.</p>
      <p>Your name, email address and message are needed so that we can reply. Without them we cannot handle your enquiry through the form.</p>

      <h2>7. Invoicing app and Saldwell account at saldwell.com/app</h2>
      <p>You create invoices in the app with a free Saldwell account. The app is delivered by the same server as this website (see section 2).</p>
      <p><strong>Account:</strong> For your account we process your email address, your password (stored only as a hash, never in plain text), the language you chose and the times of registration and confirmation. To confirm your email address and to reset your password, we send you emails from the mailbox {MAIL}. After you log in, the server sets a technically necessary session cookie that keeps you logged in. It expires 30 days after your last visit and is deleted when you log out. For each session we store the browser identifier (user agent) and a pseudonymised hash of your IP address.</p>
      <p><strong>Invoice data in the account:</strong> With your account, the app stores your company details, settings, customers and invoices in a database on the Hostinger server in Frankfurt am Main (see section 2). On the Free plan, up to 3 finalised invoices per month are backed up in the account, on Plus 200 and on Pro 800.</p>
      <p><strong>Legal basis and storage period:</strong> The legal basis for the account and for storing your data in it is the performance of the contract of use (Art. 6 (1) (b) GDPR), and for the session cookie § 25 (2) no. 2 TDDDG. We store the browser identifier and the IP hash to prevent misuse (Art. 6 (1) (f) GDPR; our legitimate interest is secure operation). We keep the data as long as your account exists. If you want your account deleted, write to us at {MAIL}.</p>
      <p><strong>Storage in the browser:</strong> The app also stores your invoices, customers and settings (including the choice of light or dark design) locally in your browser (local storage; the unchanged originals of finalised invoices also in the browser database IndexedDB). To detect whether a new version of the app is available, the app also briefly keeps a version number in session storage, which is deleted when you close the tab. You can delete the local data at any time by removing the site data for saldwell.com in your browser. The data in your account is not affected by this. The legal basis for local storage is § 25 (2) no. 2 TDDDG, because it is strictly necessary for the function you asked for.</p>
      <p>Some convenience features call external services directly from your browser. In doing so, your IP address is sent to the respective provider. The legal basis is Art. 6 (1) (f) GDPR (our interest in convenient and error-free input), and for your location your consent (see below).</p>
      <ul>
        <li><strong>Address suggestions:</strong> When you type an address, the text you enter is sent to Photon (komoot GmbH, Potsdam, Germany; data from OpenStreetMap) to suggest matching addresses. So that nearby streets appear first, the app also sends the postcode and town of your own business address from the settings to Photon.</li>
        <li><strong>Location (only with consent):</strong> Only if you choose "Share location" in the app or turn on the switch in the settings and then allow your browser's request does the app read your location. It rounds it to about 1 km and sends this point to Photon when you search for an address, so that streets near you appear first. The location is not stored; it is kept in your browser's memory for at most 15 minutes. Only your choice (switch on or off) is stored in local storage. The legal basis is your consent (Art. 6 (1) (a) GDPR, § 25 (1) TDDDG). You can withdraw it at any time: with the switch under Settings → Data or by revoking the location permission for saldwell.com in your browser.</li>
        <li><strong>Town for a postcode:</strong> The postcode you enter is sent to OpenPLZ API (openplzapi.org, Germany).</li>
        <li><strong>Exchange rates:</strong> For invoices in a foreign currency, only the currency and date are sent to the Frankfurter API (api.frankfurter.dev), which provides the reference rates of the European Central Bank. No invoice data is transferred.</li>
      </ul>
      <p>An earlier version of the app can also be reached at surhay276.github.io via GitHub Pages (GitHub B.V., Amsterdam, Netherlands; parent company GitHub, Inc., USA). If you open that address, GitHub processes your IP address; this may involve a transfer to the USA, based on the EU Commission's adequacy decision (EU-US Data Privacy Framework).</p>

      <h2 id="rechte">8. Your rights</h2>
      <p>You have the right at any time to:</p>
      <ul>
        <li>access the data stored about you (Art. 15 GDPR)</li>
        <li>rectification of inaccurate data (Art. 16 GDPR)</li>
        <li>erasure (Art. 17 GDPR)</li>
        <li>restriction of processing (Art. 18 GDPR)</li>
        <li>data portability (Art. 20 GDPR)</li>
        <li>object to processing based on Art. 6 (1) (f) GDPR (Art. 21 GDPR)</li>
        <li>withdraw consent with effect for the future (Art. 7 (3) GDPR), for example for the waitlist</li>
      </ul>
      <p>Just write to us at {MAIL}.</p>
      <p>You can also lodge a complaint with a data protection supervisory authority (Art. 77 GDPR). The authority responsible for us is the Berlin Commissioner for Data Protection and Freedom of Information (Berliner Beauftragte für Datenschutz und Informationsfreiheit), Alt-Moabit 59-61, 10555 Berlin, Germany.</p>

      <h2>9. Obligation to provide data, automated decisions</h2>
      <p>You are not obliged to provide us with personal data. Without the technically necessary connection data, however, the website cannot be displayed. To create invoices in the app you need an account. We cannot create it without an email address and password. There is no automated decision-making or profiling.</p>

      <h2 id="warteliste">10. Waiting list for Plus and Pro (with email confirmation)</h2>
      <p><strong>Purpose:</strong> If you join the waitlist, we write to you as soon as Plus or Pro launches and keep your place in the order for the founder price. We do not use your details for any other purpose, such as general advertising.</p>
      <p><strong>Which data:</strong> your name, your email address, the selected plan (Plus, Pro or "not sure yet") and, if given, whether you want to pay monthly or yearly, the language, the times of sign-up, confirmation and, where applicable, unsubscription, the version of the consent text, your position on the list and a pseudonymised check value of your IP address. We create the check value with a secret key (HMAC); we do not store the IP address itself for this.</p>
      <p><strong>Confirmation (double opt-in):</strong> After signing up, you get an email with a confirmation link. Only when you click it are you on the list. The link is valid for 7 days. Of the code in the link, we only store a non-reversible hash.</p>
      <p><strong>Protection against misuse:</strong> The server counts sign-up attempts per connection and per email address. For this it stores only pseudonymised check values, which are deleted after one day at the latest. An invisible field also helps to recognise automated sign-ups.</p>
      <p><strong>Legal basis:</strong> The sign-up and the launch emails are based on your consent (Art. 6 (1) (a) GDPR), which you give by ticking the box in the form and clicking the confirmation link. The times, the version of the consent text and the IP check value serve as proof of your consent (Art. 7 (1) GDPR) and, together with counting sign-up attempts, to prevent misuse. The legal basis for this is Art. 6 (1) (f) GDPR; our legitimate interest is being able to prove consent and preventing sign-ups by others and spam.</p>
      <p><strong>Storage and sending:</strong> The details are kept in a MySQL database on the server of our host Hostinger (see section 2). We send the emails via Hostinger's email service (Mail API) from the mailbox kontakt@saldwell.com. For every sign-up and confirmation, the operator (see legal notice) receives a short email with name, email address and plan so he can keep track of the list. The overview of all entries is accessible only to him, with his email address and a password. We do not pass your data on to third parties and do not sell it. We do not measure whether you open our emails and use no tracking pixels. Apart from the confirmation and unsubscribe links, we do not evaluate any clicks. For group emails, we store which entry received which email and when, so that nobody gets an email twice (Art. 6 (1) (f) GDPR).</p>
      <p><strong>Storage period:</strong> We automatically delete unconfirmed entries as soon as the confirmation link has expired after 7 days. We keep confirmed entries until you unsubscribe, at most until 6 months after Plus and Pro launch. If you unsubscribe, we immediately delete your name, email address and IP check value. All that remains is an entry with no link to you (plan, language, times, position), so that the order for the founder price stays correct.</p>
      <p><strong>Withdrawal:</strong> You can withdraw your consent at any time with effect for the future: via the unsubscribe link in each of our emails or with a short message to {MAIL}. Signing up is voluntary. Without a name and email address we cannot put you on the list.</p>

      <h2 id="e-rechnung-lesen">11. E-invoice viewer</h2>
      <p>With the free e-invoice viewer (<a href="/e-invoice-viewer/">saldwell.com/e-invoice-viewer</a>, in German at /de/e-rechnung-lesen/ and in Turkish at /tr/e-fatura-goruntule/) you can view XRechnung and ZUGFeRD files. The file you select is processed only locally in your browser. It is not uploaded to us or to third parties and is not stored anywhere, not even in your browser's storage. As soon as you close or reload the page, it is gone.</p>
      <p>Opening the page only produces the usual connection data in the server log files (see section 2).</p>

      <h2>12. Changes</h2>
      <p>We adapt this privacy policy when the website or the legal situation changes. The version published here applies.</p>
      <p class="hint">Last updated: 5 December 2026</p>"""),
"terms": ("Terms of use", "Terms of use for the free Saldwell invoicing app.", f"""
      <h1>Terms of use</h1>
      <p class="lead">For the free use of the Saldwell app at saldwell.com/app and saldwell.de/app.</p>
      <h2>1. Provider and scope</h2>
      <p>The provider is Hüseyin Surhay Yilmaz - Surhay, Kolonnenstraße 8, 10827 Berlin, Germany, see <a href="/imprint/">legal notice</a>. These terms apply to the free web app. The planned paid plans Plus and Pro will have their own terms, which we will publish before they launch.</p>
      <h2>2. What the app does</h2>
      <p>With the app you create invoices as PDF and as e-invoices (XRechnung, ZUGFeRD). Use is free. You need a free Saldwell account for it. The app stores your data in your browser and in your account on Hostinger servers in Frankfurt am Main. On the Free plan it backs up up to 3 finalised invoices per month in the account. Details are in the <a href="/privacy/">privacy policy</a>. We aim to keep the app available at all times but cannot guarantee it. We may develop, change or discontinue features.</p>
      <h2>3. Your responsibility</h2>
      <ul>
        <li>You are responsible for the accuracy of your details and invoices. The checks in the app help but do not replace tax advice.</li>
        <li>Data that is only in your browser can be lost, for example when you clear your browsing history or change devices. So make a backup regularly (Settings → Data).</li>
        <li>You fulfil the statutory retention obligations for your invoices yourself, for example by filing the PDF and XML files the app creates.</li>
        <li>Do not use the app for unlawful purposes.</li>
      </ul>
      <h2>4. Liability</h2>
      <p>We are liable without limitation for intent and gross negligence, for injury to life, body or health and under the German Product Liability Act. Otherwise, our liability for the free use of the app is excluded to the extent permitted by law.</p>
      <h2>5. Changes</h2>
      <p>We may adapt these terms, for example when laws or the app change. The current version is always on this page.</p>
      <h2>6. Governing law</h2>
      <p>German law applies. Mandatory consumer protection rules of your country of residence remain unaffected.</p>
      <p class="hint">Last updated: 5 December 2026</p>"""),
"about": ("About us", "Saldwell is an invoicing app from Berlin for freelancers and small businesses. Who is behind it and what we promise.", f"""
      <h1>About us</h1>
      <p class="lead">Saldwell is an invoicing app from Berlin. Built by Hüseyin Surhay Yilmaz, for freelancers and small businesses.</p>
      <p class="about-slogan">Make it easy, not hard.</p>
      <h2>Why Saldwell exists</h2>
      <p>Writing invoices should be quick and still be right. Since 2025, Germany also has mandatory e-invoicing. Many programs are too expensive or too complicated for this, or raise their prices after one year. Saldwell makes it simpler: enter the invoice, let it be checked, done.</p>
      <h2>What we promise</h2>
      <ul>
        <li>The basic version stays free and without ads, with a free account.</li>
        <li>Your invoice data is in your browser and in your account on servers in Germany. No tracking.</li>
        <li>From Plus, coming soon: price fixed for 24 months, cancel monthly, old invoices readable for free for 8 years.</li>
        <li>Answers come from a person, usually on the next working day.</li>
        <li>Made in Germany: based in Berlin, servers in Germany.</li>
      </ul>
      <h2>Contact</h2>
      <p>Hüseyin Surhay Yilmaz - Surhay<br>Kolonnenstraße 8, 10827 Berlin, Germany<br>Email: {MAIL}<br>Or use the <a href="/#kontakt">contact form</a>.</p>
      <p>All provider details are in the <a href="/imprint/">legal notice</a>.</p>"""),
"contact": ("Contact", "How to reach Saldwell: email kontakt@saldwell.com, phone, address in Berlin and a link to the contact form. Usually an answer on the next working day.", f"""
      <h1>Contact</h1>
      <p class="lead">Questions about Saldwell or e-invoicing? Write to us. Answers come from a person, usually on the next working day.</p>
      <h2>Email</h2>
      <p>{MAIL}</p>
      <h2>Contact form</h2>
      <p>The quickest way is the <a href="/#kontakt">contact form on the home page</a>.</p>
      <h2>Phone</h2>
      <p>{TEL}</p>
      <h2>Address</h2>
      <p>Hüseyin Surhay Yilmaz - Surhay<br>Kolonnenstraße 8<br>10827 Berlin<br>Germany</p>
      <p>More about us is on <a href="/about/">About us</a>, all provider details in the <a href="/imprint/">legal notice</a>.</p>"""),
},
"tr": {
"imprint": ("Künye", "Saldwell künyesi: sağlayıcı, iletişim ve yasal bilgiler.", f"""
      <h1>Künye</h1>
      <h2>Alman Dijital Hizmetler Yasası (DDG) § 5 uyarınca bilgiler</h2>
      <p>{ADDR_TR}</p>
      <p>Saldwell, Hüseyin Surhay Yilmaz - Surhay firmasının bir ürünüdür.</p>
      <h2>İletişim</h2>
      <p>Telefon: {TEL}<br>E-posta: {MAIL}</p>
      <h2>KDV kimlik numarası</h2>
      <p>Alman Katma Değer Vergisi Kanunu § 27 a uyarınca KDV kimlik numarası: DE460132065</p>
      <h2>MStV § 18 (2) uyarınca editoryal içerikten sorumlu kişi</h2>
      <p>Bu web sitesinin editoryal içeriğinden, özellikle <a href="/tr/rehber/">rehberden</a> sorumlu kişi:<br>Hüseyin Surhay Yilmaz, Kolonnenstraße 8, 10827 Berlin, Almanya</p>
      <h2>Tüketici uyuşmazlıklarının çözümü (VSBG § 36)</h2>
      <p>Bir tüketici hakem kurulu önündeki uyuşmazlık çözüm süreçlerine katılmaya istekli değiliz ve yükümlü de değiliz.</p>
      <h2>İçerik sorumluluğu</h2>
      <p>Bu web sitesinin içeriğini özenle hazırlıyoruz. Ancak doğruluğu, eksiksizliği ve güncelliği için garanti veremeyiz. Rehberdeki yazılar ve e-faturaya ilişkin tüm bilgiler, belirtilen tarih itibarıyla genel bilgilerdir; vergi veya hukuk danışmanlığı yerine geçmez.</p>
      <p>Kendi içeriklerimizden genel yasalara göre sorumluyuz. İletilen veya saklanan üçüncü taraf bilgilerini denetleme konusunda genel bir yükümlülük yoktur (Dijital Hizmetler Yasası olarak bilinen (AB) 2022/2065 sayılı Tüzüğün 8. maddesi ile DDG § 7 (1)). Bir hukuka aykırılıktan haberdar olduğumuz anda ilgili içeriği derhal kaldırırız.</p>
      <h2>Bağlantılar için sorumluluk</h2>
      <p>Bu web sitesi, içeriğini etkileyemediğimiz harici web sitelerine bağlantılar içerir. Bu içeriklerden ilgili sağlayıcı sorumludur. Bağlantı verildiği sırada herhangi bir hukuka aykırılık görülmemiştir. Hukuka aykırılıklardan haberdar olursak bu bağlantıları derhal kaldırırız.</p>
      <h2>Telif hakkı</h2>
      <p>Bu web sitesindeki metinler, tasarım ve logo Alman telif hukukuna tabidir. Yasal sınırların dışındaki her türlü kullanım iznimize bağlıdır.</p>
      <p class="hint">Son güncelleme: 4 Aralık 2026</p>"""),
"privacy": ("Gizlilik politikası", "Saldwell gizlilik politikası: çerez yok, takip yok, hangi verileri işlediğimiz ve haklarınız.", f"""
      <h1>Gizlilik politikası</h1>
      <p class="lead">Kısaca: Bu web sitesi çerez kullanmaz, takip yapmaz ve üçüncü taraflardan hiçbir şey yüklemez. Yalnızca sitenin çalışması için teknik olarak gerekli olanı ve bize kendiniz gönderdiklerinizi, örneğin iletişim formu, bekleme listesi veya Saldwell hesabınız üzerinden, işleriz.</p>

      <h2>1. Veri sorumlusu</h2>
      <p>{ADDR_TR}<br>Telefon: {TEL}<br>E-posta: {MAIL}</p>
      <p>Yasal olarak bir veri koruma görevlisi atanması gerekmez ve atanmamıştır.</p>

      <h2>2. Barındırma ve sunucu günlük dosyaları</h2>
      <p>Bu web sitesi Hostinger International Ltd., 61 Lordou Vironos Street, 6023 Larnaka, Kıbrıs tarafından barındırılır. Sunucu, Hostinger’ın Frankfurt am Main’daki (Almanya) veri merkezinde bulunur. Her ziyarette sunucu otomatik olarak şu verileri işler: IP adresi, tarih ve saat, açılan sayfa veya dosya, aktarılan veri miktarı, durum kodu, yönlendiren URL ile tarayıcı ve işletim sistemi.</p>
      <p>Amaç, web sitesini sunmak ve örneğin saldırıları önleyerek güvenli ve kararlı çalışmasını sağlamaktır. Hukuki dayanak GDPR md. 6 (1) (f)’dir; meşru menfaatimiz güvenli ve hatasız işletimdir. Hostinger’ın açıklamasına göre erişim günlükleri en fazla 7 gün saklanır ve ardından otomatik olarak silinir. Hostinger ile GDPR md. 28 uyarınca bir veri işleme sözleşmesi yapılmıştır.</p>
      <p><strong>Üçüncü ülkelere aktarım:</strong> Hostinger web sitesini kendi dağıtım sunucuları ağı (içerik dağıtım ağı, CDN) üzerinden sunar. İsteğiniz, AB dışında da olabilecek, size yakın bir sunucu üzerinden işlenebilir. Hostinger ayrıca, aralarında ABD merkezli sağlayıcıların da bulunduğu alt işleyenler kullanır. AB Komisyonu’nun yeterlilik kararı bulunmayan ülkelere aktarımlar için AB Komisyonu’nun standart sözleşme maddeleri (GDPR md. 46 (2) (c)) geçerlidir; bunlar Hostinger ile yapılan veri işleme sözleşmesinin parçasıdır.</p>
      <p><strong>Test ortamı test.saldwell.com:</strong> test.saldwell.com adresinde uygulamanın bir sonraki sürümü için bir test ortamı işletiyoruz. Bu ortam da Hostinger’da çalışır, herkese açık olarak tanıtılmaz ve müşterilere yönelik değildir. Orada gerçek müşteri verisi işlemeyiz. Açıldığında yukarıda açıklanan bağlantı verilerinin aynısı oluşur. Ayrıca uygulama, hataları bulabilmemiz için her isteği kaydeder (IP adresi, açılan adres, durum kodu ve yanıt süresi). Burada da hukuki dayanak GDPR md. 6 (1) (f)’dir.</p>

      <h2>3. Şifreleme</h2>
      <p>Bu web sitesi yalnızca şifreli bir bağlantı (TLS/HTTPS) üzerinden sunulur.</p>

      <h2>4. Çerez yok, takip yok</h2>
      <p>Çerez, analiz veya pazarlama araçları ve sosyal medya eklentileri kullanmıyoruz. Yazı tipleri, görseller ve betikler kendi sunucumuzdan yüklenir.</p>
      <p>Bu yüzden çerez bildirimi (cookie banner) da yoktur: Cihazınızda, istediğiniz bir işlev için kesinlikle gerekli olmayan hiçbir şey saklamayız (TDDDG § 25 (2) no. 2) ve web sitesini ziyaret ettiğinizde reklam veya analiz hizmetlerine veri aktarılmaz. İstisnalar Saldwell hesabınız (bkz. bölüm 7) ve yalnızca işletmecinin kullandığı, parolayla korunan /intern/ dahili alanıdır: Orada sunucu, yalnızca işletmeci giriş yaptığında teknik olarak gerekli bir oturum çerezi (sw_admin) ayarlar. Bu çerez yalnızca bu alan için geçerlidir, girişi kötüye kullanıma karşı korur ve tarayıcı kapatıldığında silinir. Web sitesinin herkese açık sayfalarında çerez kullanmayız.</p>

      <h2>5. Tarayıcınızda saklanan ayar</h2>
      <p>Tasarımı açık veya koyu olarak değiştirirseniz bu seçimi tarayıcınızın yerel depolamasında (Local Storage, anahtar “saldwell-theme”) saklarız. Bize gönderilmez. Bu saklama, istediğiniz işlev için kesinlikle gereklidir (TDDDG § 25 (2) no. 2). Tarayıcı ayarlarından istediğiniz zaman silebilirsiniz.</p>

      <h2 id="kontakt">6. İletişim formu, e-posta ve telefon</h2>
      <p><strong>İletişim formu:</strong> Bu web sitesindeki form üzerinden bize yazarsanız adınızı, e-posta adresinizi, mesajınızı, seçilen dili ve zamanı işleriz. Bilgiler, barındırma sağlayıcımız Hostinger’ın sunucusu (bkz. bölüm 2) üzerinden e-posta olarak kontakt@saldwell.com posta kutumuza iletilir. Mesajı web sitesinin kendisinde saklamayız.</p>
      <p>Kötüye kullanımı önlemek için sunucu, bir bağlantıdan saatte kaç mesaj geldiğini sayar. Bunun için yalnızca IP adresi ve saatten oluşturulan, geri döndürülemeyen bir sayı (hash) en fazla iki saat saklanır. Görünmeyen bir alan da otomatik spam mesajlarını tanımaya yardımcı olur. Hukuki dayanak GDPR md. 6 (1) (f)’dir; meşru menfaatimiz güvenli ve spamsız işletimdir.</p>
      <p><strong>E-posta ve telefon:</strong> Bizimle doğrudan iletişime geçerseniz bilgilerinizi (örneğin ad, e-posta adresi, telefon numarası ve talebinizin içeriği) aynı şekilde işleriz.</p>
      <p><strong>Hukuki dayanak ve saklama süresi:</strong> Talebiniz bir sözleşme veya sözleşme öncesi önlemlerle ilgiliyse hukuki dayanak GDPR md. 6 (1) (b)’dir. Diğer tüm durumlarda işleme, formdaki onay kutusuyla verdiğiniz rızaya (GDPR md. 6 (1) (a)) ve talepleri yanıtlama konusundaki meşru menfaatimize (GDPR md. 6 (1) (f)) dayanır. Rızanızı, örneğin kontakt@saldwell.com adresine e-posta göndererek, gelecekte geçerli olmak üzere istediğiniz zaman geri alabilirsiniz. Talebiniz sonuçlandığında ve yasal saklama yükümlülükleri (örneğin ticaret ve vergi hukukuna göre iş yazışmaları için) engel olmadığında talebinizi sileriz.</p>
      <p>Size yanıt verebilmemiz için ad, e-posta adresi ve mesaj gereklidir. Bu bilgiler olmadan talebinizi form üzerinden işleme alamayız.</p>

      <h2>7. saldwell.com/app adresindeki fatura uygulaması ve Saldwell hesabı</h2>
      <p>Uygulamada faturaları ücretsiz bir Saldwell hesabıyla oluşturursunuz. Uygulama bu web sitesiyle aynı sunucudan sunulur (bkz. bölüm 2).</p>
      <p><strong>Hesap:</strong> Hesabınız için e-posta adresinizi, parolanızı (yalnızca karma değer olarak saklanır, asla düz metin olarak değil), seçtiğiniz dili ve kayıt ile onay zamanlarını işleriz. E-posta adresinizi onaylamak ve parolanızı sıfırlamak için size {MAIL} posta kutusundan e-posta göndeririz. Giriş yaptıktan sonra sunucu, oturumunuzu açık tutan teknik olarak gerekli bir oturum çerezi ayarlar. Çerez son ziyaretinizden 30 gün sonra geçerliliğini yitirir ve çıkış yaptığınızda silinir. Her oturum için tarayıcı kimliğini (user agent) ve IP adresinizin takma adlandırılmış bir karma değerini saklarız.</p>
      <p><strong>Hesaptaki fatura verileri:</strong> Hesabınızla uygulama firma bilgilerinizi, ayarlarınızı, müşterilerinizi ve faturalarınızı Hostinger’in Frankfurt am Main’deki sunucusunda bir veritabanında saklar (bkz. bölüm 2). Free planında ayda en fazla 3 tamamlanmış fatura hesapta yedeklenir, Plus’ta 200, Pro’da 800.</p>
      <p><strong>Hukuki dayanak ve saklama süresi:</strong> Hesabın ve içindeki verilerin saklanmasının hukuki dayanağı kullanım sözleşmesinin ifasıdır (GDPR md. 6 (1) (b)), oturum çerezi için TDDDG § 25 (2) no. 2’dir. Tarayıcı kimliğini ve IP karma değerini kötüye kullanımı önlemek için saklarız (GDPR md. 6 (1) (f); meşru menfaatimiz güvenli işletimdir). Verileri hesabınız var olduğu sürece saklarız. Hesabınızın silinmesini istiyorsanız {MAIL} adresine yazın.</p>
      <p><strong>Tarayıcıda saklama:</strong> Uygulama faturalarınızı, müşterilerinizi ve ayarlarınızı (açık veya koyu tasarım seçimi dahil) ayrıca tarayıcınızda yerel olarak saklar (Local Storage; tamamlanmış faturaların değiştirilmemiş orijinalleri ayrıca tarayıcı veritabanı IndexedDB’de). Uygulamanın yeni bir sürümünün olup olmadığını anlamak için uygulama ayrıca kısa süreliğine oturum depolamasında (Session Storage) bir sürüm numarası tutar; bu, sekmeyi kapattığınızda silinir. Yerel verileri, tarayıcınızda saldwell.com için site verilerini kaldırarak istediğiniz zaman silebilirsiniz. Hesabınızdaki veriler bundan etkilenmez. Yerel saklamanın hukuki dayanağı TDDDG § 25 (2) no. 2’dir, çünkü istediğiniz işlev için kesinlikle gereklidir.</p>
      <p>Bazı kolaylık işlevleri harici hizmetleri doğrudan tarayıcınızdan çağırır. Bu sırada IP adresiniz ilgili sağlayıcıya iletilir. Hukuki dayanak GDPR md. 6 (1) (f)’dir (rahat ve hatasız veri girişi konusundaki menfaatimiz), konum için ise rızanızdır (aşağıya bakın).</p>
      <ul>
        <li><strong>Adres önerileri:</strong> Bir adres yazdığınızda, girdiğiniz metin uygun adresleri önermek için Photon’a (komoot GmbH, Potsdam, Almanya; veriler OpenStreetMap’ten) gönderilir. Yakındaki sokakların önce görünmesi için uygulama ayrıca ayarlardaki kendi işyeri adresinizin posta kodunu ve yerini Photon’a gönderir.</li>
        <li><strong>Konum (yalnızca rızanızla):</strong> Uygulama konumunuzu yalnızca uygulamada “Standort freigeben” (Share location) düğmesine basarsanız veya ayarlardaki anahtarı açarsanız ve ardından tarayıcınızın sorusuna izin verirseniz okur. Konumu yaklaşık 1 km’ye yuvarlar ve yakınınızdaki sokakların önce görünmesi için adres ararken bu noktayı Photon’a gönderir. Konum saklanmaz, tarayıcınızın belleğinde en fazla 15 dakika tutulur. Yalnızca tercihiniz (anahtar açık veya kapalı) Local Storage’da saklanır. Hukuki dayanak rızanızdır (GDPR md. 6 (1) (a), TDDDG § 25 (1)). Rızanızı istediğiniz zaman geri alabilirsiniz: uygulamada Einstellungen → Daten (Settings → Data) altındaki anahtarla veya tarayıcınızda saldwell.com için konum iznini kaldırarak.</li>
        <li><strong>Posta koduna göre yer:</strong> Girdiğiniz posta kodu OpenPLZ API’ye (openplzapi.org, Almanya) gönderilir.</li>
        <li><strong>Döviz kurları:</strong> Yabancı para birimindeki faturalarda yalnızca para birimi ve tarih, Avrupa Merkez Bankası referans kurlarını sağlayan Frankfurter API’ye (api.frankfurter.dev) gönderilir. Fatura verileri aktarılmaz.</li>
      </ul>
      <p>Uygulamanın önceki bir sürümüne ayrıca GitHub Pages üzerinden surhay276.github.io adresinden ulaşılabilir (GitHub B.V., Amsterdam, Hollanda; ana şirket GitHub, Inc., ABD). Bu adresi açan kişinin IP adresini GitHub işler; bu sırada AB Komisyonu’nun yeterlilik kararına (AB-ABD Veri Gizliliği Çerçevesi) dayanarak ABD’ye aktarım gerçekleşebilir.</p>

      <h2 id="rechte">8. Haklarınız</h2>
      <p>İstediğiniz zaman şu haklara sahipsiniz:</p>
      <ul>
        <li>saklanan verileriniz hakkında bilgi alma (GDPR md. 15)</li>
        <li>yanlış verilerinizin düzeltilmesi (GDPR md. 16)</li>
        <li>silme (GDPR md. 17)</li>
        <li>işlemenin kısıtlanması (GDPR md. 18)</li>
        <li>veri taşınabilirliği (GDPR md. 20)</li>
        <li>GDPR md. 6 (1) (f)’ye dayanan işlemelere itiraz (GDPR md. 21)</li>
        <li>rızanızın gelecekte geçerli olmak üzere geri alınması (GDPR md. 7 (3)), örneğin bekleme listesi için</li>
      </ul>
      <p>Bunun için bize {MAIL} adresinden yazmanız yeterli.</p>
      <p>Ayrıca bir veri koruma denetim makamına şikâyette bulunabilirsiniz (GDPR md. 77). Bizden sorumlu makam, Berlin Veri Koruma ve Bilgi Edinme Özgürlüğü Görevlisidir (Berliner Beauftragte für Datenschutz und Informationsfreiheit), Alt-Moabit 59-61, 10555 Berlin, Almanya.</p>

      <h2>9. Veri sağlama yükümlülüğü, otomatik kararlar</h2>
      <p>Bize kişisel veri sağlama yükümlülüğünüz yoktur. Ancak teknik olarak gerekli bağlantı verileri olmadan web sitesi görüntülenemez. Uygulamada fatura oluşturmak için bir hesaba ihtiyacınız vardır. E-posta adresi ve parola olmadan hesabı açamayız. Otomatik karar verme veya profil oluşturma yapılmaz.</p>

      <h2 id="warteliste">10. Plus ve Pro için bekleme listesi (e-posta onaylı)</h2>
      <p><strong>Amaç:</strong> Bekleme listesine kaydolursanız Plus veya Pro başladığı anda size yazarız ve kurucu fiyatı için sıradaki yerinizi kaydederiz. Bilgilerinizi genel reklam gibi başka amaçlarla kullanmayız.</p>
      <p><strong>Hangi veriler:</strong> adınız, e-posta adresiniz, seçilen plan (Plus, Pro veya “henüz emin değilim”) ve belirttiyseniz aylık mı yıllık mı ödemek istediğiniz, dil, kayıt, onay ve varsa abonelikten çıkış zamanları, rıza metninin sürümü, listedeki sıranız ve IP adresinizin takma adlandırılmış bir kontrol değeri. Kontrol değerini gizli bir anahtarla (HMAC) oluştururuz; bunun için IP adresinizin kendisini saklamayız.</p>
      <p><strong>Onay (çift onay):</strong> Kaydolduktan sonra bir onay bağlantısı içeren bir e-posta alırsınız. Ancak bu bağlantıya tıkladığınızda listeye girersiniz. Bağlantı 7 gün geçerlidir. Bağlantıdaki koddan yalnızca geri döndürülemeyen bir hash değeri saklarız.</p>
      <p><strong>Kötüye kullanıma karşı koruma:</strong> Sunucu, bağlantı başına ve e-posta adresi başına kayıt denemelerini sayar. Bunun için yalnızca en geç bir gün sonra silinen takma adlandırılmış kontrol değerleri saklar. Görünmeyen bir alan da otomatik kayıtları tanımaya yardımcı olur.</p>
      <p><strong>Hukuki dayanak:</strong> Kayıt ve başlangıç e-postaları, formdaki onay kutusunu işaretleyerek ve onay bağlantısına tıklayarak verdiğiniz rızaya (GDPR md. 6 (1) (a)) dayanır. Zamanlar, rıza metninin sürümü ve IP kontrol değeri rızanın kanıtlanmasına (GDPR md. 7 (1)) ve kayıt denemelerinin sayılmasıyla birlikte kötüye kullanımın önlenmesine hizmet eder. Bunun hukuki dayanağı GDPR md. 6 (1) (f)’dir; meşru menfaatimiz rızaları kanıtlayabilmek ve başkaları adına yapılan kayıtları ve spamı önlemektir.</p>
      <p><strong>Saklama ve gönderim:</strong> Bilgiler, barındırma sağlayıcımız Hostinger’ın sunucusundaki bir MySQL veritabanında tutulur (bkz. bölüm 2). E-postaları Hostinger’ın e-posta hizmeti (Mail API) üzerinden kontakt@saldwell.com posta kutusundan göndeririz. Her kayıt ve onayda işletmeci (bkz. künye), listeyi takip edebilmesi için ad, e-posta adresi ve plan içeren kısa bir e-posta alır. Tüm kayıtların genel görünümüne yalnızca o, e-posta adresi ve parolayla erişebilir. Verilerinizi üçüncü taraflara aktarmayız ve satmayız. E-postalarımızı açıp açmadığınızı ölçmeyiz ve izleme pikseli kullanmayız. Onay ve abonelikten çıkış bağlantıları dışında hiçbir tıklamayı değerlendirmeyiz. Toplu e-postalarda, kimse bir e-postayı iki kez almasın diye hangi kaydın hangi e-postayı ne zaman aldığını saklarız (GDPR md. 6 (1) (f)).</p>
      <p><strong>Saklama süresi:</strong> Onaylanmamış kayıtları, onay bağlantısının 7 günlük süresi dolar dolmaz otomatik olarak sileriz. Onaylanmış kayıtları, abonelikten çıkana kadar, en fazla Plus ve Pro’nun başlamasından 6 ay sonrasına kadar saklarız. Abonelikten çıkarsanız adınızı, e-posta adresinizi ve IP kontrol değerini hemen sileriz. Geriye yalnızca sizinle bağlantısı olmayan bir kayıt (plan, dil, zamanlar, sıra) kalır; böylece kurucu fiyatı için sıralama doğru kalır.</p>
      <p><strong>Geri alma:</strong> Rızanızı istediğiniz zaman gelecekte geçerli olmak üzere geri alabilirsiniz: e-postalarımızın her birindeki abonelikten çıkış bağlantısıyla veya {MAIL} adresine kısa bir mesajla. Kayıt isteğe bağlıdır. Ad ve e-posta adresi olmadan sizi listeye ekleyemeyiz.</p>

      <h2 id="e-rechnung-lesen">11. E-fatura görüntüleyici</h2>
      <p>Ücretsiz e-fatura görüntüleyiciyle (<a href="/tr/e-fatura-goruntule/">saldwell.com/tr/e-fatura-goruntule</a>, Almanca olarak /de/e-rechnung-lesen/ ve İngilizce olarak /e-invoice-viewer/ adresinde) XRechnung ve ZUGFeRD dosyalarını görüntüleyebilirsiniz. Seçtiğiniz dosya yalnızca tarayıcınızda yerel olarak işlenir. Bize veya üçüncü taraflara yüklenmez ve hiçbir yerde, tarayıcınızın depolamasında bile saklanmaz. Sayfayı kapattığınız veya yenilediğiniz anda dosya oradan kaybolur.</p>
      <p>Sayfa açıldığında yalnızca sunucu günlük dosyalarındaki olağan bağlantı verileri oluşur (bkz. bölüm 2).</p>

      <h2>12. Değişiklikler</h2>
      <p>Web sitesi veya hukuki durum değiştiğinde bu gizlilik politikasını uyarlarız. Burada yayımlanan güncel sürüm geçerlidir.</p>
      <p class="hint">Son güncelleme: 5 Aralık 2026</p>"""),
"terms": ("Kullanım koşulları", "Ücretsiz Saldwell fatura uygulaması için kullanım koşulları.", f"""
      <h1>Kullanım koşulları</h1>
      <p class="lead">saldwell.com/app ve saldwell.de/app adresindeki Saldwell uygulamasının ücretsiz kullanımı için.</p>
      <h2>1. Sağlayıcı ve kapsam</h2>
      <p>Sağlayıcı: Hüseyin Surhay Yilmaz - Surhay, Kolonnenstraße 8, 10827 Berlin, Almanya, bkz. <a href="/tr/kunye/">künye</a>. Bu koşullar ücretsiz web uygulaması için geçerlidir. Planlanan ücretli Plus ve Pro planları için, başlamadan önce yayımlayacağımız ayrı koşullar geçerli olacaktır.</p>
      <h2>2. Uygulamanın sundukları</h2>
      <p>Uygulamayla faturaları PDF ve e-fatura (XRechnung, ZUGFeRD) olarak oluşturursunuz. Kullanım ücretsizdir. Bunun için ücretsiz bir Saldwell hesabına ihtiyacınız vardır. Uygulama verilerinizi tarayıcınızda ve Hostinger’in Frankfurt am Main’deki sunucularında bulunan hesabınızda saklar. Free planında hesapta ayda en fazla 3 tamamlanmış faturayı yedekler. Ayrıntılar <a href="/tr/gizlilik/">gizlilik politikasında</a> yer alır. Uygulamanın sürekli erişilebilir olması için çaba gösteririz, ancak bunu garanti edemeyiz. İşlevleri geliştirebilir, değiştirebilir veya sonlandırabiliriz.</p>
      <h2>3. Sizin sorumluluğunuz</h2>
      <ul>
        <li>Bilgilerinizin ve faturalarınızın doğruluğundan siz sorumlusunuz. Uygulamadaki kontrol yardımcı olur, ancak vergi danışmanlığının yerini tutmaz.</li>
        <li>Yalnızca tarayıcınızda bulunan veriler, örneğin tarama geçmişinizi sildiğinizde veya cihaz değiştirdiğinizde kaybolabilir. Bu yüzden düzenli olarak yedek alın (Einstellungen → Daten / Settings → Data).</li>
        <li>Faturalarınız için yasal saklama yükümlülüklerini, örneğin oluşturulan PDF ve XML dosyalarını arşivleyerek, kendiniz yerine getirirsiniz.</li>
        <li>Uygulamayı hukuka aykırı amaçlarla kullanmayın.</li>
      </ul>
      <h2>4. Sorumluluk</h2>
      <p>Kasıt ve ağır ihmal hâlinde, hayata, vücuda veya sağlığa zarar verilmesi durumunda ve Alman Ürün Sorumluluğu Kanunu kapsamında sınırsız sorumluyuz. Bunun dışında, uygulamanın ücretsiz kullanımı için sorumluluğumuz yasaların izin verdiği ölçüde hariç tutulmuştur.</p>
      <h2>5. Değişiklikler</h2>
      <p>Bu koşulları, örneğin yasalar veya uygulama değiştiğinde, uyarlayabiliriz. Güncel sürüm her zaman bu sayfadadır.</p>
      <h2>6. Uygulanacak hukuk</h2>
      <p>Alman hukuku geçerlidir. İkamet ettiğiniz ülkenin emredici tüketici koruma hükümleri saklıdır.</p>
      <p class="hint">Son güncelleme: 5 Aralık 2026</p>"""),
"about": ("Hakkımızda", "Saldwell, serbest çalışanlar ve küçük işletmeler için Berlin’den bir fatura uygulamasıdır. Arkasında kim var ve neler vaat ediyoruz.", f"""
      <h1>Hakkımızda</h1>
      <p class="lead">Saldwell, Berlin’den bir fatura uygulamasıdır. Hüseyin Surhay Yilmaz tarafından, serbest çalışanlar ve küçük işletmeler için geliştirildi.</p>
      <p class="about-slogan" lang="en">Make it easy, not hard.</p>
      <h2>Saldwell neden var</h2>
      <p>Fatura yazmak hızlı olmalı ve yine de doğru olmalı. 2025’ten beri Almanya’da e-fatura zorunluluğu da var. Birçok program bunun için fazla pahalı, fazla karmaşık ya da bir yıl sonra fiyatlarını artırıyor. Saldwell işi kolaylaştırır: faturayı girin, kontrol ettirin, bitti.</p>
      <h2>Vaatlerimiz</h2>
      <ul>
        <li>Temel sürüm, ücretsiz bir hesapla, ücretsiz ve reklamsız kalır.</li>
        <li>Fatura verileriniz tarayıcınızda ve Almanya’daki sunucularda bulunan hesabınızdadır. Takip yok.</li>
        <li>Plus ile, yakında: fiyat 24 ay sabit, aylık iptal edilebilir, eski faturalar 8 yıl ücretsiz okunabilir.</li>
        <li>Yanıtları bir insan verir, genellikle bir sonraki iş günü.</li>
        <li>Made in Germany: merkez Berlin’de, sunucular Almanya’da.</li>
      </ul>
      <h2>İletişim</h2>
      <p>Hüseyin Surhay Yilmaz - Surhay<br>Kolonnenstraße 8, 10827 Berlin, Almanya<br>E-posta: {MAIL}<br>Ya da <a href="/tr/#kontakt">iletişim formunu</a> kullanın.</p>
      <p>Sağlayıcıya ilişkin tüm bilgiler <a href="/tr/kunye/">künyede</a> yer alır.</p>"""),
"contact": ("İletişim", "Saldwell’e nasıl ulaşırsınız: e-posta kontakt@saldwell.com, telefon, Berlin’deki adres ve iletişim formuna bağlantı. Genellikle bir sonraki iş günü yanıt.", f"""
      <h1>İletişim</h1>
      <p class="lead">Saldwell veya e-fatura hakkında sorularınız mı var? Bize yazın. Yanıtları bir insan verir, genellikle bir sonraki iş günü.</p>
      <h2>E-posta</h2>
      <p>{MAIL}</p>
      <h2>İletişim formu</h2>
      <p>En hızlı yol <a href="/tr/#kontakt">ana sayfadaki iletişim formudur</a>.</p>
      <h2>Telefon</h2>
      <p>{TEL}</p>
      <h2>Adres</h2>
      <p>Hüseyin Surhay Yilmaz - Surhay<br>Kolonnenstraße 8<br>10827 Berlin<br>Almanya</p>
      <p>Hakkımızda daha fazlası <a href="/tr/hakkimizda/">Hakkımızda</a> sayfasında, sağlayıcıya ilişkin tüm bilgiler <a href="/tr/kunye/">künyede</a>.</p>"""),
},
}


def switcher(paths: tuple[str, str, str], current: str) -> str:
    rows = []
    for code, href, flag, label in (("de", paths[0], "de", "Deutsch"), ("en", paths[1], "gb", "English"), ("tr", paths[2], "tr", "Türkçe")):
        cur = ' aria-current="true"' if code == current else ""
        base = BASE_DE if code == "de" else BASE
        rows.append(f'            <li><a href="{base}{href}" hreflang="{code}" lang="{code}"{cur}><img src="/assets/img/flag-{flag}.svg" alt="" width="20" height="14">{label}</a></li>')
    return '<ul class="lang-menu">\n' + "\n".join(rows) + "\n          </ul>"


def alternates(paths: tuple[str, str, str]) -> str:
    de, en, tr = paths
    return (f'  <link rel="alternate" hreflang="de" href="{BASE_DE}{de}">\n'
            f'  <link rel="alternate" hreflang="en" href="{BASE}{en}">\n'
            f'  <link rel="alternate" hreflang="tr" href="{BASE}{tr}">\n'
            f'  <link rel="alternate" hreflang="x-default" href="{BASE}{en}">\n')


def robots_of(de_file: str) -> str:
    html = (ROOT / de_file.lstrip("/")).read_text(encoding="utf-8")
    m = re.search(r'<meta name="robots" content="([^"]+)">', html)
    return m.group(1) if m else "index, follow"


def build(lang: str, key: str) -> None:
    paths = PAGES[key]
    url = paths[1] if lang == "en" else paths[2]
    title, desc, body = TEXT[lang][key]
    shell = (ROOT / SHELL[lang]).read_text(encoding="utf-8")
    head_start = shell.index("<title>")
    head_end = shell.index('  <link rel="preload"')
    head = (f"<title>{title} | Saldwell</title>\n"
            f'  <meta name="description" content="{desc}">\n'
            f'  <meta name="robots" content="{robots_of(paths[0])}">\n'
            f'  <link rel="canonical" href="{BASE}{url}">\n'
            + alternates(paths) +
            '  <meta name="theme-color" content="#0F6E63">\n'
            '  <link rel="icon" href="/favicon.svg" type="image/svg+xml">\n'
            '  <link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">\n'
            '  <meta property="og:type" content="website">\n'
            f'  <meta property="og:locale" content="{LOCALE[lang]}">\n'
            '  <meta property="og:site_name" content="Saldwell">\n'
            f'  <meta property="og:title" content="{title} | Saldwell">\n'
            f'  <meta property="og:url" content="{BASE}{url}">\n')
    html = shell[:head_start] + head + shell[head_end:]
    # nur gemeinsame Styles und Skripte, keine seitenspezifischen Dateien und kein Schema der Vorlage
    html = re.sub(r'  <link rel="stylesheet" href="/css/pages/[^"]+">\n', "", html)
    html = re.sub(r'  <script src="/js/(?!theme\.js|site\.js)[^"]+"[^>]*></script>\n', "", html)
    html = re.sub(r'  <script type="application/ld\+json">.*?</script>\n', "", html, flags=re.S)
    html = re.sub(r'<ul class="lang-menu">.*?</ul>', lambda _: switcher(paths, lang), html, count=1, flags=re.S)
    note = NOTE[lang].format(de=paths[0])
    main = f'<main id="main" class="legal">\n    <div class="wrap">{body}\n      {note}\n    </div>\n  </main>'
    html = re.sub(r'<main id="main"[^>]*>.*?</main>', lambda _: main, html, count=1, flags=re.S)
    out = ROOT / url.strip("/") / "index.html"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding="utf-8")


def link_german(key: str) -> None:
    paths = PAGES[key]
    f = ROOT / paths[0].lstrip("/")
    html = f.read_text(encoding="utf-8")
    html = re.sub(r'  <link rel="alternate" hreflang="[^"]+" href="[^"]+">\n', "", html)
    html = re.sub(r'(  <link rel="canonical" href="[^"]+">\n)', lambda m: m.group(1) + alternates(paths), html, count=1)
    html = re.sub(r'<ul class="lang-menu">.*?</ul>', lambda _: switcher(paths, "de"), html, count=1, flags=re.S)
    html = re.sub(r'<link rel="canonical" href="[^"]+">', f'<link rel="canonical" href="{BASE_DE}{paths[0]}">', html, count=1)
    f.write_text(html, encoding="utf-8")


def main() -> None:
    for key in PAGES:
        link_german(key)
        for lang in ("en", "tr"):
            build(lang, key)
    print(f"{len(PAGES) * 2} Übersetzungen gebaut, {len(PAGES)} deutsche Seiten verknüpft")


if __name__ == "__main__":
    main()
