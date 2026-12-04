#!/usr/bin/env python3
"""Baut das Saldwell-Logo-Set (SVG) aus der lokalen Schrift Schibsted Grotesk.

Die Wortmarke wird mit HarfBuzz gesetzt (inkl. Kerning) und als Pfade
ausgegeben. Die fertigen SVGs brauchen keine Schrift mehr.

Abhängigkeiten (nur zum Bauen, nicht für die Website):
    pip install fonttools brotli uharfbuzz

Aufruf aus dem Repo-Wurzelordner:
    python3 tools/brand/build-logo.py

Schibsted Grotesk steht unter der SIL Open Font License 1.1
(assets/fonts/OFL-SchibstedGrotesk.txt). Ein Logo aus umgewandelten
Buchstaben ist kein Font im Sinne der Lizenz und darf frei genutzt werden.
"""
import io
from pathlib import Path

import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[2]
FONT = ROOT / "assets/fonts/schibsted-grotesk-var.woff2"
OUT = ROOT / "assets/brand"

WORD = "Saldwell"
WEIGHT = 700          # wie .logo in site.css
TRACKING = -0.03      # letter-spacing -.03em wie .logo
MARK = 32             # Kantenlänge der Bildmarke (Einheiten im viewBox)
FONT_SIZE = 22        # Verhältnis Bildmarke 28 px zu Schrift 19 px auf der Website (32 * 19 / 28)
GAP = 10              # Abstand Bildmarke zu Wortmarke (.55rem bei 28 px Bildmarke)

# Farben aus css/tokens.css
C = {
    "petrol600": "#0F6E63",   # --petrol-600 / --accent (hell)
    "petrol400": "#3CC4A8",   # --petrol-400 / --accent (dunkel)
    "onAccentDark": "#06201C",  # --on-accent (dunkel)
    "ink": "#121A19",         # --ink-950 / --ink (hell)
    "inkDark": "#EEF2F0",     # --ink (dunkel)
    "white": "#FFFFFF",
}


def fmt(v: float) -> str:
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def wordmark_path():
    """Gibt (d, breite, oben, unten) der Wortmarke in viewBox-Einheiten zurück. Grundlinie bei y=0."""
    # HarfBuzz liest kein WOFF2, daher zuerst in TTF-Bytes umwandeln
    raw = TTFont(str(FONT))
    raw.flavor = None
    bio = io.BytesIO()
    raw.save(bio)
    face = hb.Face(hb.Blob(bio.getvalue()))
    font = hb.Font(face)
    font.set_variations({"wght": WEIGHT})
    buf = hb.Buffer()
    buf.add_str(WORD)
    buf.guess_segment_properties()
    hb.shape(font, buf, {"kern": True, "liga": False})

    tt = TTFont(str(FONT))
    inst = instantiateVariableFont(tt, {"wght": WEIGHT})
    upem = inst["head"].unitsPerEm
    order = inst.getGlyphOrder()
    gs = inst.getGlyphSet()
    scale = FONT_SIZE / upem
    track = TRACKING * upem

    pen = SVGPathPen(gs, ntos=fmt)
    bpen = BoundsPen(gs)
    x = 0.0
    n = len(buf.glyph_infos)
    for i, (info, pos) in enumerate(zip(buf.glyph_infos, buf.glyph_positions)):
        name = order[info.codepoint]
        # Spiegeln (Schrift: y nach oben, SVG: y nach unten) und skalieren
        t = (scale, 0, 0, -scale, (x + pos.x_offset) * scale, -pos.y_offset * scale)
        gs[name].draw(TransformPen(pen, t))
        gs[name].draw(TransformPen(bpen, t))
        x += pos.x_advance + (track if i < n - 1 else 0)
    xmin, ymin, xmax, ymax = bpen.bounds
    return pen.getCommands(), xmin, xmax, ymin, ymax


