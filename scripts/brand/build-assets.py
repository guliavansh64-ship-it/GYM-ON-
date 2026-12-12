#!/usr/bin/env python3
"""Build GymOn's orange-mascot brand assets and distributable kit.

Requires ImageMagick (`convert`). The authoritative mascot is the app artwork at
frontend/public/gymon-logos/default.png; colours and composition live in this file.
Run from any directory with `python3 scripts/brand/build-assets.py`.
"""
from __future__ import annotations

import base64
import html
import json
import shutil
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MASCOT = ROOT / "frontend/public/gymon-logos/default.png"
KIT = ROOT / "website/brand/kit"
ORANGE = "#ff7a1a"
ORANGE_DARK = "#a84c0c"
INK = "#080b10"
SURFACE = "#11151b"
LIGHT = "#f4f6fa"
MUTED = "#a2a9b5"
FONT = "DejaVu Sans, Arial, sans-serif"


def mascot_uri() -> str:
    return "data:image/png;base64," + base64.b64encode(MASCOT.read_bytes()).decode("ascii")


def svg_doc(width: int, height: int, body: str, defs: str = "") -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
        f'width="{width}" height="{height}" viewBox="0 0 {width} {height}">'
        f"<defs>{defs}</defs>{body}</svg>\n"
    )


def text(x: int, y: int, value: str, size: int, fill: str, weight: int = 400,
         letter_spacing: float | None = None) -> str:
    spacing = f' letter-spacing="{letter_spacing}px"' if letter_spacing is not None else ""
    return (f'<text x="{x}" y="{y}" fill="{fill}" font-family="{FONT}" '
            f'font-size="{size}px" font-weight="{weight}"{spacing}>{html.escape(value)}</text>')


def write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def raster(svg: Path, target: Path, size: str, *, background: str | None = None,
           quality: int | None = None) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    width, height = (int(part) for part in size.split("x", 1))
    temporary = target if target.suffix.lower() == ".png" else target.with_suffix(".rendered.png")
    renderer = ROOT / "scripts/brand/render-assets.mjs"
    subprocess.run(["node", str(renderer), str(svg), str(temporary), str(width), str(height)],
                   check=True, cwd=ROOT)
    if temporary != target:
        command = ["convert", str(temporary)]
        if background:
            command += ["-background", background, "-alpha", "remove", "-alpha", "off"]
        if quality is not None:
            command += ["-quality", str(quality)]
        command += ["-strip", str(target)]
        subprocess.run(command, check=True, cwd=ROOT)
        temporary.unlink(missing_ok=True)


def lockup_svg(uri: str, word_color: str) -> str:
    body = (
        f'<image x="0" y="0" width="220" height="220" preserveAspectRatio="xMidYMid meet" '
        f'href="{uri}" xlink:href="{uri}"/>'
        f'<text x="252" y="153" fill="{word_color}" font-family="{FONT}" font-size="116px" '
        f'font-weight="750" letter-spacing="-6px">Gym<tspan fill="{ORANGE}">On</tspan></text>'
    )
    return svg_doc(900, 240, body)


def hero_svg(uri: str, *, light: bool) -> str:
    width, height = 2024, 880
    bg = "#f5f6f8" if light else INK
    fg = "#15191f" if light else LIGHT
    muted = "#656e7a" if light else MUTED
    circle = "#ffe4d2" if light else "#30190f"
    defs = (
        f'<radialGradient id="glow"><stop offset="0" stop-color="{ORANGE}" stop-opacity=".30"/>'
        f'<stop offset="1" stop-color="{ORANGE}" stop-opacity="0"/></radialGradient>'
        f'<linearGradient id="edge" x1="0" x2="1"><stop stop-color="{ORANGE}" stop-opacity=".95"/>'
        f'<stop offset="1" stop-color="{ORANGE}" stop-opacity=".04"/></linearGradient>'
    )
    body = [
        f'<rect width="{width}" height="{height}" fill="{bg}"/>',
        f'<circle cx="1665" cy="435" r="510" fill="{circle}" opacity=".45"/>',
        '<circle cx="1665" cy="435" r="500" fill="url(#glow)"/>',
        '<path d="M0 0h2024v8H0z" fill="url(#edge)"/>',
        f'<rect x="144" y="176" width="7" height="128" rx="4" fill="{ORANGE}"/>',
        text(184, 222, "YOUR WORKOUT TRACKER", 30, ORANGE_DARK if light else ORANGE, 700, 4),
        f'<text x="180" y="360" fill="{fg}" font-family="{FONT}" font-size="87px" '
        f'font-weight="750" letter-spacing="-4px">Train on your</text>',
        f'<text x="180" y="464" fill="{ORANGE}" font-family="{FONT}" font-size="87px" '
        f'font-weight="750" letter-spacing="-4px">own terms.</text>',
        text(184, 552, "Plan routines, log each set, and keep your data where you want it.", 30, muted, 400),
        text(184, 692, "FREE & OPEN SOURCE  ·  YOUR DATA, YOUR RULES", 22, muted, 650, 1.7),
        f'<rect x="180" y="738" width="770" height="2" rx="1" fill="{ORANGE}" opacity=".48"/>',
        text(184, 790, "ANDROID  ·  iPHONE  ·  WATCHES  ·  SELF-HOSTED", 20, muted, 600, 1.5),
        f'<rect x="1290" y="156" width="574" height="574" rx="94" fill="{SURFACE}" '
        f'stroke="{ORANGE}" stroke-opacity=".45" stroke-width="3"/>',
        f'<image x="1320" y="186" width="514" height="514" preserveAspectRatio="xMidYMid meet" '
        f'href="{uri}" xlink:href="{uri}"/>',
        f'<circle cx="1226" cy="730" r="9" fill="{ORANGE}"/>',
        f'<path d="M1226 730h-85" stroke="{ORANGE}" stroke-width="2" opacity=".6"/>',
    ]
    return svg_doc(width, height, "".join(body), defs)


