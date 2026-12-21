#!/usr/bin/env python3
"""Rasterize favicon / app icon PNGs and favicon.ico from the SVG masters.

Uses headless Chrome for SVG rasterization (transparent background supported)
and Pillow only to pack favicon.ico. Re-run after changing the emblem artwork.

Usage: python scripts/make-icons.py [--chrome PATH]
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
PKG = HERE.parent
ICONS = PKG / "assets" / "icons"
EMBLEM_SVG = ICONS / "favicon.svg"
BADGE_SVG = PKG / "assets" / "badge" / "carrot-pilot-badge.svg"
PAPER = "#FBFBFB"

CHROME_CANDIDATES = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
]


def find_chrome(explicit: str | None) -> str:
    if explicit:
        return explicit
    for c in CHROME_CANDIDATES:
        if Path(c).exists():
            return c
    for name in ("chrome", "google-chrome", "chromium", "msedge"):
        found = shutil.which(name)
        if found:
            return found
    raise SystemExit("Chrome/Edge not found; pass --chrome")


def shoot(chrome: str, tmp: Path, name: str, html: str, w: int, h: int, transparent: bool) -> Path:
    page = tmp / f"{name}.html"
    out = tmp / f"{name}.png"
    page.write_text(html, encoding="utf-8")
    cmd = [
        chrome,
        "--headless=new",
        "--disable-gpu",
        "--hide-scrollbars",
        "--allow-file-access-from-files",
        "--force-device-scale-factor=1",
        f"--window-size={w},{h}",
        f"--screenshot={out}",
        page.as_uri(),
    ]
    if transparent:
        cmd.insert(3, "--default-background-color=00000000")
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return out


def html_transparent(svg: Path, size: int) -> str:
    return (
        '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}'
        f"img{{display:block;width:{size}px;height:{size}px}}</style>"
        f'<img src="{svg.as_uri()}">'
    )


def html_tile(svg: Path, size: int, scale: float) -> str:
    px = round(size * scale)
    off = round((size - px) / 2)
    return (
        '<!doctype html><meta charset="utf-8"><style>'
        f"html,body{{margin:0;background:{PAPER};overflow:hidden}}"
        f"img{{position:absolute;left:{off}px;top:{off}px;width:{px}px;height:{px}px;display:block}}"
        f'</style><img src="{svg.as_uri()}">'
    )


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--chrome")
    chrome = find_chrome(ap.parse_args().chrome)
    ICONS.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="carrot-icons-") as tmpdir:
        tmp = Path(tmpdir)
        jobs = [
            # transparent emblem icons
            ("favicon-16.png", html_transparent(EMBLEM_SVG, 16), 16, 16, True),
            ("favicon-32.png", html_transparent(EMBLEM_SVG, 32), 32, 32, True),
            ("favicon-48.png", html_transparent(EMBLEM_SVG, 48), 48, 48, True),
            # opaque paper tiles
            ("apple-touch-icon.png", html_tile(BADGE_SVG, 180, 1.0), 180, 180, False),
            ("icon-192.png", html_tile(BADGE_SVG, 192, 1.0), 192, 192, False),
            ("icon-512.png", html_tile(BADGE_SVG, 512, 1.0), 512, 512, False),
            # maskable: content inside the central 80% safe circle
            ("icon-maskable-512.png", html_tile(BADGE_SVG, 512, 0.70), 512, 512, False),
        ]
        made: dict[str, Path] = {}
        for name, html, w, h, transparent in jobs:
            made[name] = shoot(chrome, tmp, name.replace(".png", ""), html, w, h, transparent)
            target = ICONS / name
            shutil.copyfile(made[name], target)
            im = Image.open(target)
            print(f"{name}\t{im.size[0]}x{im.size[1]}\t{target.stat().st_size / 1024:.1f} KB")
        # ICO: 16, 32, 48
        ico = Image.open(made["favicon-48.png"]).convert("RGBA")
        ico.save(
            ICONS / "favicon.ico",
            format="ICO",
            sizes=[(16, 16), (32, 32), (48, 48)],
            append_images=[
                Image.open(made["favicon-16.png"]).convert("RGBA"),
                Image.open(made["favicon-32.png"]).convert("RGBA"),
            ],
        )
        print(f"favicon.ico\t{(ICONS / 'favicon.ico').stat().st_size / 1024:.1f} KB")


if __name__ == "__main__":
    main()