def mark(x, y, size, bg, bar, bar2_opacity=".72", mono=False):
    """Bildmarke: abgerundetes Quadrat mit zwei Linien (doppelte Summenlinie wie unter einem Saldo)."""
    s = size / 32
    r = 9 * s
    bx, bw, bh = 8 * s, 16 * s, 3.5 * s
    y1, y2 = 11 * s, 17.5 * s
    if mono:
        # Einfarbig: Linien sind ausgestanzt (fill-rule evenodd), damit die Fläche dahinter durchscheint
        def rr(px, py, w, h, rad):
            return (f"M{fmt(px + rad)} {fmt(py)}H{fmt(px + w - rad)}A{fmt(rad)} {fmt(rad)} 0 0 1 {fmt(px + w)} {fmt(py + rad)}"
                    f"V{fmt(py + h - rad)}A{fmt(rad)} {fmt(rad)} 0 0 1 {fmt(px + w - rad)} {fmt(py + h)}H{fmt(px + rad)}"
                    f"A{fmt(rad)} {fmt(rad)} 0 0 1 {fmt(px)} {fmt(py + h - rad)}V{fmt(py + rad)}A{fmt(rad)} {fmt(rad)} 0 0 1 {fmt(px + rad)} {fmt(py)}Z")
        d = rr(x, y, size, size, r) + rr(x + bx, y + y1, bw, bh, bh / 2) + rr(x + bx, y + y2, bw, bh, bh / 2)
        return f'<path fill="{bg}" fill-rule="evenodd" d="{d}"/>'
    return (f'<rect x="{fmt(x)}" y="{fmt(y)}" width="{fmt(size)}" height="{fmt(size)}" rx="{fmt(r)}" fill="{bg}"/>'
            f'<rect x="{fmt(x + bx)}" y="{fmt(y + y1)}" width="{fmt(bw)}" height="{fmt(bh)}" rx="{fmt(bh / 2)}" fill="{bar}"/>'
            f'<rect x="{fmt(x + bx)}" y="{fmt(y + y2)}" width="{fmt(bw)}" height="{fmt(bh)}" rx="{fmt(bh / 2)}" fill="{bar}" opacity="{bar2_opacity}"/>')


def svg(w, h, body, label="Saldwell"):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {fmt(w)} {fmt(h)}" width="{fmt(w)}" height="{fmt(h)}" '
            f'role="img" aria-label="{label}">{body}</svg>\n')


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    d, xmin, xmax, ymin, ymax = wordmark_path()
    word_w = xmax - xmin
    word_h = ymax - ymin

    variants = {
        # name: (Bildmarke Fläche, Bildmarke Linien, Wortmarke, einfarbig)
        "light": (C["petrol600"], C["white"], C["ink"], False),
        "dark": (C["petrol400"], C["onAccentDark"], C["inkDark"], False),
        "mono-ink": (C["ink"], None, C["ink"], True),
        "mono-white": (C["white"], None, C["white"], True),
    }
    files = {}
    for name, (bg, bar, ink, mono) in variants.items():
        # Bildmarke allein
        files[f"saldwell-mark-{name}.svg"] = svg(MARK, MARK, mark(0, 0, MARK, bg, bar, mono=mono))
        # Wortmarke allein (eng beschnitten)
        files[f"saldwell-wordmark-{name}.svg"] = svg(
            word_w, word_h, f'<path fill="{ink}" transform="translate({fmt(-xmin)} {fmt(-ymin)})" d="{d}"/>')
        # Horizontal: Großbuchstabenhöhe optisch mittig zur Bildmarke
        cap = 1440 / 2048 * FONT_SIZE
        baseline = MARK / 2 + cap / 2
        tx = MARK + GAP - xmin
        body = mark(0, 0, MARK, bg, bar, mono=mono) + f'<path fill="{ink}" transform="translate({fmt(tx)} {fmt(baseline)})" d="{d}"/>'
        files[f"saldwell-logo-{name}.svg"] = svg(MARK + GAP + word_w, MARK, body)

    # App-Icon-Vorlagen (werden mit tools/brand/render-icons.mjs zu PNG)
    # Standard: Bildmarke randlos auf 512, Ecken wie die Marke
    files["icon-512.svg"] = svg(512, 512, mark(0, 0, 512, C["petrol600"], C["white"]))
    # Maskable und Apple: volle Fläche ohne Ecken. Die Linien liegen in Originalgröße
    # schon in der sicheren Zone (Kreis mit 40 % Radius): äußerste Ecke bei rund 30 %.
    s = 512 / 32
    off = (512 - 32 * s) / 2
    bars = (f'<rect x="{fmt(off + 8 * s)}" y="{fmt(off + 11 * s)}" width="{fmt(16 * s)}" height="{fmt(3.5 * s)}" rx="{fmt(1.75 * s)}" fill="#FFFFFF"/>'
            f'<rect x="{fmt(off + 8 * s)}" y="{fmt(off + 17.5 * s)}" width="{fmt(16 * s)}" height="{fmt(3.5 * s)}" rx="{fmt(1.75 * s)}" fill="#FFFFFF" opacity=".72"/>')
    files["icon-maskable-512.svg"] = svg(512, 512, f'<rect width="512" height="512" fill="{C["petrol600"]}"/>' + bars)

    for fname, content in files.items():
        (OUT / fname).write_text(content, encoding="utf-8")
        print(f"{fname:34} {len(content):6} Bytes")
    print(f"Wortmarke: {word_w:.2f} x {word_h:.2f}, horizontal: {MARK + GAP + word_w:.2f} x {MARK}")


if __name__ == "__main__":
    main()