def social_svg(uri: str) -> str:
    width, height = 1200, 630
    defs = (
        '<radialGradient id="glow"><stop offset="0" stop-color="#ff7a1a" stop-opacity=".32"/>'
        '<stop offset="1" stop-color="#ff7a1a" stop-opacity="0"/></radialGradient>'
    )
    body = [
        f'<rect width="{width}" height="{height}" fill="{INK}"/>',
        '<circle cx="970" cy="312" r="340" fill="url(#glow)"/>',
        '<rect x="0" y="0" width="1200" height="7" fill="#ff7a1a"/>',
        text(78, 136, "GYMON  /  WORKOUT TRACKER", 20, ORANGE, 700, 2),
        f'<text x="76" y="247" fill="{LIGHT}" font-family="{FONT}" font-size="63px" '
        'font-weight="750" letter-spacing="-2px">Train on your</text>',
        f'<text x="76" y="322" fill="{ORANGE}" font-family="{FONT}" font-size="63px" '
        'font-weight="750" letter-spacing="-2px">own terms.</text>',
        text(80, 390, "Plan routines. Log every set. Own your data.", 23, MUTED, 400),
        text(80, 508, "FREE & OPEN SOURCE", 16, LIGHT, 650, 2),
        text(80, 544, "ANDROID  ·  iPHONE  ·  WATCHES  ·  SELF-HOSTED", 14, MUTED, 600, .6),
        '<rect x="776" y="90" width="356" height="444" rx="72" fill="#11151b" '
        'stroke="#ff7a1a" stroke-opacity=".50" stroke-width="2"/>',
        f'<image x="798" y="112" width="312" height="400" preserveAspectRatio="xMidYMid meet" '
        f'href="{uri}" xlink:href="{uri}"/>',
        '<circle cx="736" cy="490" r="5" fill="#ff7a1a"/>',
        '<path d="M736 490h-38" stroke="#ff7a1a" stroke-width="2" opacity=".65"/>',
    ]
    return svg_doc(width, height, "".join(body), defs)


def banner_svg(uri: str) -> str:
    body = (
        f'<rect width="1320" height="380" fill="{INK}"/>'
        '<circle cx="1170" cy="-30" r="400" fill="#24150f"/>'
        '<rect x="0" y="0" width="1320" height="7" fill="#ff7a1a"/>'
        f'<image x="50" y="36" width="308" height="308" preserveAspectRatio="xMidYMid meet" '
        f'href="{uri}" xlink:href="{uri}"/>'
        f'<text x="400" y="174" fill="{LIGHT}" font-family="{FONT}" font-size="98px" '
        'font-weight="750" letter-spacing="-5px">Gym<tspan fill="#ff7a1a">On</tspan></text>'
        f'<text x="407" y="236" fill="{MUTED}" font-family="{FONT}" font-size="27px" '
        'font-weight="500">Your training. Your data. Your rules.</text>'
        f'<text x="407" y="302" fill="{ORANGE}" font-family="{FONT}" font-size="17px" '
        'font-weight="650" letter-spacing="2px">FREE &amp; OPEN SOURCE  ·  BUILT FOR YOU</text>'
    )
    return svg_doc(1320, 380, body)


