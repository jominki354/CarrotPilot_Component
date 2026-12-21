#!/usr/bin/env python3
"""Build the default outlined badge from brand.config.json + traced-paths.json.

Reads labels, font sizes, fit ratios, tracking limits, stroke widths and arcs from
brand.config.json, fits both labels to their arcs, and outlines them with
Luckiest Guy so the SVG is font-independent. Rerun after changing the config.
Requires: fonttools.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

from fontTools.misc.transform import Transform
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent
PKG = HERE.parent
DATA = json.loads((HERE / "traced-paths.json").read_text(encoding="utf-8"))
CONFIG = json.loads((PKG / "brand.config.json").read_text(encoding="utf-8"))
FONT = PKG / "fonts" / "LuckiestGuy-Regular.ttf"
OUT = PKG / "assets" / "badge" / "carrot-pilot-badge.svg"

PALETTE = DATA["palette"]
TX, TY = CONFIG["viewBox"]["offset"]
SIZE = CONFIG["viewBox"]["size"]
TOP_LABEL = CONFIG["defaults"]["top"]
BOTTOM_LABEL = CONFIG["defaults"]["bottom"]


def fmt(v: float) -> str:
    return f"{v:.1f}".rstrip("0").rstrip(".")


def title_case(text: str) -> str:
    return text[:1] + text[1:].lower()


def fit_label(text: str, cfg: dict, hmtx, cmap, upm: int) -> tuple[float, float, float]:
    """Return (font_size, tracking_px, arc_length) using the template's fit rules."""
    arc = cfg["arc"]
    a0, a1 = math.radians(arc["startAngle"]), math.radians(arc["endAngle"])
    arc_length = abs(a1 - a0) * arc["r"]
    available = arc_length * cfg["fitRatio"]
    max_size = cfg["maxSize"]
    natural = sum(hmtx[cmap[ord(ch)]][0] for ch in text) * (max_size / upm)
    size = max_size if natural <= available else max(cfg["minSize"], max_size * available / natural)
    natural = sum(hmtx[cmap[ord(ch)]][0] for ch in text) * (size / upm)
    extra = max(0.0, available - natural)
    tracking = min(size * cfg["trackingMax"], extra / max(1, len(text)))
    return size, tracking, arc_length


def place_text(text: str, cfg: dict, glyphs, cmap, hmtx, upm: int) -> str:
    """Outline text centered on the configured circular arc. Returns SVG path data."""
    size, tracking, arc_length = fit_label(text, cfg, hmtx, cmap, upm)
    arc = cfg["arc"]
    r = arc["r"]
    cx = arc["cx"] + TX
    cy = arc["cy"] + TY
    a0, a1 = math.radians(arc["startAngle"]), math.radians(arc["endAngle"])
    clockwise = a1 > a0
    sign = 1 if clockwise else -1
    scale = size / upm
    widths = [hmtx[cmap[ord(ch)]][0] * scale for ch in text]
    span = sum(widths) + tracking * (len(text) - 1)
    if span > arc_length:
        raise SystemExit(f"{text} overflows its arc: {span:.1f} > {arc_length:.1f}")

    cursor = (arc_length - span) / 2
    parts: list[str] = []
    for ch, adv in zip(text, widths):
        theta = a0 + sign * ((cursor + adv / 2) / r)
        px = cx + r * math.cos(theta)
        py = cy + r * math.sin(theta)
        if clockwise:
            tx, ty = -math.sin(theta), math.cos(theta)  # tangent as theta increases
        else:
            tx, ty = math.sin(theta), -math.cos(theta)  # tangent as theta decreases
        name = cmap[ord(ch)]
        half = adv / 2
        transform = Transform(
            tx * scale,
            ty * scale,
            ty * scale,
            -tx * scale,
            px - tx * half,
            py - ty * half,
        )
        pen = SVGPathPen(glyphs, ntos=fmt)
        glyphs[name].draw(TransformPen(pen, transform))
        d = pen.getCommands()
        if d:
            parts.append(d)
        cursor += adv + tracking
    return " ".join(parts)


def main() -> None:
    font = TTFont(FONT)
    upm = font["head"].unitsPerEm
    cmap = font.getBestCmap()
    hmtx = font["hmtx"]
    glyphs = font.getGlyphSet()

    art = "\n".join(
        f'      <path data-layer="{layer["name"]}" fill="{layer["fill"]}" fill-rule="evenodd" d="{layer["d"]}"/>'
        for layer in DATA["art"]
    )
    top_d = place_text(TOP_LABEL, CONFIG["label"]["top"], glyphs, cmap, hmtx, upm)
    bottom_d = place_text(BOTTOM_LABEL, CONFIG["label"]["bottom"], glyphs, cmap, hmtx, upm)
    top = CONFIG["label"]["top"]
    bottom = CONFIG["label"]["bottom"]
    full_name = f"{title_case(TOP_LABEL)} {title_case(BOTTOM_LABEL)}"

    svg = f'''<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SIZE} {SIZE}" width="{SIZE}" height="{SIZE}" role="img" aria-labelledby="badge-title badge-desc" data-brand-config-version="{CONFIG["version"]}">
  <title id="badge-title">{full_name}</title>
  <desc id="badge-desc">Carrot mascot giving a thumbs up inside a broken white ring, with arched {TOP_LABEL} and {BOTTOM_LABEL} lettering.</desc>
  <g transform="translate({TX} {TY})">
    <g id="emblem">
{art}
    </g>
  </g>
  <g id="wordmark-top" fill="{PALETTE['paper']}" stroke="{PALETTE['ink']}" stroke-width="{top['stroke']}" stroke-linejoin="round" stroke-linecap="round" paint-order="stroke fill">
    <path d="{top_d}"/>
  </g>
  <g id="wordmark-bottom" fill="{PALETTE['paper']}" stroke="{PALETTE['ink']}" stroke-width="{bottom['stroke']}" stroke-linejoin="round" stroke-linecap="round" paint-order="stroke fill">
    <path d="{bottom_d}"/>
  </g>
</svg>
'''
    OUT.write_text(svg, encoding="utf-8")
    print(f"assets/badge/{OUT.name}\t{OUT.stat().st_size / 1024:.1f} KB\t{TOP_LABEL} / {BOTTOM_LABEL}")


if __name__ == "__main__":
    main()
