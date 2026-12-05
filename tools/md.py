"""Erzeugt Markdown-Fassungen der Startseiten für KI-Agenten (Accept: text/markdown).
Aufruf im Website-Ordner, nach tools/i18n.py: python3 tools/md.py
Ergebnis: index.md (EN), de/index.md, tr/index.md"""
import html
import re
from html.parser import HTMLParser

PAGES = [('index.html', 'index.md', 'https://saldwell.com'), ('de/index.html', 'de/index.md', 'https://saldwell.de'),
         ('tr/index.html', 'tr/index.md', 'https://saldwell.com')]
SKIP = {'script', 'style', 'svg', 'header', 'form', 'button', 'figure', 'template', 'noscript'}


class MD(HTMLParser):
    def __init__(self, base):
        super().__init__(convert_charrefs=True)
        self.base, self.out, self.skip, self.href, self.inmain, self.skip_tag = base, [], 0, None, False, None
        self.buf = ''
        self.seen_ticker = False

    def flush(self, prefix=''):
        t = re.sub(r'\s+', ' ', self.buf).strip()
        if t:
            self.out.append(prefix + t)
        self.buf = ''

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'main':
            self.inmain = True
        if not self.inmain:
            return
        if self.skip:
            if tag == self.skip_tag:
                self.skip += 1
            return
        if tag in SKIP or a.get('aria-hidden') == 'true' or {'hp', 'sr-only'} & set((a.get('class') or '').split()):
            if tag not in ('img', 'br', 'input', 'hr', 'source', 'meta', 'link'):
                self.skip, self.skip_tag = 1, tag
            return
        if tag in ('h1', 'h2', 'h3', 'p', 'li', 'summary', 'details', 'article'):
            self.flush(self._prefix)
        if tag in ('h1', 'h2', 'h3'):
            self._prefix = '#' * int(tag[1]) + ' '
        elif tag == 'li':
            self._prefix = '- '
        elif tag == 'summary':
            self._prefix = '**'
        else:
            self._prefix = ''
        if tag == 'a' and a.get('href'):
            h = a['href']
            # saldwell.de zeigt die deutschen Seiten selbst: /de/warteliste/ heißt dort /warteliste/
            if self.base == 'https://saldwell.de' and h.startswith('/de/'):
                h = h[3:]
            self.href = (self.base + h) if h.startswith('/') else h
            self.buf += '['
        if tag == 'br':
            self.buf += ' '
        if tag == 's':
            self.buf += ' ~~'
        if tag == 'span' and {'per', 'cur'} & set((a.get('class') or '').split()):
            self.buf += ' '

    _prefix = ''

    def handle_endtag(self, tag):
        if not self.inmain:
            return
        if tag == 'main':
            self.flush(self._prefix)
            self.inmain = False
            return
        if self.skip:
            if tag == self.skip_tag:
                self.skip -= 1
            return
        if tag == 's':
            self.buf = self.buf.rstrip() + '~~ '
        if tag == 'a' and self.href:
            self.buf = self.buf.rstrip() + f']({self.href})'
            self.href = None
        if tag == 'summary':
            self.buf = self.buf.strip() + '**'
            self.flush('**')
            self.out[-1] = self.out[-1][2:] if self.out[-1].startswith('****') else self.out[-1]
            self._prefix = ''
        elif tag in ('h1', 'h2', 'h3', 'p', 'li'):
            self.flush(self._prefix)
            self._prefix = ''

    def handle_data(self, data):
        if self.inmain and not self.skip:
            self.buf += data


def convert(src, dst, base):
    s = open(src, encoding='utf-8').read()
    lang = re.search(r'<html lang="(\w+)"', s).group(1)
    title = html.unescape(re.search(r'<title>(.*?)</title>', s).group(1))
    desc = html.unescape(re.search(r'<meta name="description" content="(.*?)"', s).group(1))
    canon = re.search(r'<link rel="canonical" href="(.*?)"', s).group(1)
    p = MD(base)
    p.feed(s)
    body, last = [], None
    for line in p.out:
        if line.startswith('**') and not line.endswith('**'):
            line += '**'
        if line != last:
            body.append(line)
        last = line
    md = [f'# {title}', '', f'> {desc}', '', f'Language: {lang} · Canonical: {canon} · App: https://app.saldwell.com/', '']
    for line in body:
        if line.startswith('#') or line.startswith('**'):
            md += ['', line.replace('# ', '## ', 1) if line.startswith('# ') else line, '']
        else:
            md.append(line)
    md += ['', '---', f'Contact: kontakt@saldwell.com · Legal notice: {base}/impressum.html · Privacy: {base}/datenschutz.html · Terms: {base}/nutzungsbedingungen.html', '']
    text = re.sub(r'\n{3,}', '\n\n', '\n'.join(md))
    open(dst, 'w', encoding='utf-8').write(text)
    print(dst, len(text), 'Zeichen')


for src, dst, base in PAGES:
    convert(src, dst, base)
