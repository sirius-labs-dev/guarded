#!/usr/bin/env python3
"""Draws Guarded's icon set and the dApp Store listing images.

    python3 dapp-store/make-assets.py

Needs Pillow, and `npm install` in app/ first: the lettering uses the app's own fonts
(Spectral, IBM Plex Sans, IBM Plex Mono) from app/node_modules. Everything is drawn here
or taken from docs/screens, so the images can be made again after a screen changes.

The colours are the app's (app/src/global.css): ink, bone, and nothing else. The mark is
the shield inside a seal's ring.
"""
import math
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP_IMAGES = os.path.join(ROOT, "app", "assets", "images")
STORE = os.path.join(ROOT, "dapp-store", "assets")
SCREENS = os.path.join(ROOT, "docs", "screens")
FONTS = os.path.join(ROOT, "app", "node_modules", "@expo-google-fonts")

INK = (11, 16, 14)          # --background
SURFACE = (18, 25, 22)      # --surface
HAIRLINE = (58, 64, 60)     # --separator
BONE = (237, 232, 220)      # --foreground
MUTED = (155, 163, 157)     # --muted
WHITE = (255, 255, 255)

FACES = {
    "verdict": ("spectral", "500Medium", "Spectral_500Medium.ttf"),
    "ui": ("ibm-plex-sans", "400Regular", "IBMPlexSans_400Regular.ttf"),
    "ui-medium": ("ibm-plex-sans", "500Medium", "IBMPlexSans_500Medium.ttf"),
    "data": ("ibm-plex-mono", "500Medium", "IBMPlexMono_500Medium.ttf"),
}


def font(face, size):
    return ImageFont.truetype(os.path.join(FONTS, *FACES[face]), size)


def cubic(p0, p1, p2, p3, steps=48):
    points = []
    for i in range(steps + 1):
        t = i / steps
        a, b, c, d = (1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t ** 2, t ** 3
        points.append((a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]))
    return points


def shield_outline():
    """The shield in its own units: x from -0.4 to 0.4, y from 0 (top) to 1 (tip)."""
    right = cubic((0, 0), (0.14, 0.085), (0.27, 0.125), (0.40, 0.135)) + cubic((0.40, 0.47), (0.40, 0.74), (0.20, 0.91), (0, 1.0))
    left = [(-x, y) for x, y in reversed(right)]
    return right + left


CHECK = [(-0.165, 0.50), (-0.045, 0.625), (0.185, 0.365)]
CHECK_WIDTH = 0.092


def shield_mask(size, height, check=True, center_y=0.5):
    """An L-mode mask of the shield, `height` of the canvas tall, with the check cut out."""
    scale = 4
    canvas = size * scale
    h = height * canvas
    top = center_y * canvas - h / 2
    place = lambda p: (canvas / 2 + p[0] * h, top + p[1] * h)
    mask = Image.new("L", (canvas, canvas), 0)
    draw = ImageDraw.Draw(mask)
    draw.polygon([place(p) for p in shield_outline()], fill=255)
    if check:
        width = CHECK_WIDTH * h
        points = [place(p) for p in CHECK]
        draw.line(points, fill=0, width=round(width), joint="curve")
        for x, y in points:
            draw.ellipse((x - width / 2, y - width / 2, x + width / 2, y + width / 2), fill=0)
    return mask.resize((size, size), Image.LANCZOS)


def seal_mask(size, diameter=0.72, center_y=0.5):
    """An L-mode mask of the mark: a ring, a milled edge inside it, and the shield with its check."""
    scale = 4
    canvas = size * scale
    cx, cy = canvas / 2, center_y * canvas
    radius = diameter * canvas / 2
    mask = Image.new("L", (canvas, canvas), 0)
    draw = ImageDraw.Draw(mask)
    ring = max(2, round(radius * 0.052))
    draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), outline=255, width=ring)
    # The milled edge: short strokes all the way round, as on the rim of a seal.
    outer, inner, stroke = radius * 0.875, radius * 0.805, max(2, round(radius * 0.026))
    for index in range(72):
        angle = math.radians(index * 5)
        x, y = math.cos(angle), math.sin(angle)
        draw.line((cx + x * inner, cy + y * inner, cx + x * outer, cy + y * outer), fill=255, width=stroke)
    mask = mask.resize((size, size), Image.LANCZOS)
    # The shield is as tall as the ring's radius, and sits a touch low, as its weight is at the top.
    shield = shield_mask(size, diameter * 0.5, center_y=center_y + diameter * 0.012)
    mask.paste(255, (0, 0), shield)
    return mask


def mark(size, diameter, color=BONE, seal=True):
    """The mark on a transparent canvas: the seal, or the shield alone where a ring would be too fine."""
    layer = Image.new("RGBA", (size, size), color + (0,))
    layer.putalpha(seal_mask(size, diameter) if seal else shield_mask(size, diameter))
    return layer


def app_icon(size, diameter=0.72):
    """The full icon: the bone mark on ink. No gradient, no shadow."""
    icon = Image.new("RGB", (size, size), INK)
    icon.paste(BONE, (0, 0), seal_mask(size, diameter))
    return icon


def rounded(image, radius):
    mask = Image.new("L", image.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, image.size[0] - 1, image.size[1] - 1), radius, fill=255)
    out = image.convert("RGBA")
    out.putalpha(mask)
    return out


