#!/usr/bin/env python3
"""Render the app, web and social images from assets/brand/*.svg with headless Chrome.

Run from anywhere: python3 scripts/render-icons.py
Needs google-chrome on PATH (or set CHROME). No project dependency.
The masters in assets/brand/ are never edited here; every image is composed from their paths.
"""
import os
import shutil
import subprocess
import tempfile
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BRAND = ROOT / "assets" / "brand"
CHROME = os.environ.get("CHROME", "google-chrome")
INK = "#111418"


def monogram(scale: float, colour: str | None = None, background: str | None = None) -> str:
    """The iD of ido-icon-dark.svg without its rounded square, scaled about the centre.

    `colour` paints every part (dot included) for the monochrome layer; `background` fills the full
    square behind it.
    """
    # Our own path-only master, read as text: each <path .../> is one element with plain attributes.
    source = (BRAND / "ido-icon-dark.svg").read_text()
    paths = re.findall(r"<path\s([^>]*?)/?>", source)[1:]  # [0] is the square
    drawn = ""
    for path in paths:
        attributes = dict(re.findall(r'([\w:-]+)="([^"]*)"', path))
        if colour:
            attributes["fill"] = colour
        drawn += "<path " + " ".join(f'{k}="{v}"' for k, v in attributes.items()) + "/>"
    fill = f'<rect width="1024" height="1024" fill="{background}"/>' if background else ""
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="100%" height="100%">'
        f'{fill}<g transform="translate(512 512) scale({scale}) translate(-512 -512)">{drawn}</g></svg>'
    )


def master(name: str) -> str:
    return f'<img src="{(BRAND / name).as_uri()}" style="display:block;width:100%;height:100%">'


def social() -> str:
    """The 1200x630 link preview: the white wordmark and the tagline on ink."""
    wordmark = (BRAND / "ido-wordmark-white-on-dark-transparent.svg").as_uri()
    return (
        f'<div style="width:100%;height:100%;background:{INK};display:flex;flex-direction:column;'
        'align-items:center;justify-content:center">'
        f'<img src="{wordmark}" style="width:600px">'
        '<p style="margin:40px 0 0;color:#FFFFFF;font:400 40px system-ui,sans-serif">'
        "Garmin data, interpreted.</p></div>"
    )


# file (from the repo root), width, height, what to draw.
# The monogram's furthest point is about 409 px from the centre of the 1024 square. Android only shows
# for certain the middle 66 of 108 dp of an adaptive icon (radius 313 px), and a maskable web icon the
# middle 80 per cent (radius 409 px), so both draw it smaller. The splash keeps the master's size:
# expo-splash-screen draws the square 200 dp wide, inside Android's 192 dp circle.
OUTPUTS = [
    ("assets/icon.png", 1024, 1024, monogram(1, background=INK)),
    ("assets/adaptive-icon.png", 1024, 1024, monogram(0.72)),
    ("assets/adaptive-icon-monochrome.png", 1024, 1024, monogram(0.72, colour="#FFFFFF")),
    ("assets/splash-icon.png", 1024, 1024, monogram(1)),
    ("public/icon-192.png", 192, 192, master("ido-icon-dark.svg")),
    ("public/icon-512.png", 512, 512, master("ido-icon-dark.svg")),
    ("public/icon-maskable-512.png", 512, 512, monogram(0.85, background=INK)),
    ("public/apple-touch-icon.png", 180, 180, monogram(1, background=INK)),
    ("public/og-image.png", 1200, 630, social()),
]


def render(name: str, width: int, height: int, body: str, tmp: Path) -> None:
    page = tmp / f"{Path(name).stem}.html"
    page.write_text(
        '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;padding:0;overflow:hidden;'
        f"background:transparent}}#c{{width:{width}px;height:{height}px}}svg{{display:block}}</style>"
        f'<div id="c">{body}</div>',
        encoding="utf-8",
    )
    subprocess.run(
        [
            CHROME,
            "--headless",
            "--disable-gpu",
            "--hide-scrollbars",
            "--force-device-scale-factor=1",
            "--allow-file-access-from-files",
            f"--user-data-dir={tmp / 'profile'}",
            f"--window-size={width},{height}",
            "--default-background-color=00000000",
            f"--screenshot={ROOT / name}",
            page.as_uri(),
        ],
        check=True,
        capture_output=True,
    )
    print(name)


def main() -> None:
    (ROOT / "public").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for output in OUTPUTS:
            render(*output, Path(tmp))
    # Browsers that take an SVG favicon get the rounded master as it is.
    shutil.copyfile(BRAND / "ido-icon-dark.svg", ROOT / "public" / "favicon.svg")
    print("public/favicon.svg")


if __name__ == "__main__":
    main()
