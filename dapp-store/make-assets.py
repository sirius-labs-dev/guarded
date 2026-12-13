#!/usr/bin/env python3
"""Draws Guarded's icon set and the dApp Store listing images.

    python3 dapp-store/make-assets.py

Needs Pillow. The lettering uses Helvetica Neue from macOS; on another system set
GUARDED_FONT to a .ttf/.ttc file. Everything is drawn here or taken from docs/screens,
so the images can be made again after a screen changes.
"""
import os
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP_IMAGES = os.path.join(ROOT, "app", "assets", "images")
STORE = os.path.join(ROOT, "dapp-store", "assets")
SCREENS = os.path.join(ROOT, "docs", "screens")

BLUE_LIGHT = (62, 160, 246)   # top left of the gradient
BLUE_DEEP = (13, 92, 196)     # bottom right
WHITE = (255, 255, 255)
INK = (9, 30, 66)

FONT = os.environ.get("GUARDED_FONT", "/System/Library/Fonts/HelveticaNeue.ttc")


def font(size, bold=True):
    try:
        # In HelveticaNeue.ttc index 1 is Bold and 0 is Regular.
        return ImageFont.truetype(FONT, size, index=1 if bold else 0)
    except OSError:
        return ImageFont.load_default(size)


def gradient(width, height):
    """A diagonal blend from BLUE_LIGHT (top left) to BLUE_DEEP (bottom right)."""
    ramp = Image.linear_gradient("L").resize((256, 256))
    diagonal = Image.blend(ramp, ramp.rotate(90), 0.5).resize((width, height), Image.BICUBIC)
    return Image.composite(Image.new("RGB", (width, height), BLUE_DEEP), Image.new("RGB", (width, height), BLUE_LIGHT), diagonal)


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


def shadow_of(mask, blur, offset, strength):
    soft = ImageChops.offset(mask, 0, offset).filter(ImageFilter.GaussianBlur(blur))
    return soft.point(lambda v: int(v * strength))


def mark(size, height, color=WHITE):
    """The shield on a transparent canvas."""
    layer = Image.new("RGBA", (size, size), color + (0,))
    layer.putalpha(shield_mask(size, height))
    return layer


def app_icon(size, height=0.64):
    """The full icon: gradient, a soft shadow, the white shield; the check shows the gradient."""
    icon = gradient(size, size)
    solid = shield_mask(size, height, check=False)
    icon.paste(INK, (0, 0), shadow_of(solid, size * 0.03, round(size * 0.018), 0.35))
    icon.paste(WHITE, (0, 0), shield_mask(size, height))
    return icon


def rounded(image, radius):
    mask = Image.new("L", image.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, image.size[0] - 1, image.size[1] - 1), radius, fill=255)
    out = image.convert("RGBA")
    out.putalpha(mask)
    return out


def phone(name, width):
    """A screenshot from docs/screens as a phone: rounded, with a dark edge."""
    shot = Image.open(os.path.join(SCREENS, name)).convert("RGB")
    height = round(shot.height * width / shot.width)
    shot = shot.resize((width, height), Image.LANCZOS)
    edge = max(6, width // 70)
    body = Image.new("RGB", (width + 2 * edge, height + 2 * edge), INK)
    body.paste(shot, (edge, edge), rounded(shot, width // 18).getchannel("A"))
    return rounded(body, width // 18 + edge)


def paste_with_shadow(canvas, layer, position, blur=28, offset=18, strength=0.45):
    alpha = layer.getchannel("A")
    pad = blur * 3
    shadow = Image.new("L", (layer.width + 2 * pad, layer.height + 2 * pad), 0)
    shadow.paste(alpha, (pad, pad + offset))
    shadow = shadow.filter(ImageFilter.GaussianBlur(blur)).point(lambda v: int(v * strength))
    canvas.paste(INK, (position[0] - pad, position[1] - pad), shadow)
    canvas.paste(layer, position, layer)


def centered(draw, text, y, size, fill, width, bold=True):
    face = font(size, bold)
    box = draw.textbbox((0, 0), text, font=face)
    draw.text(((width - (box[2] - box[0])) / 2 - box[0], y), text, font=face, fill=fill)


def banner():
    """1200x600, shown at the top of the listing behind the app icon."""
    image = gradient(1200, 600)
    draw = ImageDraw.Draw(image)
    image.paste(WHITE, (84, 150), shield_mask(150, 0.96))
    draw.text((252, 158), "Guarded", font=font(112), fill=WHITE)
    draw.text((92, 334), "The chain stops unsafe token buys.", font=font(35), fill=WHITE)
    draw.text((92, 392), "CoinGecko risk report  ·  your rules, on-chain  ·  rug alarm", font=font(22, bold=False), fill=(222, 236, 252))
    paste_with_shadow(image, phone("02-report-pass.png", 232), (752, 96))
    paste_with_shadow(image, phone("11-chain-rejected-price.png", 232), (938, 150))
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
    image = gradient(1080, 1920)
    draw = ImageDraw.Draw(image)
    centered(draw, title, 84, 68, WHITE, 1080)
    centered(draw, subtitle, 184, 32, (222, 236, 252), 1080, bold=False)
    device = phone(name, 690)
    paste_with_shadow(image, device, ((1080 - device.width) // 2, 292))
    return image


def save(image, path, mode=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    (image.convert(mode) if mode else image).save(path, optimize=True)
    print(f"{os.path.relpath(path, ROOT):58} {image.width}x{image.height}")


def main():
    # The app's own icons (app.json points at these).
    save(app_icon(1024), os.path.join(APP_IMAGES, "icon.png"), "RGB")
    save(gradient(512, 512), os.path.join(APP_IMAGES, "android-icon-background.png"), "RGB")
    save(mark(512, 0.50), os.path.join(APP_IMAGES, "android-icon-foreground.png"))
    save(mark(432, 0.50), os.path.join(APP_IMAGES, "android-icon-monochrome.png"))
    save(mark(384, 0.94), os.path.join(APP_IMAGES, "splash-icon.png"))
    save(mark(96, 0.92), os.path.join(APP_IMAGES, "notification-icon.png"))
    save(app_icon(192).resize((48, 48), Image.LANCZOS), os.path.join(APP_IMAGES, "favicon.png"), "RGB")
    # The listing.
    save(app_icon(1024).resize((512, 512), Image.LANCZOS), os.path.join(STORE, "icon-512.png"), "RGB")
    save(banner(), os.path.join(STORE, "banner-1200x600.png"), "RGB")
    for index, (name, title, subtitle) in enumerate(SCREENSHOTS, 1):
        save(screenshot(name, title, subtitle), os.path.join(STORE, "screenshots", f"{index:02d}-{name}"), "RGB")


if __name__ == "__main__":
    main()