def phone(name, width):
    """A screenshot from docs/screens as a phone: rounded, with a hairline edge."""
    shot = Image.open(os.path.join(SCREENS, name)).convert("RGB")
    height = round(shot.height * width / shot.width)
    shot = shot.resize((width, height), Image.LANCZOS)
    edge = max(3, width // 110)
    body = Image.new("RGB", (width + 2 * edge, height + 2 * edge), HAIRLINE)
    body.paste(shot, (edge, edge), rounded(shot, width // 18).getchannel("A"))
    return rounded(body, width // 18 + edge)


def paste_with_shadow(canvas, layer, position, blur=30, offset=20, strength=0.6):
    alpha = layer.getchannel("A")
    pad = blur * 3
    shadow = Image.new("L", (layer.width + 2 * pad, layer.height + 2 * pad), 0)
    shadow.paste(alpha, (pad, pad + offset))
    shadow = shadow.filter(ImageFilter.GaussianBlur(blur)).point(lambda v: int(v * strength))
    canvas.paste((0, 0, 0), (position[0] - pad, position[1] - pad), shadow)
    canvas.paste(layer, position, layer)


def centered(draw, text, y, face, fill, width):
    box = draw.textbbox((0, 0), text, font=face)
    draw.text(((width - (box[2] - box[0])) / 2 - box[0], y), text, font=face, fill=fill)


def spaced(draw, position, text, face, fill, spacing):
    """Text with letter-spacing, as the app sets its small labels."""
    x, y = position
    for letter in text:
        draw.text((x, y), letter, font=face, fill=fill)
        x += draw.textlength(letter, font=face) + spacing


def banner():
    """1200x600, shown at the top of the listing behind the app icon."""
    image = Image.new("RGB", (1200, 600), SURFACE)
    draw = ImageDraw.Draw(image)
    image.paste(BONE, (78, 116), seal_mask(168, 0.94))
    draw.text((276, 124), "Guarded", font=font("verdict", 108), fill=BONE)
    draw.text((88, 330), "The chain stops unsafe token buys.", font=font("ui-medium", 36), fill=BONE)
    # Everything on the left stays clear of the phones, which start at x = 748.
    spaced(draw, (90, 400), "COINGECKO DATA  ·  ON-CHAIN RULES  ·  RUG ALARM", font("data", 15), MUTED, 2.2)
    paste_with_shadow(image, phone("02-report-pass.png", 232), (748, 92))
    paste_with_shadow(image, phone("11-chain-rejected-price.png", 232), (936, 148))
    return image


SCREENSHOTS = [
    ("02-report-pass.png", "A risk report for any token", "Liquidity, holders, authorities and pool age, from CoinGecko"),
    ("07-guarded-buy.png", "Buy only if your rules hold", "One transaction: check, swap, check again"),
    ("11-chain-rejected-price.png", "Unsafe? The chain undoes it.", "A Solana program reverts the whole transaction"),
    ("10-bought.png", "Safe buys go through", "Every rule is verified inside the transaction"),
    ("15-alarms.png", "A rug alarm with a way out", "Liquidity or price falls sharply: a guarded exit is one tap away"),
    ("16-rules.png", "Your limits, in your account", "Kept on-chain, changed only with your wallet's signature"),
]


def screenshot(name, title, subtitle):
    """1080x1920 (9:16): a caption over the whole screen as a phone."""
    image = Image.new("RGB", (1080, 1920), SURFACE)
    draw = ImageDraw.Draw(image)
    centered(draw, title, 78, font("verdict", 72), BONE, 1080)
    centered(draw, subtitle, 190, font("ui", 31), MUTED, 1080)
    device = phone(name, 690)
    paste_with_shadow(image, device, ((1080 - device.width) // 2, 296))
    return image


def save(image, path, mode=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    (image.convert(mode) if mode else image).save(path, optimize=True)
    print(f"{os.path.relpath(path, ROOT):58} {image.width}x{image.height}")


def main():
    # The app's own icons (app.json points at these).
    save(app_icon(1024), os.path.join(APP_IMAGES, "icon.png"), "RGB")
    # Android crops an adaptive icon to as little as the middle two thirds: the mark stays inside that.
    save(Image.new("RGB", (512, 512), INK), os.path.join(APP_IMAGES, "android-icon-background.png"), "RGB")
    save(mark(512, 0.52), os.path.join(APP_IMAGES, "android-icon-foreground.png"))
    save(mark(432, 0.52, WHITE), os.path.join(APP_IMAGES, "android-icon-monochrome.png"))
    save(mark(384, 0.88), os.path.join(APP_IMAGES, "splash-icon.png"))
    # A status-bar icon is a few millimetres wide: the shield alone, in white (Android tints it).
    save(mark(96, 0.92, WHITE, seal=False), os.path.join(APP_IMAGES, "notification-icon.png"))
    save(app_icon(192, 0.80).resize((48, 48), Image.LANCZOS), os.path.join(APP_IMAGES, "favicon.png"), "RGB")
    # The listing.
    save(app_icon(1024).resize((512, 512), Image.LANCZOS), os.path.join(STORE, "icon-512.png"), "RGB")
    save(banner(), os.path.join(STORE, "banner-1200x600.png"), "RGB")
    for index, (name, title, subtitle) in enumerate(SCREENSHOTS, 1):
        save(screenshot(name, title, subtitle), os.path.join(STORE, "screenshots", f"{index:02d}-{name}"), "RGB")


if __name__ == "__main__":
    main()
