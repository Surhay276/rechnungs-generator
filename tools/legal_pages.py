#!/usr/bin/env python3
"""Baut die englischen und türkischen Fassungen der Rechts- und Info-Seiten
(Impressum, Datenschutz, Nutzungsbedingungen, Widerrufsbelehrung, Über uns, Kontakt) und verknüpft
alle drei Sprachen (Sprachumschalter, hreflang).

Deutsch ist die verbindliche Fassung (Dateien im Wurzelordner, z. B. impressum.html).
Ändert sich dort der Inhalt, die Übersetzung hier in TEXT nachziehen und dann ausführen:

    python3 tools/legal_pages.py && python3 tools/subpages.py
"""
from __future__ import annotations

import pathlib
import re

from legal_texts_avv import PAGES_AVV, TEXT_AVV

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = "https://saldwell.com"
BASE_DE = "https://saldwell.de"  # deutsche Seiten laufen unter saldwell.de

# Seite: deutsche Datei, englischer Pfad, türkischer Pfad
PAGES = {
    "imprint": ("/impressum.html", "/imprint/", "/tr/kunye/"),
    "privacy": ("/datenschutz.html", "/privacy/", "/tr/gizlilik/"),
    "terms": ("/nutzungsbedingungen.html", "/terms/", "/tr/kullanim-kosullari/"),
    "withdrawal": ("/widerrufsbelehrung.html", "/withdrawal/", "/tr/cayma-hakki/"),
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
WIDERRUF = "https://app.saldwell.com/konto/widerrufen.html"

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
"privacy": ("Privacy policy", "Privacy policy of Saldwell: no tracking, data in Frankfurt. What we process for your account, invoices, contact and waiting list, and your rights.", f"""
      <h1>Privacy policy</h1>
      <p class="lead">In short: no advertising, no tracking, no analytics cookies. For your Saldwell account we only store what your invoices need, on servers in Frankfurt am Main. We do not sell data or pass it on for advertising.</p>

      <h2>1. Controller</h2>
      <p>{ADDR_EN}<br>Phone: {TEL}<br>Email: {MAIL}</p>
      <p>A data protection officer is not required by law and has not been appointed.</p>
      <p>This policy covers the website (saldwell.com, saldwell.de), the invoicing app with account at app.saldwell.com and the emails we send. You are responsible for the data of your own customers that you store in your account. We process it on your behalf (see <a href="#auftrag">section 10</a>).</p>

      <h2>2. Hosting and server log files</h2>
      <p>The website and the app are hosted by Hostinger International Ltd., 61 Lordou Vironos Street, 6023 Larnaca, Cyprus. The servers are in a Hostinger data centre in Frankfurt am Main, Germany. The database with your account data is there too. With every request, the server automatically processes: IP address, date and time, page or file requested, amount of data transferred, status code, referrer URL, and browser and operating system.</p>
      <p>The purpose is to deliver the website and the app and to keep them secure and stable, for example to fend off attacks. The legal basis is Art. 6 (1) (f) GDPR; our legitimate interest lies in secure and error-free operation. According to Hostinger, access logs are kept for up to 7 days and then deleted automatically. The app also logs every request (IP address, address requested, status code and response time) so that we can detect errors and attacks. We keep these logs for no more than 30 days. We have a data processing agreement with Hostinger under Art. 28 GDPR.</p>
      <p><strong>Transfers to third countries:</strong> Hostinger delivers content through its own network of delivery servers (content delivery network). Your request may run through a server near you, which may also be outside the EU. Hostinger also uses sub-processors, including providers based in the USA. For transfers to countries without an adequacy decision of the European Commission, the European Commission’s standard contractual clauses apply (Art. 46 (2) (c) GDPR); they are part of the data processing agreement with Hostinger.</p>
      <p><strong>Test environment test.saldwell.com:</strong> At test.saldwell.com we run a test environment for the next version of the app. It is not advertised and not meant for customers. We do not process real customer data there. The same connection and log data as described above arise there, on the same legal basis.</p>
      <p><strong>Backups:</strong> We back up the database daily in encrypted form (AES-256-GCM) on the Hostinger server and keep 14 daily and 12 monthly backups. A second encrypted copy is kept for 30 days in a private repository at GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, USA. GitHub cannot read the contents. The transfer to the USA is based on the adequacy decision of the European Commission (EU-US Data Privacy Framework) and on standard contractual clauses. The legal basis is Art. 6 (1) (b) and (f) GDPR; our legitimate interest is protecting your data against loss. Section 10 applies to the data of your customers.</p>

      <h2>3. Encryption</h2>
      <p>The website and the app are delivered exclusively over an encrypted connection (TLS/HTTPS). We never store passwords in plain text, only as a hash (scrypt).</p>

      <h2>4. Cookies and browser storage</h2>
      <p><strong>Website:</strong> On the public pages of the website we set no cookies and use no analytics or marketing tools and no social media plugins. Fonts, images and scripts are loaded from our own server. If you switch the design to light or dark or choose monthly or yearly billing on the pricing pages, we store this choice in your browser’s local storage (keys “saldwell-theme” and “saldwell-billing”). It is not sent to us.</p>
      <p><strong>App and account:</strong> After you sign in, the server sets a single, strictly necessary session cookie (“__Host-sw_sitzung”) that keeps you signed in. It only contains a random identifier, expires 30 days after your last visit and is deleted when you sign out. What else the app stores in your browser is described in <a href="#browser">section 13</a>.</p>
      <p><strong>Internal area:</strong> In the password-protected area under /intern/, used only by the operator, the server sets a session cookie (sw_admin) at sign-in. It is deleted when you close the browser.</p>
      <p>This storage is strictly necessary for the function you requested (§ 25 (2) no. 2 TDDDG). That is why there is no cookie banner. You can delete cookies and site data at any time in your browser settings; you will then be signed out.</p>

      <h2 id="kontakt">5. Contact form, email and phone</h2>
      <p><strong>Contact form:</strong> If you write to us through the form on this website, we process your name, your email address, your message, the selected language and the time. The details are forwarded as an email to our mailbox kontakt@saldwell.com via the server of our host Hostinger (see section 2). We do not store the message on the website itself.</p>
      <p>To prevent misuse, the server counts how many messages per hour come from one connection. For this, only a non-reversible number (hash) made from the IP address and the hour is stored for at most two hours. An invisible field also helps to recognise automated spam. The legal basis is Art. 6 (1) (f) GDPR; our legitimate interest is secure, spam-free operation.</p>
      <p><strong>Email and phone:</strong> If you contact us directly, we process your details (for example name, email address, phone number and the content of your enquiry) in the same way.</p>
      <p><strong>Legal basis and storage period:</strong> If your enquiry relates to a contract or pre-contractual measures, the legal basis is Art. 6 (1) (b) GDPR. In all other cases, processing is based on your consent via the checkbox in the form (Art. 6 (1) (a) GDPR) and on our legitimate interest in answering enquiries (Art. 6 (1) (f) GDPR). You can withdraw your consent at any time with effect for the future, for example by email to kontakt@saldwell.com. We delete your enquiry once it has been dealt with, unless statutory retention obligations (for example for business letters under commercial and tax law) apply.</p>
      <p>Your name, email address and message are needed so that we can reply. Without them we cannot handle your enquiry through the form.</p>

      <h2 id="konto">6. Your Saldwell account</h2>
      <p>You create invoices in the app at app.saldwell.com. You need an account for this; on the Free plan it costs nothing.</p>
      <p><strong>Sign-up:</strong> We process your email address, your password (only as a hash), your chosen language, the times of sign-up and confirmation, and, in the log, when you accepted which version of the terms of use with the data processing agreement and confirmed that you have read this privacy policy. To confirm, we send you an email with a link. Accounts that are not confirmed within 7 days are deleted automatically. If someone tries to sign up again with an address that is already registered, the owner of that address receives a short notice by email.</p>
      <p><strong>Sign-in and sessions:</strong> For each session we store the time, the browser identifier (user agent) and a non-reversible hash of your IP address, not the IP address itself. Expired sessions are deleted automatically. To protect against password guessing, the server counts attempts per IP address and per email address in memory only, without storing them permanently.</p>
      <p><strong>Account emails:</strong> Links to confirm your address, reset your password and change your email address are time-limited. Of the codes in these links we only store a hash and delete it a few days after it expires or is used.</p>
      <p><strong>Log:</strong> We record important events in the account with their time in a log (for example sign-in, change of password or email address, finalising or sending an invoice, data export). It serves security, proof and, for invoices, traceability under the GoBD.</p>
      <p><strong>Legal basis and storage period:</strong> The legal basis for the account is the performance of the contract of use (Art. 6 (1) (b) GDPR). Session data, rate limiting and the log also serve to prevent misuse and to document events (Art. 6 (1) (f) GDPR; our legitimate interest is secure operation). We keep the data as long as your account exists. What happens on deletion is described in <a href="#loeschen">section 12</a>.</p>

      <h2 id="daten">7. Your invoice data in the account</h2>
      <p>In your account the app stores in the database in Frankfurt am Main: your company details (for example name, address, tax number or VAT ID, bank details, logo), settings, customers, invoices, quotes, recurring invoices, payments received, reminders and dunning letters, and your text templates. Finalised invoices are locked together with their unchanged originals (PDF, XML) in an audit-proof archive so that you can meet the retention duties under § 147 AO, § 14b UStG and the GoBD. After that they can no longer be changed, only cancelled.</p>
      <p>How many finalised invoices per month are stored in the account depends on the plan: Free up to 3, Plus up to 200, Pro up to 800.</p>
      <p><strong>Import:</strong> If you upload a backup of the earlier browser app or a customer list (for example from sevdesk or Lexware), we read the file and transfer the data to your account. We do not keep the uploaded file itself.</p>
      <p><strong>Exports:</strong> The archive (ZIP), the DATEV export and your data export are created on request and sent straight to your browser. We do not transfer anything to DATEV or other third parties.</p>
      <p><strong>Invoices for your subscription:</strong> The invoices we issue to you for your subscription are in the app under “Subscription” (see <a href="#zahlung">section 8</a>).</p>
      <p>The legal basis is the performance of the contract of use (Art. 6 (1) (b) GDPR). We use your invoice data for nothing other than running your account and do not analyse it for advertising.</p>

      <h2 id="zahlung">8. Subscription and payment (Stripe)</h2>
      <p><strong>Trial:</strong> Every account can try the Plus plan once for 30 days free of charge, without payment details. For this we only store when the trial ends and whether we reminded you of it by email beforehand. After that the Free plan applies again automatically.</p>
      <p><strong>Payment service provider:</strong> You pay for the Plus and Pro plans through Stripe Payments Europe, Limited, 1 Wilton Park, Wilton Place, Dublin 2, D02 FX04, Ireland (“Stripe”). To pay, we redirect you to a Stripe page. There you enter your name, email address, billing address, your VAT ID if applicable, and your payment details. Depending on your choice, you pay by card, SEPA Direct Debit, Apple Pay, Google Pay, PayPal, Klarna or, for the yearly subscription, by bank transfer. We do not see or store your card or account details. For PayPal, Klarna, Apple Pay and Google Pay, Stripe passes the necessary details to the respective provider, which processes them under its own privacy notice.</p>
      <p>Stripe processes the data partly on our behalf and partly as an independent controller, for example for its regulated payment services and to prevent fraud. In doing so, Stripe also assesses payments automatically. Stripe may transfer data to Stripe group companies in the USA, based on the European Commission’s adequacy decision (EU-US Data Privacy Framework) and on standard contractual clauses. Details are in <a href="https://stripe.com/privacy" rel="noopener">Stripe’s privacy policy</a>.</p>
      <p><strong>What we store:</strong> the identifiers of your customer and subscription records at Stripe, plan, billing interval (monthly or yearly), whether the founder price applies, status and term of the subscription, whether it is cancelled at the end of the term, your billing address with VAT ID, and what you stated when ordering: whether you order as a consumer or as a business and whether the subscription should start immediately. Stripe notifies us of payments, failed payments and refunds.</p>
      <p><strong>Invoices for your subscription:</strong> For every payment and every refund we issue our own invoice or cancellation invoice as an e-invoice (XRechnung and ZUGFeRD). We send it to you by email, and you can download it in the app. We keep these invoices for 10 years (§ 147 AO, § 14b UStG).</p>
      <p><strong>Cancel or withdraw without signing in:</strong> With <a href="https://app.saldwell.com/konto/kuendigen.html">Terminate contracts here</a> and <a href="https://app.saldwell.com/konto/widerrufen.html">Withdraw from contract</a> you can cancel your subscription or withdraw from it without signing in. For this we process the details in the form (name, email address, the contract reference if you give one, and for a cancellation its type, date and reason), the time of receipt and a non-reversible hash of your IP address. We store these details as proof that and when your notice was received. You immediately receive a confirmation of receipt by email; a copy goes to kontakt@saldwell.com. If the email address matches an account with a running subscription, we carry out the cancellation or withdrawal at Stripe. To prevent misuse, the server counts attempts per IP address and email address in memory only.</p>
      <p><strong>Legal basis and storage period:</strong> The legal basis is the subscription contract (Art. 6 (1) (b) GDPR). We keep invoices because tax law requires it (Art. 6 (1) (c) GDPR in conjunction with § 147 AO and § 14b UStG). We keep the proof of cancellations and withdrawals to meet and document our obligations under § 312k and § 356a BGB (Art. 6 (1) (c) and (f) GDPR) until possible claims under the contract are time-barred, usually three years after the end of the year in which the contract ends. We keep the other subscription details as long as your account exists.</p>

      <h2 id="versand">9. Emails from the account</h2>
      <p>We send all emails through Hostinger’s mail server (see section 2) from the mailbox kontakt@saldwell.com. These include the emails about your account (see section 6) and, if you use these functions:</p>
      <ul>
        <li><strong>Invoices, quotes and payment reminders</strong> to the recipient you enter, with a copy if you wish. The sender name shows your company name with the addition “über Saldwell” (via Saldwell); replies go to your own address. Automatic reminders are only sent if you switch them on.</li>
        <li><strong>Invitations to your team</strong> to the person you invite (see section 11).</li>
        <li><strong>Emails about your subscription:</strong> the reminder before your trial ends, invoices for your subscription, notices of failed payments and confirmations of receipt for a cancellation or withdrawal (see section 8).</li>
      </ul>
      <p>For each email we store recipient, copy, subject, time and result so that you and we can trace what was sent when. We do not measure whether emails are opened and use no tracking pixels. The legal basis is the performance of the contract of use (Art. 6 (1) (b) GDPR); section 10 applies to the data of your recipients.</p>

      <h2 id="auftrag">10. Data of your customers (processing on your behalf)</h2>
      <p>We store and send names, addresses, email addresses and other details of your customers, and the invoices to them, only because and as you instruct in the app. For this you are the controller under the GDPR and we are your processor (Art. 28 GDPR). The basis is our <a href="/dpa/">data processing agreement</a> with the <a href="/toms/">technical and organisational measures</a>, which you conclude together with the terms of use. We process this data only on your instructions, do not pass it on to third parties and do not use it for our own purposes. Our sub-processors are Hostinger (hosting, database and email sending) and GitHub (encrypted backup copies only), see section 2. Please inform your customers about the processing yourself, for example in your own privacy policy.</p>

      <h2 id="team">11. Team and tax adviser</h2>
      <p>On the Pro plan you can invite other people to your company, including your tax adviser with read-only access. For the invitation we process the email address and role of the invited person. The invitation link is valid for 7 days; of its code we only store a hash. Whoever accepts the invitation creates their own account and then sees the company’s data according to their role. The legal basis is the performance of the contract of use with you and with the invited person (Art. 6 (1) (b) GDPR).</p>

      <h2 id="loeschen">12. Download your data and delete your account</h2>
      <p>Under Settings in the app you can download all data of your account as a file at any time (Art. 15, Art. 20 GDPR) and delete your account yourself (Art. 17 GDPR). On deletion:</p>
      <ul>
        <li>If your company has no finalised invoice yet, we delete all data immediately and permanently.</li>
        <li>If there are finalised invoices, we delete customers, drafts, quotes, series, invitations and settings immediately. The locked invoices, their originals and the related log remain stored and blocked until the statutory retention period has expired (§ 147 AO, § 14b UStG). We remove your email address and password; signing in is then no longer possible. Before deleting, we ask you to download the archive.</li>
        <li>When you delete your account, we end a running subscription at Stripe immediately. We keep the invoices we issued to you for your subscription until the retention period has expired.</li>
        <li>If you are a member of another person’s company, only your membership ends. If you have a team yourself, first remove the other people.</li>
      </ul>
      <p>We use data that is only kept to meet a retention duty for nothing else.</p>

      <h2 id="browser">13. Browser storage and additional services in the app</h2>
      <p>So that the app responds quickly, it also stores your invoices, customers and settings (including the choice between light and dark design) locally in your browser (local storage, and the browser database IndexedDB for the originals of finalised invoices) and syncs them with your account. To detect new app versions, it briefly keeps a version number in session storage. You delete the local data by removing the site data for app.saldwell.com in your browser; the data in your account is not affected. The legal basis is § 25 (2) no. 2 TDDDG.</p>
      <p>Some convenience functions call external services directly from your browser. Your IP address is transmitted to the respective provider. The legal basis is Art. 6 (1) (f) GDPR (our interest in convenient and error-free input), and your consent for location (see below).</p>
      <ul>
        <li><strong>Address suggestions:</strong> When you type an address, the text entered is sent to Photon (komoot GmbH, Potsdam, Germany; data from OpenStreetMap) to suggest matching addresses. So that nearby streets appear first, the app also sends the postcode and town of your own business address from the settings to Photon.</li>
        <li><strong>Location (only with consent):</strong> Only if you choose “Share location” in the app or turn on the switch in the settings and then allow your browser’s request does the app read your location. It rounds it to about 1 km and sends this point to Photon during the address search so that streets near you appear first. The location is not stored but held in your browser’s memory for at most 15 minutes. Only your choice (switch on or off) is stored. The legal basis is your consent (Art. 6 (1) (a) GDPR, § 25 (1) TDDDG). You can withdraw it at any time with the switch in the settings or by revoking location access in your browser.</li>
        <li><strong>Town for a postcode:</strong> The postcode entered is sent to OpenPLZ API (openplzapi.org, Germany).</li>
        <li><strong>Exchange rates:</strong> For invoices in a foreign currency, only the currency and date are sent to the Frankfurter API (api.frankfurter.dev), which provides the reference rates of the European Central Bank. No invoice data is transmitted.</li>
      </ul>

      <h2 id="umzug">14. Moving from the earlier browser app</h2>
      <p>The app used to run without an account at saldwell.com/app and stored everything only in your browser. At that address you now find a moving page. It reads the data stored there only in your browser and creates a backup file that you can download and import into your account. The moving page sends nothing to us.</p>
      <p>An earlier version of the app is also available at surhay276.github.io via GitHub Pages (GitHub B.V., Amsterdam, Netherlands; parent company GitHub, Inc., USA). If you visit this address, GitHub processes your IP address; this may involve a transfer to the USA, based on the European Commission’s adequacy decision (EU-US Data Privacy Framework).</p>

      <h2 id="warteliste">15. Waiting list for Plus and Pro (with email confirmation)</h2>
      <p><strong>Purpose:</strong> If you join the waitlist, we write to you as soon as Plus or Pro launches and keep your place in the order for the founder price. We do not use your details for any other purpose, such as general advertising.</p>
      <p><strong>Which data:</strong> your name, your email address, the selected plan (Plus, Pro or "not sure yet") and, if given, whether you want to pay monthly or yearly, the language, the times of sign-up, confirmation and, where applicable, unsubscription, the version of the consent text, your position on the list and a pseudonymised check value of your IP address. We create the check value with a secret key (HMAC); we do not store the IP address itself for this.</p>
      <p><strong>Confirmation (double opt-in):</strong> After signing up, you get an email with a confirmation link. Only when you click it are you on the list. The link is valid for 7 days. Of the code in the link, we only store a non-reversible hash.</p>
      <p><strong>Protection against misuse:</strong> The server counts sign-up attempts per connection and per email address. For this it stores only pseudonymised check values, which are deleted after one day at the latest. An invisible field also helps to recognise automated sign-ups.</p>
      <p><strong>Legal basis:</strong> The sign-up and the launch emails are based on your consent (Art. 6 (1) (a) GDPR), which you give by ticking the box in the form and clicking the confirmation link. The times, the version of the consent text and the IP check value serve as proof of your consent (Art. 7 (1) GDPR) and, together with counting sign-up attempts, to prevent misuse. The legal basis for this is Art. 6 (1) (f) GDPR; our legitimate interest is being able to prove consent and preventing sign-ups by others and spam.</p>
      <p><strong>Storage and sending:</strong> The details are kept in a MySQL database on the server of our host Hostinger (see section 2). We send the emails via Hostinger's email service (Mail API) from the mailbox kontakt@saldwell.com. For every sign-up and confirmation, the operator (see legal notice) receives a short email with name, email address and plan so he can keep track of the list. The overview of all entries is accessible only to him, with his email address and a password. We do not pass your data on to third parties and do not sell it. We do not measure whether you open our emails and use no tracking pixels. Apart from the confirmation and unsubscribe links, we do not evaluate any clicks. For group emails, we store which entry received which email and when, so that nobody gets an email twice (Art. 6 (1) (f) GDPR).</p>
      <p><strong>Storage period:</strong> We automatically delete unconfirmed entries as soon as the confirmation link has expired after 7 days. We keep confirmed entries until you unsubscribe, at most until 6 months after Plus and Pro launch. If you unsubscribe, we immediately delete your name, email address and IP check value. All that remains is an entry with no link to you (plan, language, times, position), so that the order for the founder price stays correct.</p>
      <p><strong>Withdrawal:</strong> You can withdraw your consent at any time with effect for the future: via the unsubscribe link in each of our emails or with a short message to {MAIL}. Signing up is voluntary. Without a name and email address we cannot put you on the list.</p>

      <h2 id="e-rechnung-lesen">16. E-invoice viewer</h2>
      <p>With the free e-invoice viewer (<a href="/e-invoice-viewer/">saldwell.com/e-invoice-viewer</a>, in German at /de/e-rechnung-lesen/ and in Turkish at /tr/e-fatura-goruntule/) you can view XRechnung and ZUGFeRD files. The file you select is processed only locally in your browser. It is not uploaded to us or to third parties and is not stored anywhere, not even in your browser's storage. As soon as you close or reload the page, it is gone. So that the list of opened files survives a reload, the page only keeps the file name, file type and check result in your browser's session storage (sessionStorage). This information does not leave your device and is deleted as soon as you close the tab.</p>
      <p>Opening the page only produces the usual connection data in the server log files (see section 2).</p>

      <h2 id="rechte">17. Your rights</h2>
      <p>You have the right at any time to:</p>
      <ul>
        <li>access your stored data (Art. 15 GDPR)</li>
        <li>rectification of inaccurate data (Art. 16 GDPR)</li>
        <li>erasure (Art. 17 GDPR)</li>
        <li>restriction of processing (Art. 18 GDPR)</li>
        <li>data portability (Art. 20 GDPR)</li>
        <li>object to processing based on Art. 6 (1) (f) GDPR (Art. 21 GDPR)</li>
        <li>withdraw consent with effect for the future (Art. 7(3) GDPR), for example for the waiting list or location</li>
      </ul>
      <p>You can export your data, correct it and delete your account directly in the app under Settings. For anything else, just write to us at {MAIL}.</p>
      <p>You can also lodge a complaint with a data protection supervisory authority (Art. 77 GDPR). The authority responsible for us is the Berlin Commissioner for Data Protection and Freedom of Information (Berliner Beauftragte für Datenschutz und Informationsfreiheit), Alt-Moabit 59-61, 10555 Berlin, Germany.</p>

      <h2>18. Obligation to provide data, automated decisions</h2>
      <p>You are not obliged to provide us with personal data. Without the technically necessary connection data, however, the website cannot be displayed. You need an account for invoices in the app. Without an email address and password we cannot create it. For a subscription we need your billing address, and Stripe also needs your payment details. We do not make automated decisions or use profiling ourselves. To prevent fraud, Stripe assesses payments automatically (see <a href="#zahlung">section 8</a>).</p>

      <h2>19. Changes</h2>
      <p>We adapt this privacy policy when the website, the app or the law changes. The version published here applies.</p>
      <p class="hint">Last updated: 5 December 2026</p>"""),
"terms": ("Terms of use", "Terms of use (general terms and conditions) for the Saldwell account and the invoicing app.", f"""
      <h1>Terms of use</h1>
      <p class="lead">General terms and conditions for the Saldwell account and the invoicing app at app.saldwell.com.</p>

      <h2>1. Provider and scope</h2>
      <p>The provider is Hüseyin Surhay Yilmaz - Surhay, Kolonnenstraße 8, 10827 Berlin, Germany, see <a href="/imprint/">legal notice</a> (“we”). These terms apply to your Saldwell account and all functions of the app. Deviating terms of users do not apply.</p>
      <p>For the paid Plus and Pro plans, <a href="#tarife">section 7</a> also applies. If you order as a consumer, you have a right of withdrawal, see <a href="/withdrawal/">right of withdrawal</a>.</p>

      <h2>2. Account and conclusion of contract</h2>
      <ul>
        <li>You sign up with an email address and password and accept these terms. The contract of use is concluded when you confirm your email address via the link in our email. There is no entitlement to an account.</li>
        <li>You must be of legal age and have full legal capacity. An account is personal; do not share your password. You invite other people via the team function (Pro plan), each with their own account.</li>
        <li>Keep your details, especially your email address, up to date and your password secret. If you suspect misuse, change your password and let us know.</li>
        <li>The contract language is German. These terms are available on this page at any time; we store in your account which version you accepted.</li>
      </ul>

      <h2>3. What Saldwell provides</h2>
      <ul>
        <li>With the app you create invoices and quotes as PDF and as e-invoice (XRechnung, ZUGFeRD). The app stores your data in your account on Hostinger servers in Frankfurt am Main. Finalised invoices are archived so that they cannot be changed (GoBD).</li>
        <li>On the Free plan, use is free of charge. It includes up to 3 finalised invoices per calendar month, up to 20 open drafts, up to 200 customers and an import of up to 100 invoices. The functions and limits of the Plus and Pro plans are shown on the <a href="/pricing/">pricing page</a>.</li>
        <li>We aim for high availability but cannot promise constant access, for example during maintenance or outages at our host. Download your archive from time to time.</li>
        <li>We keep developing the app and may change functions as long as this is reasonable for you. If essential functions you use are removed, we will tell you by email in advance.</li>
      </ul>

      <h2>4. Your responsibility</h2>
      <ul>
        <li>You are responsible for the content of your invoices and quotes, including tax rates, mandatory details and deadlines. The checks in the app help but do not replace tax advice.</li>
        <li>The statutory retention duty for your invoices (§ 147 AO, § 14b UStG) lies with you. The archive in the account supports you. Download it before you cancel.</li>
        <li>You are the controller under data protection law for the data of your customers. You may only enter data and send invoices that you are entitled to. We process this data on your behalf (see <a href="#avv">section 6</a>).</li>
        <li>Do not use Saldwell for unlawful purposes, in particular not for sham invoices, fraud, spam or to spread malware, and do not access the app in an automated or excessive way.</li>
      </ul>

      <h2>5. Team and tax adviser</h2>
      <p>Whoever creates a company is its owner. The owner decides whom to invite and which role the person gets, and can withdraw access at any time. Invited people act in the company on behalf of the owner. A tax adviser only has read access.</p>

      <h2 id="avv">6. Processing on your behalf</h2>
      <p>Where we process personal data of your customers on your behalf, the <a href="/dpa/">data processing agreement</a> applies, with the <a href="/toms/">technical and organisational measures</a> as an annex. It is concluded when you accept these terms. In the event of a conflict, it takes precedence over these terms on data protection.</p>

      <h2 id="tarife">7. Paid plans Plus and Pro</h2>
      <ul>
        <li><strong>Trial:</strong> Every account can try the Plus plan once for 30 days free of charge. You do not need payment details for this. If you do not order during this time, the Free plan applies again automatically afterwards. No subscription is created, there are no costs and nothing is deleted.</li>
        <li><strong>Prices:</strong> The prices shown on the <a href="/pricing/">pricing page</a> and in the order summary when you order apply. All prices include 19 % VAT and are the same for consumers and businesses.</li>
        <li><strong>Founder price:</strong> The first 100 subscriptions get a founder price. It applies permanently as long as the subscription runs without interruption, including after every renewal. If the subscription ends, the price valid at that time applies to a new order.</li>
        <li><strong>Ordering:</strong> You order in the app under “Subscription”. Beforehand you see plan, price, term and cancellation at a glance. The button “zahlungspflichtig bestellen” (order with obligation to pay) takes you to the payment page of our payment service provider Stripe. The contract is concluded when you complete the order there. Afterwards you receive a confirmation by email with the contract details, these terms and the information on the right of withdrawal.</li>
        <li><strong>Term and renewal:</strong> Depending on your choice, the subscription runs for one month or one year. It renews automatically for the same term unless you cancel it beforehand. Once a yearly subscription has renewed automatically, you can cancel it as a consumer at any time with one month’s notice.</li>
        <li><strong>Payment:</strong> You pay in advance for each term through Stripe (see <a href="/privacy/#zahlung">privacy policy, section 8</a>), by card, SEPA Direct Debit, Apple Pay, Google Pay, PayPal or Klarna. You can also pay the yearly subscription by bank transfer; the invoice is then due within 14 days.</li>
        <li><strong>Late payment:</strong> If a payment fails, we let you know by email and Stripe tries again. Your plan remains in place during this time. If you still do not pay, we can end the subscription. Amounts already due remain owed.</li>
        <li><strong>Changing plans:</strong> You switch between Plus and Pro and between monthly and yearly payment in the app under “Manage subscription”. Before you switch, you see there how the new price is offset against your last payment.</li>
        <li><strong>Cancellation:</strong> You can cancel the subscription at any time with effect from the end of the current term: in the app under “Manage subscription” or without signing in via <a href="https://app.saldwell.com/konto/kuendigen.html">Terminate contracts here</a>. You immediately receive a confirmation by email and keep using your plan until the end of the term. After a yearly subscription has renewed automatically, you can cancel it as a consumer at any time with one month’s notice; we refund the amount paid in advance for the time after the contract ends on a pro rata basis. We can cancel the subscription with 30 days’ notice to the end of a term. The right of both parties to terminate for good cause remains unaffected.</li>
        <li><strong>After the end:</strong> When the subscription ends, the Free plan applies again. Your archive stays readable and exportable, nothing is deleted. You then write new invoices within the Free plan; the Plus and Pro functions are locked.</li>
        <li><strong>Invoices:</strong> For every payment you receive an invoice from us as an e-invoice (XRechnung and ZUGFeRD) by email. You also find it in the app under “Subscription”.</li>
        <li><strong>Right of withdrawal:</strong> If you order as a consumer, you can withdraw from the contract within 14 days, also via <a href="https://app.saldwell.com/konto/widerrufen.html">Withdraw from contract</a>. Details are in the <a href="/withdrawal/">right of withdrawal</a>.</li>
      </ul>

      <h2>8. Term, cancellation and suspension</h2>
      <ul>
        <li>The contract of use for your account runs for an indefinite period. You can cancel it at any time without notice by deleting your account in the app under Settings or by writing to us. A running subscription then ends immediately. If you only cancel the subscription (section 7), your account remains on the Free plan.</li>
        <li>We can cancel the contract of use with 30 days’ notice by email, and if a subscription is running, no earlier than the end of its term. The right to terminate without notice for good cause remains unaffected, for example in the case of a serious breach of section 4.</li>
        <li>In the case of a breach of section 4 or a specific security risk, we can temporarily suspend the account. We will then let you know and give you the opportunity to respond.</li>
        <li>After the contract ends we delete your data. Finalised invoices remain stored and blocked until the statutory retention period has expired. Details are in the <a href="/privacy/#loeschen">privacy policy, section 12</a>.</li>
      </ul>

      <h2>9. Liability</h2>
      <p>We are liable without limitation for intent and gross negligence, for injury to life, body or health, for fraudulently concealed defects and under the German Product Liability Act. Otherwise we are not liable for free use, to the extent permitted by law. On the Plus and Pro plans, in cases of slight negligence we are only liable for breach of essential contractual obligations, meaning obligations that make the performance of the contract possible in the first place and on whose fulfilment you may rely, and only for the typical, foreseeable damage.</p>

      <h2>10. Changes to these terms</h2>
      <p>We may change these terms if laws, case law or the app change. We will inform you of changes by email at least 30 days in advance. If you do not object before they take effect, the new terms are deemed accepted; we will point this out specifically in the email. If you object, both sides may terminate the contract as of the date the changes take effect. Changes to prices or essential services only apply with your express consent.</p>

      <h2>11. Final provisions</h2>
      <p>German law applies, excluding the UN Convention on Contracts for the International Sale of Goods. Mandatory consumer protection rules of your country of residence remain unaffected. If you are a merchant, the place of jurisdiction is Berlin. We do not take part in dispute resolution proceedings before a consumer arbitration board (see <a href="/imprint/">legal notice</a>). If a provision is invalid, the remaining provisions remain valid.</p>
      <p class="hint">Last updated: 5 December 2026</p>"""),
"withdrawal": ("Right of withdrawal", "Right of withdrawal and model withdrawal form for the Saldwell Plus and Pro plans.", f"""
      <h1>Right of withdrawal</h1>
      <p class="lead">For consumers who order Saldwell Plus or Pro. The quickest way to withdraw is online via <a href="{WIDERRUF}">Withdraw from contract</a>.</p>

      <h2>Right of withdrawal</h2>
      <p>You have the right to withdraw from this contract within fourteen days without giving any reason.</p>
      <p>The withdrawal period is fourteen days from the day the contract is concluded.</p>
      <p>To exercise your right of withdrawal, you must inform us (Hüseyin Surhay Yilmaz - Surhay, Kolonnenstraße 8, 10827 Berlin, Germany, phone: {TEL}, email: {MAIL}) of your decision to withdraw from this contract by an unequivocal statement (for example a letter sent by post or an email). You may use the attached model withdrawal form, but it is not obligatory.</p>
      <p>You can also exercise your right of withdrawal online at <a href="{WIDERRUF}">app.saldwell.com/konto/widerrufen.html</a>. If you use this online function, we will send you a confirmation of receipt on a durable medium (for example by email) without delay, with information on the content of the withdrawal notice and the date and time it was received.</p>
      <p>To meet the withdrawal deadline, it is sufficient for you to send your communication concerning your exercise of the right of withdrawal before the withdrawal period has expired.</p>

      <h2>Effects of withdrawal</h2>
      <p>If you withdraw from this contract, we shall reimburse to you all payments received from you, including the costs of delivery (with the exception of the supplementary costs resulting from your choice of a type of delivery other than the least expensive type of standard delivery offered by us), without undue delay and in any event not later than fourteen days from the day on which we are informed about your decision to withdraw from this contract. We will carry out such reimbursement using the same means of payment as you used for the initial transaction, unless you have expressly agreed otherwise; in any event, you will not incur any fees as a result of such reimbursement.</p>
      <p>If you requested to begin the performance of services during the withdrawal period, you shall pay us an amount which is in proportion to what has been provided until you have communicated to us your withdrawal from this contract, in comparison with the full coverage of the contract.</p>

      <h2 id="formular">Model withdrawal form</h2>
      <p>(Complete and return this form only if you wish to withdraw from the contract.)</p>
      <ul>
        <li>To Hüseyin Surhay Yilmaz - Surhay, Kolonnenstraße 8, 10827 Berlin, Germany, email: kontakt@saldwell.com:</li>
        <li>I/We (*) hereby give notice that I/We (*) withdraw from my/our (*) contract of sale of the following goods (*)/for the provision of the following service (*)</li>
        <li>Ordered on (*)/received on (*)</li>
        <li>Name of consumer(s)</li>
        <li>Address of consumer(s)</li>
        <li>Signature of consumer(s) (only if this form is notified on paper)</li>
        <li>Date</li>
      </ul>
      <p>(*) Delete as appropriate.</p>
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
      <p><a class="btn btn-primary" href="/#kontakt">Go to the contact form</a></p>
      <h2>Email</h2>
      <p>{MAIL}</p>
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
"privacy": ("Gizlilik politikası", "Saldwell gizlilik politikası: takip yok, veriler Frankfurt’ta. Hesabınız, faturalarınız, iletişim ve bekleme listesi için neleri işlediğimiz ve haklarınız.", f"""
      <h1>Gizlilik politikası</h1>
      <p class="lead">Kısaca: Reklam yok, takip yok, analiz çerezi yok. Saldwell hesabınız için yalnızca faturalarınız için gerekenleri, Frankfurt am Main’deki sunucularda saklarız. Verileri satmayız ve reklam amacıyla kimseye vermeyiz.</p>

      <h2>1. Veri sorumlusu</h2>
      <p>{ADDR_TR}<br>Telefon: {TEL}<br>E-posta: {MAIL}</p>
      <p>Yasal olarak bir veri koruma görevlisi atanması gerekmez ve atanmamıştır.</p>
      <p>Bu politika web sitesi (saldwell.com, saldwell.de), app.saldwell.com adresindeki hesaplı fatura uygulaması ve gönderdiğimiz e-postalar için geçerlidir. Hesabınızda sakladığınız kendi müşterilerinizin verilerinden siz sorumlusunuz. Bu verileri sizin adınıza işleriz (bkz. <a href="#auftrag">bölüm 10</a>).</p>

      <h2>2. Barındırma ve sunucu günlük dosyaları</h2>
      <p>Web sitesi ve uygulama Hostinger International Ltd., 61 Lordou Vironos Street, 6023 Larnaka, Kıbrıs tarafından barındırılır. Sunucular Hostinger’ın Frankfurt am Main’daki (Almanya) veri merkezinde bulunur. Hesap verilerinizin bulunduğu veritabanı da oradadır. Her istekte sunucu otomatik olarak şu verileri işler: IP adresi, tarih ve saat, açılan sayfa veya dosya, aktarılan veri miktarı, durum kodu, yönlendiren URL ile tarayıcı ve işletim sistemi.</p>
      <p>Amaç, web sitesini ve uygulamayı sunmak ve örneğin saldırıları önleyerek güvenli ve kararlı çalışmalarını sağlamaktır. Hukuki dayanak GDPR md. 6 (1) (f)’dir; meşru menfaatimiz güvenli ve hatasız işletimdir. Hostinger’ın açıklamasına göre erişim günlükleri en fazla 7 gün saklanır ve ardından otomatik olarak silinir. Uygulama ayrıca hataları ve saldırıları fark edebilmemiz için her isteği kaydeder (IP adresi, açılan adres, durum kodu ve yanıt süresi). Bu kayıtları en fazla 30 gün saklarız. Hostinger ile GDPR md. 28 uyarınca bir veri işleme sözleşmesi vardır.</p>
      <p><strong>Üçüncü ülkelere aktarım:</strong> Hostinger içerikleri kendi dağıtım sunucuları ağı (içerik dağıtım ağı, CDN) üzerinden sunar. İsteğiniz, AB dışında da olabilecek, size yakın bir sunucu üzerinden işlenebilir. Hostinger ayrıca, aralarında ABD merkezli sağlayıcıların da bulunduğu alt işleyenler kullanır. AB Komisyonu’nun yeterlilik kararı bulunmayan ülkelere aktarımlarda, Hostinger ile yapılan veri işleme sözleşmesinin parçası olan AB Komisyonu standart sözleşme maddeleri (GDPR md. 46 (2) (c)) geçerlidir.</p>
      <p><strong>Test ortamı test.saldwell.com:</strong> test.saldwell.com adresinde uygulamanın bir sonraki sürümü için bir test ortamı işletiyoruz. Herkese açık olarak tanıtılmaz ve müşterilere yönelik değildir. Orada gerçek müşteri verisi işlemeyiz. Yukarıda açıklanan bağlantı ve kayıt verilerinin aynısı aynı hukuki dayanakla oluşur.</p>
      <p><strong>Yedekler:</strong> Veritabanını her gün şifreli olarak (AES-256-GCM) Hostinger sunucusunda yedekleriz ve 14 günlük ile 12 aylık yedeği saklarız. Şifreli ikinci bir kopya 30 gün boyunca GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, ABD nezdinde özel bir depoda tutulur. GitHub içeriği okuyamaz. ABD’ye aktarım, AB Komisyonu’nun yeterlilik kararına (EU-US Data Privacy Framework) ve standart sözleşme maddelerine dayanır. Hukuki dayanak GDPR md. 6 (1) (b) ve (f)’dir; meşru menfaatimiz verilerinizi kayba karşı korumaktır. Müşterilerinizin verileri için bölüm 10 geçerlidir.</p>

      <h2>3. Şifreleme</h2>
      <p>Web sitesi ve uygulama yalnızca şifreli bir bağlantı (TLS/HTTPS) üzerinden sunulur. Parolaları asla düz metin olarak değil, yalnızca karma değer (scrypt) olarak saklarız.</p>

      <h2>4. Çerezler ve tarayıcıda saklama</h2>
      <p><strong>Web sitesi:</strong> Web sitesinin herkese açık sayfalarında çerez kullanmayız; analiz veya pazarlama araçları ve sosyal medya eklentileri de kullanmayız. Yazı tipleri, görseller ve betikler kendi sunucumuzdan yüklenir. Tasarımı açık veya koyu olarak değiştirirseniz ya da fiyatlarda aylık veya yıllık ödemeyi seçerseniz bu seçimi tarayıcınızın yerel depolamasında (Local Storage, anahtarlar “saldwell-theme” ve “saldwell-billing”) saklarız. Bize gönderilmez.</p>
      <p><strong>Uygulama ve hesap:</strong> Giriş yaptıktan sonra sunucu, oturumunuzu açık tutan, teknik olarak zorunlu tek bir oturum çerezi (“__Host-sw_sitzung”) yerleştirir. Yalnızca rastgele bir kimlik içerir, son ziyaretinizden 30 gün sonra sona erer ve çıkış yaptığınızda silinir. Uygulamanın tarayıcınızda ayrıca neleri sakladığı <a href="#browser">bölüm 13</a>’de açıklanmıştır.</p>
      <p><strong>Dahili alan:</strong> Yalnızca işletmecinin kullandığı, parolayla korunan /intern/ alanında sunucu girişte bir oturum çerezi (sw_admin) yerleştirir. Tarayıcı kapatıldığında silinir.</p>
      <p>Bu saklamalar, istediğiniz işlev için kesinlikle gereklidir (TDDDG § 25 (2) no. 2). Bu yüzden çerez bildirimi (cookie banner) yoktur. Çerezleri ve site verilerini istediğiniz zaman tarayıcı ayarlarından silebilirsiniz; ardından oturumunuz kapanır.</p>

      <h2 id="kontakt">5. İletişim formu, e-posta ve telefon</h2>
      <p><strong>İletişim formu:</strong> Bu web sitesindeki form üzerinden bize yazarsanız adınızı, e-posta adresinizi, mesajınızı, seçilen dili ve zamanı işleriz. Bilgiler, barındırma sağlayıcımız Hostinger’ın sunucusu (bkz. bölüm 2) üzerinden e-posta olarak kontakt@saldwell.com posta kutumuza iletilir. Mesajı web sitesinin kendisinde saklamayız.</p>
      <p>Kötüye kullanımı önlemek için sunucu, bir bağlantıdan saatte kaç mesaj geldiğini sayar. Bunun için yalnızca IP adresi ve saatten oluşturulan, geri döndürülemeyen bir sayı (hash) en fazla iki saat saklanır. Görünmeyen bir alan da otomatik spam mesajlarını tanımaya yardımcı olur. Hukuki dayanak GDPR md. 6 (1) (f)’dir; meşru menfaatimiz güvenli ve spamsız işletimdir.</p>
      <p><strong>E-posta ve telefon:</strong> Bizimle doğrudan iletişime geçerseniz bilgilerinizi (örneğin ad, e-posta adresi, telefon numarası ve talebinizin içeriği) aynı şekilde işleriz.</p>
      <p><strong>Hukuki dayanak ve saklama süresi:</strong> Talebiniz bir sözleşme veya sözleşme öncesi önlemlerle ilgiliyse hukuki dayanak GDPR md. 6 (1) (b)’dir. Diğer tüm durumlarda işleme, formdaki onay kutusuyla verdiğiniz rızaya (GDPR md. 6 (1) (a)) ve talepleri yanıtlama konusundaki meşru menfaatimize (GDPR md. 6 (1) (f)) dayanır. Rızanızı, örneğin kontakt@saldwell.com adresine e-posta göndererek, gelecekte geçerli olmak üzere istediğiniz zaman geri alabilirsiniz. Talebiniz sonuçlandığında ve yasal saklama yükümlülükleri (örneğin ticaret ve vergi hukukuna göre iş yazışmaları için) engel olmadığında talebinizi sileriz.</p>
      <p>Size yanıt verebilmemiz için ad, e-posta adresi ve mesaj gereklidir. Bu bilgiler olmadan talebinizi form üzerinden işleme alamayız.</p>

      <h2 id="konto">6. Saldwell hesabınız</h2>
      <p>Faturaları app.saldwell.com adresindeki uygulamada oluşturursunuz. Bunun için bir hesaba ihtiyacınız vardır; Free planında ücretsizdir.</p>
      <p><strong>Kayıt:</strong> E-posta adresinizi, parolanızı (yalnızca karma değer olarak), seçtiğiniz dili, kayıt ve onay zamanlarını ve kayıt defterinde, veri işleme sözleşmesiyle birlikte kullanım koşullarının hangi sürümünü ne zaman kabul ettiğinizi ve bu gizlilik politikasını okuduğunuzu ne zaman onayladığınızı işleriz. Onay için size bağlantı içeren bir e-posta göndeririz. 7 gün içinde onaylanmayan hesapları otomatik olarak sileriz. Biri zaten kayıtlı bir adresle yeniden kaydolmaya çalışırsa, bu adresin sahibi kısa bir bilgilendirme e-postası alır.</p>
      <p><strong>Giriş ve oturumlar:</strong> Her oturum için zamanı, tarayıcı kimliğini (user agent) ve IP adresinizin geri döndürülemeyen bir karma değerini saklarız, IP adresinin kendisini değil. Süresi dolan oturumları otomatik olarak sileriz. Parola tahminine karşı korunmak için sunucu, IP adresi ve e-posta adresi başına denemeleri kalıcı olarak saklamadan yalnızca bellekte sayar.</p>
      <p><strong>Hesap e-postaları:</strong> Adresinizi onaylama, parolanızı sıfırlama ve e-posta adresinizi değiştirme bağlantıları zamanla sınırlıdır. Bu bağlantılardaki kodların yalnızca karma değerini saklar, süresi dolduktan veya kullanıldıktan birkaç gün sonra sileriz.</p>
      <p><strong>Kayıt defteri:</strong> Hesaptaki önemli işlemleri (örneğin giriş, parola veya e-posta adresi değişikliği, bir faturanın kesinleştirilmesi veya gönderilmesi, veri dışa aktarımı) zamanıyla birlikte bir kayıt defterine yazarız. Bu, güvenliğe, ispata ve faturalar için GoBD’ye göre izlenebilirliğe hizmet eder.</p>
      <p><strong>Hukuki dayanak ve saklama süresi:</strong> Hesabın hukuki dayanağı kullanım sözleşmesinin ifasıdır (GDPR md. 6 (1) (b)). Oturum verileri, deneme sınırlaması ve kayıt defteri ayrıca kötüye kullanımı önlemeye ve işlemlerin ispatına hizmet eder (GDPR md. 6 (1) (f); meşru menfaatimiz güvenli işletimdir). Verileri hesabınız var olduğu sürece saklarız. Silme sırasında ne olduğu <a href="#loeschen">bölüm 12</a>’de açıklanmıştır.</p>

      <h2 id="daten">7. Hesaptaki fatura verileriniz</h2>
      <p>Uygulama hesabınızda, Frankfurt am Main’deki veritabanında şunları saklar: firma bilgileriniz (örneğin ad, adres, vergi numarası veya KDV kimlik numarası, banka bilgileri, logo), ayarlar, müşteriler, faturalar, teklifler, tekrarlayan faturalar, alınan ödemeler, hatırlatmalar ve ihtarlar ile metin şablonlarınız. Tamamlanan faturalar, § 147 AO, § 14b UStG ve GoBD’deki saklama yükümlülüklerini yerine getirebilmeniz için değiştirilmemiş orijinalleriyle (PDF, XML) birlikte denetime uygun şekilde kesinleştirilir. Bundan sonra değiştirilemez, yalnızca iptal edilebilir.</p>
      <p>Hesapta ayda kaç tamamlanmış faturanın saklandığı plana bağlıdır: Free’de en fazla 3, Plus’ta en fazla 200, Pro’da en fazla 800.</p>
      <p><strong>İçe aktarma:</strong> Önceki tarayıcı uygulamasının bir yedeğini veya bir müşteri listesini (örneğin sevdesk veya Lexware’den) yüklerseniz dosyayı okur ve verileri hesabınıza aktarırız. Yüklenen dosyanın kendisini saklamayız.</p>
      <p><strong>Dışa aktarmalar:</strong> Arşiv (ZIP), DATEV dışa aktarımı ve veri dışa aktarımınız istek üzerine oluşturulur ve doğrudan tarayıcınıza gönderilir. Bu sırada DATEV’e veya başka üçüncü taraflara hiçbir şey aktarmayız.</p>
      <p><strong>Abonelik faturaları:</strong> Aboneliğiniz için size düzenlediğimiz faturaları uygulamada “Abonelik” altında bulursunuz (bkz. <a href="#zahlung">bölüm 8</a>).</p>
      <p>Hukuki dayanak kullanım sözleşmesinin ifasıdır (GDPR md. 6 (1) (b)). Fatura verilerinizi hesabınızı işletmek dışında hiçbir şey için kullanmaz ve reklam için analiz etmeyiz.</p>

      <h2 id="zahlung">8. Abonelik ve ödeme (Stripe)</h2>
      <p><strong>Deneme süresi:</strong> Her hesap Plus planını bir kez 30 gün boyunca, ödeme bilgisi vermeden ücretsiz deneyebilir. Bunun için yalnızca deneme süresinin ne zaman bittiğini ve sizi önceden e-postayla hatırlatıp hatırlatmadığımızı saklarız. Ardından otomatik olarak yeniden Free planı geçerli olur.</p>
      <p><strong>Ödeme hizmeti sağlayıcısı:</strong> Plus ve Pro planlarının ödemesini Stripe Payments Europe, Limited, 1 Wilton Park, Wilton Place, Dublin 2, D02 FX04, İrlanda (“Stripe”) üzerinden yaparsınız. Ödeme için sizi Stripe’ın bir sayfasına yönlendiririz. Orada adınızı, e-posta adresinizi, fatura adresinizi, varsa KDV kimlik numaranızı ve ödeme bilgilerinizi girersiniz. Seçiminize göre kart, SEPA otomatik ödeme, Apple Pay, Google Pay, PayPal, Klarna veya yıllık abonelikte havale ile ödersiniz. Kart ve hesap bilgilerinizi görmeyiz ve saklamayız. PayPal, Klarna, Apple Pay ve Google Pay’de Stripe gerekli bilgileri ilgili sağlayıcıya iletir; sağlayıcı bunları kendi gizlilik bildirimine göre işler.</p>
      <p>Stripe verileri kısmen bizim adımıza, kısmen de bağımsız veri sorumlusu olarak işler, örneğin düzenlemeye tabi ödeme hizmetleri ve dolandırıcılığın önlenmesi için. Bu sırada Stripe ödemeleri otomatik olarak da değerlendirir. Stripe verileri ABD’deki Stripe grubu şirketlerine aktarabilir; bu aktarım Avrupa Komisyonu’nun yeterlilik kararına (EU-US Data Privacy Framework) ve standart sözleşme maddelerine dayanır. Ayrıntılar <a href="https://stripe.com/privacy" rel="noopener">Stripe’ın gizlilik politikasında</a> yer alır.</p>
      <p><strong>Neleri saklarız:</strong> Stripe’taki müşteri ve abonelik kayıtlarınızın kimlikleri, plan, ödeme aralığı (aylık veya yıllık), kurucu fiyatının geçerli olup olmadığı, aboneliğin durumu ve süresi, süre sonunda feshedilip feshedilmediği, KDV kimlik numarasıyla birlikte fatura adresiniz ve sipariş sırasında verdiğiniz bilgiler: tüketici olarak mı yoksa işletme olarak mı sipariş verdiğiniz ve aboneliğin hemen başlamasını isteyip istemediğiniz. Stripe bize ödemeleri, başarısız ödemeleri ve iadeleri bildirir.</p>
      <p><strong>Abonelik faturaları:</strong> Her ödeme ve her iade için kendimiz e-fatura (XRechnung ve ZUGFeRD) olarak bir fatura veya iptal faturası düzenleriz. Bunu size e-postayla göndeririz ve uygulamada indirebilirsiniz. Bu faturaları 10 yıl saklarız (§ 147 AO, § 14b UStG).</p>
      <p><strong>Giriş yapmadan fesih ve cayma:</strong> <a href="https://app.saldwell.com/konto/kuendigen.html">Sözleşmeleri buradan feshedin</a> ve <a href="https://app.saldwell.com/konto/widerrufen.html">Sözleşmeden cayma</a> sayfalarında aboneliğinizi giriş yapmadan feshedebilir veya aboneliğinizden cayabilirsiniz. Bunun için formdaki bilgilerinizi (ad, e-posta adresi, verdiyseniz sözleşmeye ilişkin bilgi, fesihte türü, tarihi ve gerekçesi), ulaşma zamanını ve IP adresinizin geri hesaplanamayan bir karma değerini (hash) işleriz. Bu bilgileri, beyanınızın ulaştığının ve ne zaman ulaştığının kanıtı olarak saklarız. Hemen e-postayla bir alındı onayı alırsınız; bir kopyası kontakt@saldwell.com adresine gider. E-posta adresi, devam eden bir aboneliği olan bir hesapla eşleşirse fesih veya caymayı Stripe’ta uygularız. Kötüye kullanımı önlemek için sunucu, IP adresi ve e-posta adresi başına denemeleri yalnızca bellekte sayar.</p>
      <p><strong>Hukuki dayanak ve saklama süresi:</strong> Hukuki dayanak abonelik sözleşmesidir (GDPR md. 6 (1) (b)). Faturaları vergi hukuku gerektirdiği için saklarız (GDPR md. 6 (1) (c) ile birlikte § 147 AO ve § 14b UStG). Fesih ve cayma kanıtını, BGB § 312k ve § 356a’dan doğan yükümlülüklerimizi yerine getirmek ve belgeleyebilmek için (GDPR md. 6 (1) (c) ve (f)), sözleşmeden doğabilecek talepler zamanaşımına uğrayana kadar, genellikle sözleşmenin sona erdiği yılın bitiminden itibaren üç yıl saklarız. Aboneliğe ilişkin diğer bilgileri hesabınız var olduğu sürece saklarız.</p>

      <h2 id="versand">9. Hesaptan gönderilen e-postalar</h2>
      <p>Tüm e-postaları Hostinger’ın posta sunucusu (bkz. bölüm 2) üzerinden kontakt@saldwell.com posta kutusundan göndeririz. Bunlara hesabınızla ilgili e-postalar (bkz. bölüm 6) ve bu işlevleri kullanırsanız şunlar dahildir:</p>
      <ul>
        <li><strong>Faturalar, teklifler ve ödeme hatırlatmaları:</strong> belirttiğiniz alıcıya, isterseniz bir kopyayla. Gönderen adı olarak firma adınız “über Saldwell” (Saldwell aracılığıyla) ekiyle görünür; yanıtlar kendi adresinize gider. Otomatik hatırlatmalar yalnızca siz açarsanız gönderilir.</li>
        <li><strong>Ekibinize davetler:</strong> davet ettiğiniz kişiye (bkz. bölüm 11).</li>
        <li><strong>Aboneliğinizle ilgili e-postalar:</strong> deneme süresi bitmeden önceki hatırlatma, abonelik faturaları, başarısız ödeme bildirimleri ve fesih veya cayma için alındı onayları (bkz. bölüm 8).</li>
      </ul>
      <p>Neyin ne zaman gönderildiğini sizin ve bizim izleyebilmemiz için her gönderimde alıcıyı, kopyayı, konuyu, zamanı ve sonucu saklarız. E-postaların açılıp açılmadığını ölçmeyiz ve izleme pikseli kullanmayız. Hukuki dayanak kullanım sözleşmesinin ifasıdır (GDPR md. 6 (1) (b)); alıcılarınızın verileri için bölüm 10 geçerlidir.</p>

      <h2 id="auftrag">10. Müşterilerinizin verileri (sizin adınıza işleme)</h2>
      <p>Müşterilerinizin adlarını, adreslerini, e-posta adreslerini ve diğer bilgilerini ve onlara kesilen faturaları yalnızca siz uygulamada talimat verdiğiniz için ve verdiğiniz şekilde saklar ve göndeririz. Bunun için GDPR anlamında veri sorumlusu sizsiniz, biz de sizin veri işleyeniniziz (GDPR md. 28). Dayanak, kullanım koşullarıyla birlikte kurduğunuz <a href="/tr/veri-isleme-sozlesmesi/">veri işleme sözleşmemiz</a> ve <a href="/tr/teknik-tedbirler/">teknik ve organizasyonel tedbirlerdir</a>. Bu verileri yalnızca talimatlarınıza göre işler, üçüncü taraflara vermez ve kendi amaçlarımız için kullanmayız. Alt işleyenlerimiz Hostinger (barındırma, veritabanı ve e-posta gönderimi) ve GitHub’dır (yalnızca şifreli yedek kopyalar), bkz. bölüm 2. Lütfen müşterilerinizi işleme hakkında kendiniz bilgilendirin, örneğin kendi gizlilik politikanızda.</p>

      <h2 id="team">11. Ekip ve vergi danışmanı</h2>
      <p>Pro planında firmanıza başka kişileri, yalnızca okuma erişimiyle vergi danışmanınızı da davet edebilirsiniz. Davet için davet edilen kişinin e-posta adresini ve rolünü işleriz. Davet bağlantısı 7 gün geçerlidir; kodunun yalnızca karma değerini saklarız. Daveti kabul eden kişi kendi hesabını açar ve ardından firmanın verilerini rolüne göre görür. Hukuki dayanak sizinle ve davet edilen kişiyle yapılan kullanım sözleşmesinin ifasıdır (GDPR md. 6 (1) (b)).</p>

      <h2 id="loeschen">12. Verilerinizi indirme ve hesabınızı silme</h2>
      <p>Uygulamada Ayarlar altında hesabınızın tüm verilerini istediğiniz zaman bir dosya olarak indirebilir (GDPR md. 15, md. 20) ve hesabınızı kendiniz silebilirsiniz (GDPR md. 17). Silme sırasında:</p>
      <ul>
        <li>Firmanızın henüz tamamlanmış bir faturası yoksa tüm verileri hemen ve kalıcı olarak sileriz.</li>
        <li>Tamamlanmış faturalar varsa müşterileri, taslakları, teklifleri, serileri, davetleri ve ayarları hemen sileriz. Kesinleştirilmiş faturalar, orijinalleri ve ilgili kayıt defteri, yasal saklama süresi dolana kadar kilitli olarak saklanır (§ 147 AO, § 14b UStG). E-posta adresinizi ve parolanızı kaldırırız; bundan sonra giriş yapılamaz. Silmeden önce arşivi indirmenizi rica ederiz.</li>
        <li>Hesabınızı sildiğinizde devam eden bir aboneliği Stripe’ta hemen sonlandırırız. Aboneliğiniz için size düzenlediğimiz faturaları saklama süresi dolana kadar saklarız.</li>
        <li>Başka bir kişinin firmasında üyeyseniz yalnızca üyeliğiniz sona erer. Kendinizin bir ekibi varsa önce diğer kişileri çıkarın.</li>
      </ul>
      <p>Yalnızca bir saklama yükümlülüğü için tutulan verileri başka hiçbir şey için kullanmayız.</p>

      <h2 id="browser">13. Tarayıcıda saklama ve uygulamadaki ek hizmetler</h2>
      <p>Uygulamanın hızlı tepki vermesi için faturalarınızı, müşterilerinizi ve ayarlarınızı (açık veya koyu tasarım seçimi dahil) ayrıca tarayıcınızda yerel olarak saklar (Local Storage; tamamlanmış faturaların orijinalleri için tarayıcı veritabanı IndexedDB) ve hesabınızla eşitler. Yeni uygulama sürümlerini fark etmek için kısa süreliğine oturum depolamasında (Session Storage) bir sürüm numarası tutar. Yerel verileri, tarayıcınızda app.saldwell.com için site verilerini kaldırarak silersiniz; hesabınızdaki veriler bundan etkilenmez. Hukuki dayanak TDDDG § 25 (2) no. 2’dir.</p>
      <p>Bazı kolaylık işlevleri harici hizmetleri doğrudan tarayıcınızdan çağırır. Bu sırada IP adresiniz ilgili sağlayıcıya iletilir. Hukuki dayanak GDPR md. 6 (1) (f)’dir (rahat ve hatasız veri girişi konusundaki menfaatimiz), konum için ise rızanızdır (aşağıya bakın).</p>
      <ul>
        <li><strong>Adres önerileri:</strong> Bir adres yazdığınızda, girdiğiniz metin uygun adresleri önermek için Photon’a (komoot GmbH, Potsdam, Almanya; veriler OpenStreetMap’ten) gönderilir. Yakındaki sokakların önce görünmesi için uygulama ayrıca ayarlardaki kendi işyeri adresinizin posta kodunu ve yerini Photon’a gönderir.</li>
        <li><strong>Konum (yalnızca rızanızla):</strong> Uygulama konumunuzu yalnızca uygulamada “Konumu paylaş” seçeneğini seçerseniz veya ayarlardaki anahtarı açarsanız ve ardından tarayıcınızın sorusuna izin verirseniz okur. Konumu yaklaşık 1 km’ye yuvarlar ve yakınınızdaki sokakların önce görünmesi için adres ararken bu noktayı Photon’a gönderir. Konum saklanmaz, en fazla 15 dakika tarayıcınızın belleğinde tutulur. Yalnızca seçiminiz (anahtar açık veya kapalı) saklanır. Hukuki dayanak rızanızdır (GDPR md. 6 (1) (a), TDDDG § 25 (1)). Rızanızı istediğiniz zaman ayarlardaki anahtarla veya tarayıcınızda konum iznini kaldırarak geri alabilirsiniz.</li>
        <li><strong>Posta koduna göre yer:</strong> Girdiğiniz posta kodu OpenPLZ API’ye (openplzapi.org, Almanya) gönderilir.</li>
        <li><strong>Döviz kurları:</strong> Yabancı para birimindeki faturalarda yalnızca para birimi ve tarih, Avrupa Merkez Bankası referans kurlarını sağlayan Frankfurter API’ye (api.frankfurter.dev) gönderilir. Fatura verileri aktarılmaz.</li>
      </ul>

      <h2 id="umzug">14. Önceki tarayıcı uygulamasından taşınma</h2>
      <p>Uygulama eskiden saldwell.com/app adresinde hesapsız çalışıyor ve her şeyi yalnızca tarayıcınızda saklıyordu. Bu adreste artık bir taşınma sayfası bulunur. Sayfa, orada saklanan verileri yalnızca tarayıcınızda okur ve indirip hesabınıza aktarabileceğiniz bir yedek dosyası oluşturur. Taşınma sayfası bize hiçbir şey göndermez.</p>
      <p>Uygulamanın önceki bir sürümüne ayrıca GitHub Pages üzerinden surhay276.github.io adresinden ulaşılabilir (GitHub B.V., Amsterdam, Hollanda; ana şirket GitHub, Inc., ABD). Bu adresi açan kişinin IP adresini GitHub işler; bu sırada AB Komisyonu’nun yeterlilik kararına (AB-ABD Veri Gizliliği Çerçevesi) dayanarak ABD’ye aktarım gerçekleşebilir.</p>

      <h2 id="warteliste">15. Plus ve Pro için bekleme listesi (e-posta onaylı)</h2>
      <p><strong>Amaç:</strong> Bekleme listesine kaydolursanız Plus veya Pro başladığı anda size yazarız ve kurucu fiyatı için sıradaki yerinizi kaydederiz. Bilgilerinizi genel reklam gibi başka amaçlarla kullanmayız.</p>
      <p><strong>Hangi veriler:</strong> adınız, e-posta adresiniz, seçilen plan (Plus, Pro veya “henüz emin değilim”) ve belirttiyseniz aylık mı yıllık mı ödemek istediğiniz, dil, kayıt, onay ve varsa abonelikten çıkış zamanları, rıza metninin sürümü, listedeki sıranız ve IP adresinizin takma adlandırılmış bir kontrol değeri. Kontrol değerini gizli bir anahtarla (HMAC) oluştururuz; bunun için IP adresinizin kendisini saklamayız.</p>
      <p><strong>Onay (çift onay):</strong> Kaydolduktan sonra bir onay bağlantısı içeren bir e-posta alırsınız. Ancak bu bağlantıya tıkladığınızda listeye girersiniz. Bağlantı 7 gün geçerlidir. Bağlantıdaki koddan yalnızca geri döndürülemeyen bir hash değeri saklarız.</p>
      <p><strong>Kötüye kullanıma karşı koruma:</strong> Sunucu, bağlantı başına ve e-posta adresi başına kayıt denemelerini sayar. Bunun için yalnızca en geç bir gün sonra silinen takma adlandırılmış kontrol değerleri saklar. Görünmeyen bir alan da otomatik kayıtları tanımaya yardımcı olur.</p>
      <p><strong>Hukuki dayanak:</strong> Kayıt ve başlangıç e-postaları, formdaki onay kutusunu işaretleyerek ve onay bağlantısına tıklayarak verdiğiniz rızaya (GDPR md. 6 (1) (a)) dayanır. Zamanlar, rıza metninin sürümü ve IP kontrol değeri rızanın kanıtlanmasına (GDPR md. 7 (1)) ve kayıt denemelerinin sayılmasıyla birlikte kötüye kullanımın önlenmesine hizmet eder. Bunun hukuki dayanağı GDPR md. 6 (1) (f)’dir; meşru menfaatimiz rızaları kanıtlayabilmek ve başkaları adına yapılan kayıtları ve spamı önlemektir.</p>
      <p><strong>Saklama ve gönderim:</strong> Bilgiler, barındırma sağlayıcımız Hostinger’ın sunucusundaki bir MySQL veritabanında tutulur (bkz. bölüm 2). E-postaları Hostinger’ın e-posta hizmeti (Mail API) üzerinden kontakt@saldwell.com posta kutusundan göndeririz. Her kayıt ve onayda işletmeci (bkz. künye), listeyi takip edebilmesi için ad, e-posta adresi ve plan içeren kısa bir e-posta alır. Tüm kayıtların genel görünümüne yalnızca o, e-posta adresi ve parolayla erişebilir. Verilerinizi üçüncü taraflara aktarmayız ve satmayız. E-postalarımızı açıp açmadığınızı ölçmeyiz ve izleme pikseli kullanmayız. Onay ve abonelikten çıkış bağlantıları dışında hiçbir tıklamayı değerlendirmeyiz. Toplu e-postalarda, kimse bir e-postayı iki kez almasın diye hangi kaydın hangi e-postayı ne zaman aldığını saklarız (GDPR md. 6 (1) (f)).</p>
      <p><strong>Saklama süresi:</strong> Onaylanmamış kayıtları, onay bağlantısının 7 günlük süresi dolar dolmaz otomatik olarak sileriz. Onaylanmış kayıtları, abonelikten çıkana kadar, en fazla Plus ve Pro’nun başlamasından 6 ay sonrasına kadar saklarız. Abonelikten çıkarsanız adınızı, e-posta adresinizi ve IP kontrol değerini hemen sileriz. Geriye yalnızca sizinle bağlantısı olmayan bir kayıt (plan, dil, zamanlar, sıra) kalır; böylece kurucu fiyatı için sıralama doğru kalır.</p>
      <p><strong>Geri alma:</strong> Rızanızı istediğiniz zaman gelecekte geçerli olmak üzere geri alabilirsiniz: e-postalarımızın her birindeki abonelikten çıkış bağlantısıyla veya {MAIL} adresine kısa bir mesajla. Kayıt isteğe bağlıdır. Ad ve e-posta adresi olmadan sizi listeye ekleyemeyiz.</p>

      <h2 id="e-rechnung-lesen">16. E-fatura görüntüleyici</h2>
      <p>Ücretsiz e-fatura görüntüleyiciyle (<a href="/tr/e-fatura-goruntule/">saldwell.com/tr/e-fatura-goruntule</a>, Almanca olarak /de/e-rechnung-lesen/ ve İngilizce olarak /e-invoice-viewer/ adresinde) XRechnung ve ZUGFeRD dosyalarını görüntüleyebilirsiniz. Seçtiğiniz dosya yalnızca tarayıcınızda yerel olarak işlenir. Bize veya üçüncü taraflara yüklenmez ve hiçbir yerde, tarayıcınızın depolamasında bile saklanmaz. Sayfayı kapattığınız veya yenilediğiniz anda dosya oradan kaybolur. Açılan dosyalar listesinin sayfa yenilendiğinde kaybolmaması için sayfa, tarayıcınızın oturum depolamasında (sessionStorage) yalnızca dosya adını, dosya türünü ve kontrol sonucunu tutar. Bu bilgiler cihazınızdan çıkmaz ve sekmeyi kapattığınız anda silinir.</p>
      <p>Sayfa açıldığında yalnızca sunucu günlük dosyalarındaki olağan bağlantı verileri oluşur (bkz. bölüm 2).</p>

      <h2 id="rechte">17. Haklarınız</h2>
      <p>İstediğiniz zaman şu haklara sahipsiniz:</p>
      <ul>
        <li>saklanan verileriniz hakkında bilgi alma (GDPR md. 15)</li>
        <li>yanlış verilerinizin düzeltilmesi (GDPR md. 16)</li>
        <li>silme (GDPR md. 17)</li>
        <li>işlemenin kısıtlanması (GDPR md. 18)</li>
        <li>veri taşınabilirliği (GDPR md. 20)</li>
        <li>GDPR md. 6 (1) (f)’ye dayanan işlemelere itiraz (GDPR md. 21)</li>
        <li>rızanızı ileriye dönük olarak geri alma (GDPR md. 7 (3)), örneğin bekleme listesi veya konum için</li>
      </ul>
      <p>Verilerinizi dışa aktarma, düzeltme ve hesabınızı silme işlemlerini doğrudan uygulamada Ayarlar altında yaparsınız. Diğer her şey için bize {MAIL} adresine yazmanız yeterlidir.</p>
      <p>Ayrıca bir veri koruma denetim makamına şikâyette bulunabilirsiniz (GDPR md. 77). Bizim için yetkili makam Berlin Veri Koruma ve Bilgi Edinme Özgürlüğü Görevlisidir (Berliner Beauftragte für Datenschutz und Informationsfreiheit), Alt-Moabit 59-61, 10555 Berlin, Almanya.</p>

      <h2>18. Veri sağlama yükümlülüğü, otomatik kararlar</h2>
      <p>Bize kişisel veri sağlamakla yükümlü değilsiniz. Ancak teknik olarak gerekli bağlantı verileri olmadan web sitesi görüntülenemez. Uygulamada fatura için bir hesaba ihtiyacınız vardır. E-posta adresi ve parola olmadan hesabı açamayız. Abonelik için fatura adresinize, Stripe’ın ise ayrıca ödeme bilgilerinize ihtiyacı vardır. Kendimiz otomatik karar vermeyiz ve profil oluşturmayız. Dolandırıcılığı önlemek için Stripe ödemeleri otomatik olarak değerlendirir (bkz. <a href="#zahlung">bölüm 8</a>).</p>

      <h2>19. Değişiklikler</h2>
      <p>Web sitesi, uygulama veya hukuki durum değiştiğinde bu gizlilik politikasını uyarlarız. Burada yayımlanan güncel sürüm geçerlidir.</p>
      <p class="hint">Son güncelleme: 5 Aralık 2026</p>"""),
"terms": ("Kullanım koşulları", "Saldwell hesabı ve fatura uygulaması için kullanım koşulları (genel işlem koşulları).", f"""
      <h1>Kullanım koşulları</h1>
      <p class="lead">Saldwell hesabı ve app.saldwell.com adresindeki fatura uygulaması için genel işlem koşulları.</p>

      <h2>1. Sağlayıcı ve kapsam</h2>
      <p>Sağlayıcı Hüseyin Surhay Yilmaz - Surhay, Kolonnenstraße 8, 10827 Berlin, Almanya’dır, bkz. <a href="/tr/kunye/">künye</a> (“biz”). Bu koşullar Saldwell hesabınız ve uygulamanın tüm işlevleri için geçerlidir. Kullanıcıların farklı koşulları geçerli değildir.</p>
      <p>Ücretli Plus ve Pro planları için ayrıca <a href="#tarife">bölüm 7</a> geçerlidir. Tüketici olarak sipariş verirseniz cayma hakkınız vardır, bkz. <a href="/tr/cayma-hakki/">cayma hakkı bilgilendirmesi</a>.</p>

      <h2>2. Hesap ve sözleşmenin kurulması</h2>
      <ul>
        <li>E-posta adresi ve parolayla kaydolur ve bu koşulları kabul edersiniz. Kullanım sözleşmesi, e-posta adresinizi e-postamızdaki bağlantıyla onayladığınızda kurulur. Hesap açılması için bir hak yoktur.</li>
        <li>Reşit olmanız ve tam ehliyetli olmanız gerekir. Hesap kişiseldir; parolanızı paylaşmayın. Başka kişileri ekip işleviyle (Pro planı), her biri kendi hesabıyla davet edersiniz.</li>
        <li>Bilgilerinizi, özellikle e-posta adresinizi güncel, parolanızı gizli tutun. Kötüye kullanımdan şüphelenirseniz parolanızı değiştirin ve bize haber verin.</li>
        <li>Sözleşme dili Almancadır. Bu koşullara her zaman bu sayfadan ulaşabilirsiniz; hangi sürümü kabul ettiğinizi hesabınızda saklarız.</li>
      </ul>

      <h2>3. Saldwell’in sundukları</h2>
      <ul>
        <li>Uygulamayla faturaları ve teklifleri PDF ve e-fatura (XRechnung, ZUGFeRD) olarak oluşturursunuz. Uygulama verilerinizi hesabınızda, Hostinger’ın Frankfurt am Main’deki sunucularında saklar. Tamamlanan faturalar değiştirilemeyecek şekilde arşivlenir (GoBD).</li>
        <li>Free planında kullanım ücretsizdir. Takvim ayı başına en fazla 3 tamamlanmış fatura, en fazla 20 açık taslak, en fazla 200 müşteri ve en fazla 100 faturalık bir içe aktarma içerir. Plus ve Pro planlarının işlevleri ve sınırları <a href="/tr/fiyatlar/">fiyatlar sayfasında</a> yer alır.</li>
        <li>Yüksek erişilebilirlik için çaba gösteririz, ancak örneğin bakım sırasında veya barındırma sağlayıcımızdaki arızalarda sürekli erişim sözü veremeyiz. Arşivinizi zaman zaman indirin.</li>
        <li>Uygulamayı geliştirmeye devam ederiz ve sizin için makul olduğu sürece işlevleri değiştirebiliriz. Kullandığınız temel işlevler kaldırılırsa bunu size önceden e-postayla bildiririz.</li>
      </ul>

      <h2>4. Sizin sorumluluğunuz</h2>
      <ul>
        <li>Vergi oranları, zorunlu bilgiler ve süreler dahil faturalarınızın ve tekliflerinizin içeriğinden siz sorumlusunuz. Uygulamadaki kontrol yardımcı olur, ancak vergi danışmanlığının yerini tutmaz.</li>
        <li>Faturalarınız için yasal saklama yükümlülüğü (§ 147 AO, § 14b UStG) size aittir. Hesaptaki arşiv size bu konuda destek olur. Fesihten önce arşivi indirin.</li>
        <li>Müşterilerinizin verileri için veri koruma hukuku açısından sorumlu sizsiniz. Yalnızca yetkili olduğunuz verileri girebilir ve faturaları gönderebilirsiniz. Bu verileri sizin adınıza işleriz (bkz. <a href="#avv">bölüm 6</a>).</li>
        <li>Saldwell’i hukuka aykırı amaçlarla, özellikle sahte fatura, dolandırıcılık, spam veya zararlı yazılım yaymak için kullanmayın ve uygulamaya otomatik ya da aşırı şekilde erişmeyin.</li>
      </ul>

      <h2>5. Ekip ve vergi danışmanı</h2>
      <p>Bir firma oluşturan kişi onun sahibidir. Sahip kimi davet edeceğine ve kişinin hangi rolü alacağına karar verir ve erişimi istediği zaman geri alabilir. Davet edilen kişiler firmada sahibin adına hareket eder. Vergi danışmanının yalnızca okuma erişimi vardır.</p>

      <h2 id="avv">6. Sizin adınıza veri işleme</h2>
      <p>Müşterilerinizin kişisel verilerini sizin adınıza işlediğimiz ölçüde, ek olarak <a href="/tr/teknik-tedbirler/">teknik ve organizasyonel tedbirlerle</a> birlikte <a href="/tr/veri-isleme-sozlesmesi/">veri işleme sözleşmesi</a> geçerlidir. Bu sözleşme, bu koşulları kabul etmenizle kurulur. Çelişki hâlinde veri koruma konusunda bu koşullardan önce gelir.</p>

      <h2 id="tarife">7. Ücretli Plus ve Pro planları</h2>
      <ul>
        <li><strong>Deneme süresi:</strong> Her hesap Plus planını bir kez 30 gün boyunca ücretsiz deneyebilir. Bunun için ödeme bilgisine ihtiyacınız yoktur. Bu süre içinde sipariş vermezseniz ardından otomatik olarak yeniden Free planı geçerli olur. Abonelik oluşmaz, ücret doğmaz ve hiçbir şey silinmez.</li>
        <li><strong>Fiyatlar:</strong> Siparişiniz sırasında <a href="/tr/fiyatlar/">fiyatlar sayfasında</a> ve sipariş özetinde yer alan fiyatlar geçerlidir. Tüm fiyatlara %19 KDV dahildir ve tüketiciler ile işletmeler için aynıdır.</li>
        <li><strong>Kurucu fiyatı:</strong> İlk 100 abonelik kurucu fiyatı alır. Bu fiyat, abonelik kesintisiz devam ettiği sürece, her yenilemeden sonra da kalıcı olarak geçerlidir. Abonelik sona ererse yeni bir sipariş için o tarihte geçerli fiyat uygulanır.</li>
        <li><strong>Sipariş:</strong> Uygulamada “Abonelik” altında sipariş verirsiniz. Öncesinde planı, fiyatı, süreyi ve feshi tek bakışta görürsünüz. “zahlungspflichtig bestellen” (ödeme yükümlülüğüyle sipariş ver) düğmesi sizi ödeme hizmeti sağlayıcımız Stripe’ın ödeme sayfasına götürür. Sözleşme, siparişi orada tamamladığınızda kurulur. Ardından sözleşme bilgilerini, bu koşulları ve cayma hakkı bilgilendirmesini içeren bir onay e-postası alırsınız.</li>
        <li><strong>Süre ve yenileme:</strong> Abonelik, seçiminize göre bir ay veya bir yıl sürer. Önceden feshetmezseniz otomatik olarak aynı süre kadar uzar. Yıllık abonelik otomatik olarak uzadıktan sonra, tüketici olarak onu istediğiniz zaman bir ay önceden bildirerek feshedebilirsiniz.</li>
        <li><strong>Ödeme:</strong> Her süre için ödemeyi peşin olarak Stripe üzerinden (bkz. <a href="/tr/gizlilik/#zahlung">gizlilik politikası, bölüm 8</a>) kart, SEPA otomatik ödeme, Apple Pay, Google Pay, PayPal veya Klarna ile yaparsınız. Yıllık aboneliği havale ile de ödeyebilirsiniz; bu durumda fatura 14 gün içinde ödenir.</li>
        <li><strong>Ödeme gecikmesi:</strong> Bir ödeme başarısız olursa size e-postayla haber veririz ve Stripe yeniden dener. Bu süre boyunca planınız devam eder. Yine de ödeme yapmazsanız aboneliği sonlandırabiliriz. Vadesi gelmiş tutarlar borç olarak kalır.</li>
        <li><strong>Plan değiştirme:</strong> Plus ile Pro arasında ve aylık ile yıllık ödeme arasında uygulamada “Aboneliği yönet” altında geçiş yaparsınız. Yeni fiyatın son ödemenizle nasıl mahsup edileceğini geçişten önce orada görürsünüz.</li>
        <li><strong>Fesih:</strong> Aboneliği istediğiniz zaman mevcut sürenin sonu itibarıyla feshedebilirsiniz: uygulamada “Aboneliği yönet” altında veya giriş yapmadan <a href="https://app.saldwell.com/konto/kuendigen.html">Sözleşmeleri buradan feshedin</a> sayfasında. Hemen e-postayla bir onay alırsınız ve planınızı sürenin sonuna kadar kullanmaya devam edersiniz. Yıllık abonelik otomatik olarak uzadıktan sonra, tüketici olarak onu istediğiniz zaman bir ay önceden bildirerek feshedebilirsiniz; sözleşmenin sona ermesinden sonraki süre için peşin ödenen tutarı orantılı olarak iade ederiz. Biz de aboneliği 30 gün önceden bildirerek bir sürenin sonu itibarıyla feshedebiliriz. Her iki tarafın haklı sebeple olağanüstü fesih hakkı saklıdır.</li>
        <li><strong>Sona erdikten sonra:</strong> Abonelik sona erdiğinde yeniden Free planı geçerli olur. Arşiviniz okunabilir ve dışa aktarılabilir kalır, hiçbir şey silinmez. Yeni faturaları Free planı kapsamında yazarsınız; Plus ve Pro işlevleri kilitlenir.</li>
        <li><strong>Faturalar:</strong> Her ödeme için bizden e-fatura (XRechnung ve ZUGFeRD) olarak bir faturayı e-postayla alırsınız. Faturayı uygulamada “Abonelik” altında da bulursunuz.</li>
        <li><strong>Cayma hakkı:</strong> Tüketici olarak sipariş verirseniz sözleşmeden 14 gün içinde, <a href="https://app.saldwell.com/konto/widerrufen.html">Sözleşmeden cayma</a> sayfası üzerinden de cayabilirsiniz. Ayrıntılar <a href="/tr/cayma-hakki/">cayma hakkı bilgilendirmesinde</a> yer alır.</li>
      </ul>

      <h2>8. Süre, fesih ve askıya alma</h2>
      <ul>
        <li>Hesabınıza ilişkin kullanım sözleşmesi belirsiz süreliydir. Hesabınızı uygulamada Ayarlar altında silerek veya bize yazarak sözleşmeyi istediğiniz zaman süresiz feshedebilirsiniz. Devam eden bir abonelik bu durumda hemen sona erer. Yalnızca aboneliği feshederseniz (bölüm 7) hesabınız Free planında devam eder.</li>
        <li>Kullanım sözleşmesini e-postayla 30 gün önceden bildirerek, devam eden bir abonelik varsa en erken onun süresinin sonunda feshedebiliriz. Örneğin bölüm 4’ün ağır ihlalinde olduğu gibi, haklı sebeple derhal fesih hakkı saklıdır.</li>
        <li>Bölüm 4’ün ihlalinde veya somut bir güvenlik riskinde hesabı geçici olarak askıya alabiliriz. Bu durumda size haber verir ve görüşünüzü bildirme fırsatı tanırız.</li>
        <li>Sözleşme sona erdikten sonra verilerinizi sileriz. Tamamlanan faturalar yasal saklama süresi dolana kadar kilitli olarak saklanır. Ayrıntılar <a href="/tr/gizlilik/#loeschen">gizlilik politikası, bölüm 12</a>’dedir.</li>
      </ul>

      <h2>9. Sorumluluk</h2>
      <p>Kasıt ve ağır ihmal, yaşamın, vücudun veya sağlığın zarar görmesi, kasten gizlenen ayıplar ve Ürün Sorumluluğu Kanunu kapsamında sınırsız sorumluyuz. Bunun dışında ücretsiz kullanım için, yasaların izin verdiği ölçüde sorumlu değiliz. Plus ve Pro planlarında hafif ihmal hâlinde yalnızca esaslı sözleşme yükümlülüklerinin, yani sözleşmenin uygulanmasını ancak mümkün kılan ve yerine getirilmesine güvenebileceğiniz yükümlülüklerin ihlalinden ve yalnızca sözleşmeye özgü, öngörülebilir zarardan sorumluyuz.</p>

      <h2>10. Bu koşullardaki değişiklikler</h2>
      <p>Yasalar, içtihat veya uygulama değiştiğinde bu koşulları değiştirebiliriz. Değişiklikleri size en az 30 gün önceden e-postayla bildiririz. Yürürlüğe girmeden önce itiraz etmezseniz yeni koşullar kabul edilmiş sayılır; bunu e-postada özellikle belirtiriz. İtiraz ederseniz her iki taraf da sözleşmeyi değişikliklerin yürürlüğe girdiği tarih itibarıyla feshedebilir. Fiyatlardaki veya temel hizmetlerdeki değişiklikler yalnızca açık onayınızla geçerli olur.</p>

      <h2>11. Son hükümler</h2>
      <p>BM Satım Sözleşmesi hariç olmak üzere Alman hukuku geçerlidir. İkamet ettiğiniz ülkenin emredici tüketici koruma hükümleri saklıdır. Tacir iseniz yetkili mahkeme Berlin’dir. Tüketici hakem kurulu önündeki uyuşmazlık çözüm süreçlerine katılmıyoruz (bkz. <a href="/tr/kunye/">künye</a>). Bir hüküm geçersizse diğer hükümler geçerliliğini korur.</p>
      <p class="hint">Son güncelleme: 5 Aralık 2026</p>"""),
"withdrawal": ("Cayma hakkı bilgilendirmesi", "Saldwell Plus ve Pro planları için cayma hakkı bilgilendirmesi ve örnek cayma formu.", f"""
      <h1>Cayma hakkı bilgilendirmesi</h1>
      <p class="lead">Saldwell Plus veya Pro sipariş eden tüketiciler için. En hızlı yol, <a href="{WIDERRUF}">Sözleşmeden cayma</a> sayfası üzerinden çevrimiçi caymaktır.</p>

      <h2>Cayma hakkı</h2>
      <p>Bu sözleşmeden on dört gün içinde gerekçe göstermeksizin cayma hakkına sahipsiniz.</p>
      <p>Cayma süresi, sözleşmenin kurulduğu günden itibaren on dört gündür.</p>
      <p>Cayma hakkınızı kullanmak için bu sözleşmeden cayma kararınızı açık bir beyanla (örneğin posta yoluyla gönderilen bir mektup veya e-posta) bize (Hüseyin Surhay Yilmaz - Surhay, Kolonnenstraße 8, 10827 Berlin, Almanya, telefon: {TEL}, e-posta: {MAIL}) bildirmeniz gerekir. Bunun için ekteki örnek cayma formunu kullanabilirsiniz, ancak bu zorunlu değildir.</p>
      <p>Cayma hakkınızı çevrimiçi olarak <a href="{WIDERRUF}">app.saldwell.com/konto/widerrufen.html</a> adresinde de kullanabilirsiniz. Bu çevrimiçi işlevi kullanırsanız size kalıcı bir veri taşıyıcısında (örneğin e-postayla) gecikmeksizin, cayma beyanının içeriği ile ulaştığı tarih ve saate ilişkin bilgileri içeren bir alındı onayı göndeririz.</p>
      <p>Cayma süresine uymak için, cayma hakkınızı kullandığınıza ilişkin bildirimi cayma süresi dolmadan göndermeniz yeterlidir.</p>

      <h2>Caymanın sonuçları</h2>
      <p>Bu sözleşmeden caymanız hâlinde, sizden aldığımız tüm ödemeleri, teslimat masrafları dahil (bizim sunduğumuz en uygun standart teslimattan farklı bir teslimat türü seçmenizden kaynaklanan ek masraflar hariç), gecikmeksizin ve en geç cayma bildiriminizin bize ulaştığı günden itibaren on dört gün içinde iade ederiz. Bu iade için, sizinle açıkça başka bir şey kararlaştırılmadıkça, ilk işlemde kullandığınız ödeme aracını kullanırız; bu iade nedeniyle sizden hiçbir durumda ücret alınmaz.</p>
      <p>Hizmetlerin cayma süresi içinde başlamasını talep ettiyseniz, cayma hakkınızı kullandığınızı bize bildirdiğiniz ana kadar sunulmuş hizmetlerin, sözleşmede öngörülen hizmetlerin tamamına oranına karşılık gelen makul bir bedeli bize ödersiniz.</p>

      <h2 id="formular">Örnek cayma formu</h2>
      <p>(Sözleşmeden caymak istiyorsanız lütfen bu formu doldurun ve bize geri gönderin.)</p>
      <ul>
        <li>Alıcı: Hüseyin Surhay Yilmaz - Surhay, Kolonnenstraße 8, 10827 Berlin, Almanya, e-posta: kontakt@saldwell.com</li>
        <li>Aşağıdaki malların satın alınmasına (*)/aşağıdaki hizmetin sunulmasına (*) ilişkin tarafımca/tarafımızca (*) kurulan sözleşmeden cayıyorum/cayıyoruz (*)</li>
        <li>Sipariş tarihi (*)/teslim alma tarihi (*)</li>
        <li>Tüketici(ler)in adı</li>
        <li>Tüketici(ler)in adresi</li>
        <li>Tüketici(ler)in imzası (yalnızca kâğıt üzerinde bildirimde)</li>
        <li>Tarih</li>
      </ul>
      <p>(*) Uygun olmayanı çizin.</p>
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
      <p><a class="btn btn-primary" href="/tr/#kontakt">İletişim formuna gidin</a></p>
      <h2>E-posta</h2>
      <p>{MAIL}</p>
      <h2>Telefon</h2>
      <p>{TEL}</p>
      <h2>Adres</h2>
      <p>Hüseyin Surhay Yilmaz - Surhay<br>Kolonnenstraße 8<br>10827 Berlin<br>Almanya</p>
      <p>Hakkımızda daha fazlası <a href="/tr/hakkimizda/">Hakkımızda</a> sayfasında, sağlayıcıya ilişkin tüm bilgiler <a href="/tr/kunye/">künyede</a>.</p>"""),
},
}

# AVV und TOMs (Anlagen zu den Nutzungsbedingungen) stehen in legal_texts_avv.py
PAGES.update(PAGES_AVV)
for _lang in TEXT_AVV:
    TEXT[_lang].update(TEXT_AVV[_lang])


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
