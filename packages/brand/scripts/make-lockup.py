#!/usr/bin/env python3
"""Build horizontal lockups (emblem + outlined label wordmark).

Reads traced-paths.json for the emblem and brand.config.json for the default
labels, lockup sizes, baselines, tracking and accent colours. Outlines the
labels with the local Carrot Badge label face (Luckiest Guy) so the lockup
matches the badge lettering, and writes ink/paper colourways.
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
OUT = PKG / "assets" / "lockup"

PALETTE = DATA["palette"]
TOP_LABEL = CONFIG["defaults"]["top"]
BOTTOM_LABEL = CONFIG["defaults"]["bottom"]
LOCKUP = CONFIG["lockup"]
VIEW_H = 160
MIN_VIEW_W = 560
ART_H = 140
ART_PAD_LEFT, ART_TOP, GAP = 8, 10, 24
SCALE = ART_H / 591  # tight emblem viewBox height


def fmt(v: float) -> str:
    return f"{v:.2f}".rstrip("0").rstrip(".")


def title_case(text: str) -> str:
    return text[:1] + text[1:].lower()


def outline(text: str, size: float, tracking_em: float, baseline: float, x0: float):
    font = TTFont(str(FONT))
    upm = font["head"].unitsPerEm
    cmap = font.getBestCmap()
    hmtx = font["hmtx"]
    glyphs = font.getGlyphSet()
    scale = size / upm
    cursor = x0
    subpaths: list[str] = []
    for ch in text:
        name = cmap[ord(ch)]
        pen = SVGPathPen(glyphs, ntos=fmt)
        glyphs[name].draw(TransformPen(pen, Transform(scale, 0, 0, -scale, cursor, baseline)))
        d = pen.getCommands()
        if d:
            subpaths.append(d)
        cursor += hmtx[name][0] * scale + tracking_em * size
    width = cursor - tracking_em * size - x0
    return " ".join(subpaths), width


def build(primary: str, accent: str, view_w: int, top_d: str, bottom_d: str) -> str:
    art = "\n".join(
        f'      <path fill="{layer["fill"]}" fill-rule="evenodd" d="{layer["d"]}"/>'
        for layer in DATA["art"]
    )
    full_name = f"{title_case(TOP_LABEL)} {title_case(BOTTOM_LABEL)}"
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {view_w} {VIEW_H}" width="{view_w}" height="{VIEW_H}" role="img" aria-labelledby="lockup-title lockup-desc" data-brand-config-version="{CONFIG["version"]}">
  <title id="lockup-title">{full_name}</title>
  <desc id="lockup-desc">Carrot emblem beside a two-line wordmark: {TOP_LABEL} in bold, {BOTTOM_LABEL} below in spaced capitals.</desc>
  <g id="emblem" transform="translate({ART_PAD_LEFT} {ART_TOP}) scale({SCALE:.6f}) translate(22 -115)">
{art}
  </g>
  <g id="wordmark">
    <path fill="{primary}" d="{top_d}"/>
    <path fill="{accent}" d="{bottom_d}"/>
  </g>
</svg>
'''


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    emblem_w = 818 * SCALE
    text_x = ART_PAD_LEFT + emblem_w + GAP
    top_d, top_w = outline(
        TOP_LABEL,
        LOCKUP["topSize"],
        LOCKUP["topTrackingEm"],
        LOCKUP["topBaseline"],
        text_x,
    )
    bottom_d, bottom_w = outline(
        BOTTOM_LABEL,
        LOCKUP["bottomSize"],
        LOCKUP["bottomTrackingEm"],
        LOCKUP["bottomBaseline"],
        text_x,
    )
    view_w = max(MIN_VIEW_W, math.ceil(text_x + max(top_w, bottom_w) + 8))
    files = {
        "carrot-lockup-ink.svg": build(
            PALETTE["ink"], LOCKUP["accent"]["ink"], view_w, top_d, bottom_d
        ),
        "carrot-lockup-paper.svg": build(
            PALETTE["paper"], LOCKUP["accent"]["paper"], view_w, top_d, bottom_d
        ),
    }
    for name, svg in files.items():
        (OUT / name).write_text(svg, encoding="utf-8")
        print(f"assets/lockup/{name}\t{len(svg.encode('utf-8')) / 1024:.1f} KB\t{view_w}×{VIEW_H}")


if __name__ == "__main__":
    main()