def main() -> None:
    if not MASCOT.exists():
        raise SystemExit(f"GymOn mascot not found: {MASCOT}")
    if shutil.which("convert") is None:
        raise SystemExit("ImageMagick 'convert' is required to render the PNG/JPEG assets")
    uri = mascot_uri()

    dark = ROOT / "assets/readme/hero-dark.svg"
    light = ROOT / "assets/readme/hero-light.svg"
    social = ROOT / "assets/social.svg"
    banner = ROOT / "assets/banner.svg"
    write(dark, hero_svg(uri, light=False))
    write(light, hero_svg(uri, light=True))
    write(social, social_svg(uri))
    write(banner, banner_svg(uri))
    raster(dark, ROOT / "assets/readme/hero-dark.png", "2024x880")
    raster(light, ROOT / "assets/readme/hero-light.png", "2024x880")
    raster(social, ROOT / "assets/social.jpg", "1200x630", background=INK, quality=92)
    raster(banner, ROOT / "assets/banner.png", "1320x380")

    # This is generated output: start clean so legacy openGym artwork cannot leak into the kit.
    if KIT.exists():
        shutil.rmtree(KIT)
    KIT.mkdir(parents=True, exist_ok=True)
    (KIT / "logo").mkdir(parents=True, exist_ok=True)
    (KIT / "colors").mkdir(parents=True, exist_ok=True)
    (KIT / "banners").mkdir(parents=True, exist_ok=True)
    (KIT / "previews").mkdir(parents=True, exist_ok=True)
    shutil.copy2(MASCOT, KIT / "logo/gymon-mascot.png")
    lockup = KIT / "logo/gymon-logo.svg"
    lockup_light = KIT / "logo/gymon-logo-light.svg"
    write(lockup, lockup_svg(uri, LIGHT))
    write(lockup_light, lockup_svg(uri, INK))
    raster(lockup, KIT / "logo/gymon-logo.png", "900x240")
    raster(lockup_light, KIT / "logo/gymon-logo-light.png", "900x240")
    write(KIT / "colors/gymon-colors.css", f":root {{\n  --gymon-orange: {ORANGE};\n  --gymon-orange-on-light: {ORANGE_DARK};\n  --gymon-ink: {INK};\n  --gymon-surface: {SURFACE};\n  --gymon-light: {LIGHT};\n  --gymon-muted: {MUTED};\n}}\n")
    colors = {
        "name": "GymOn",
        "palette": {
            "brand orange": {"hex": ORANGE, "use": "Mascot, logo, and brand highlights on dark surfaces."},
            "accessible orange": {"hex": ORANGE_DARK, "use": "Orange text on white or light surfaces; contrast ratio exceeds 4.5:1."},
            "ink": {"hex": INK, "use": "Dark backgrounds."},
            "surface": {"hex": SURFACE, "use": "Panels and cards on dark backgrounds."},
            "light": {"hex": LIGHT, "use": "Text on dark backgrounds."},
            "muted": {"hex": MUTED, "use": "Secondary text on dark backgrounds."},
        },
        "note": "The app also offers personal accent colours; those do not change the GymOn logo or mascot.",
    }
    write(KIT / "colors/gymon-colors.json", json.dumps(colors, ensure_ascii=False, indent=2) + "\n")

    banner_svg_file = KIT / "banners/gymon-banner.svg"
    social_svg_file = KIT / "banners/gymon-social.svg"
    hero_dark_svg_file = KIT / "banners/gymon-readme-dark.svg"
    hero_light_svg_file = KIT / "banners/gymon-readme-light.svg"
    shutil.copy2(banner, banner_svg_file)
    shutil.copy2(social, social_svg_file)
    shutil.copy2(dark, hero_dark_svg_file)
    shutil.copy2(light, hero_light_svg_file)
    shutil.copy2(ROOT / "assets/banner.png", KIT / "banners/gymon-banner.png")
    shutil.copy2(ROOT / "assets/social.jpg", KIT / "banners/gymon-social-1200x630.jpg")
    shutil.copy2(ROOT / "assets/readme/hero-dark.png", KIT / "banners/gymon-readme-dark-2024x880.png")
    shutil.copy2(ROOT / "assets/readme/hero-light.png", KIT / "banners/gymon-readme-light-2024x880.png")
    shutil.copy2(ROOT / "assets/social.jpg", KIT / "previews/gymon-social-1200x630.jpg")
    shutil.copy2(ROOT / "assets/banner.png", KIT / "previews/gymon-banner-1320x380.png")
    write(KIT / "README.txt", """GymOn brand kit\n\nThe primary artwork is the black-and-orange GymOn mascot and wordmark.\nUse the orange-on-black logo on dark surfaces; use the accessible darker\norange (#a84c0c) for text on white or light surfaces. Keep clear space around\nthe mark and do not recolour, stretch, or crop it. The app's optional personal\naccent colours do not change the GymOn logo.\n\nFiles\n- logo/gymon-mascot.png: current app mascot icon\n- logo/gymon-logo.svg and .png: mascot lockup for dark surfaces (light Gym, orange On)\n- logo/gymon-logo-light.svg and .png: mascot lockup for light surfaces (dark Gym, orange On)\n- colors/gymon-colors.css and .json: brand palette\n- banners/: source SVG and rendered README, social, and site banners\n""")

    zip_path = KIT / "gymon-brand-kit.zip"
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for path in sorted(KIT.rglob("*")):
            if path.is_file() and path != zip_path:
                archive.write(path, "gymon-brand-kit/" + path.relative_to(KIT).as_posix())
    print("GymOn brand artwork and kit generated.")


if __name__ == "__main__":
    main()
