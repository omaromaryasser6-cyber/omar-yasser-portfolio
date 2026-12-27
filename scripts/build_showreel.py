"""
Generate a clearly-labelled, on-brand placeholder for public/assets/videos/showreel.mp4.

No real showreel footage was supplied, so this renders a 14-second cinematic title
bumper. Replace the output MP4 with the real showreel (same filename) whenever ready.

Usage: python scripts/build_showreel.py
"""
from __future__ import annotations

import math
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "assets" / "videos" / "showreel.mp4"
POSTER = ROOT / "public" / "assets" / "posters" / "showreel.webp"
THUMB = ROOT / "public" / "assets" / "images" / "projects" / "showreel.webp"
PREVIEW = ROOT / "public" / "assets" / "videos" / "showreel-preview.mp4"

W, H, FPS, DURATION = 1280, 720, 24, 14.0
TMP = Path("C:/Users/AlBoTolA/AppData/Local/Temp/opencode/omar/showreel_frames")

CREAM = (247, 238, 232)
ROSE = (242, 164, 180)
PEACH = (255, 208, 176)
BURGUNDY = (122, 22, 51)
PINK = (228, 93, 127)
DARK = (13, 6, 9)

FONTS = Path("C:/Windows/Fonts")


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    candidates = {
        "display": ["impact.ttf", "bahnschrift.ttf", "arialbd.ttf"],
        "serif": ["georgiai.ttf", "timesi.ttf", "georgia.ttf"],
        "body": ["segoeui.ttf", "arial.ttf"],
        "bodysb": ["seguisb.ttf", "segoeuib.ttf", "arialbd.ttf"],
        "bold": ["segoeuib.ttf", "arialbd.ttf"],
    }[name]
    for file in candidates:
        p = FONTS / file
        if p.exists():
            return ImageFont.truetype(str(p), size)
    return ImageFont.load_default()


def clamp(v: float, a: float = 0.0, b: float = 1.0) -> float:
    return max(a, min(b, v))


def ease_out(t: float) -> float:
    t = clamp(t)
    return 1 - (1 - t) ** 3


def ease_in_out(t: float) -> float:
    t = clamp(t)
    return 0.5 - 0.5 * math.cos(math.pi * t)


def gradient_bg(t: float, palette: int = 0) -> np.ndarray:
    """Animated multi-radial burgundy background, returned as float RGB (H, W, 3)."""
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    nx, ny = xx / W, yy / H

    if palette == 0:
        base_top, base_bot = np.array([11, 5, 8], np.float32), np.array([42, 8, 21], np.float32)
    elif palette == 1:
        base_top, base_bot = np.array([10, 4, 8], np.float32), np.array([64, 10, 29], np.float32)
    elif palette == 2:
        base_top, base_bot = np.array([14, 6, 10], np.float32), np.array([34, 10, 19], np.float32)
    else:
        base_top, base_bot = np.array([9, 4, 7], np.float32), np.array([52, 11, 26], np.float32)

    img = base_top[None, None, :] * (1 - ny[..., None]) + base_bot[None, None, :] * ny[..., None]

    glows = [
        (0.78 + 0.06 * math.sin(t * 0.55), 0.20 + 0.08 * math.cos(t * 0.4), 0.42, PINK, 0.50),
        (0.12 + 0.05 * math.cos(t * 0.35), 0.86 + 0.05 * math.sin(t * 0.5), 0.46, BURGUNDY, 0.95),
        (0.52 + 0.14 * math.sin(t * 0.3), 0.44, 0.30, (255, 180, 150), 0.13),
    ]
    for gx, gy, rad, color, strength in glows:
        if palette == 3:
            gx, gy = 1 - gx, 0.7 - gy * 0.4
        d2 = ((nx - gx) * (W / H)) ** 2 + (ny - gy) ** 2
        g = np.exp(-d2 / (rad * rad * 0.32)) * strength
        img += g[..., None] * np.array(color, np.float32)[None, None, :]

    return img


def grain(img: np.ndarray, frame: int) -> np.ndarray:
    rng = np.random.default_rng(1000 + frame)
    noise = rng.normal(0, 4.2, (H, W, 1)).astype(np.float32)
    return np.clip(img + noise, 0, 255)


def tracked(draw: ImageDraw.ImageDraw, xy, text: str, fnt, fill, tracking: int = 4, anchor: str = "la"):
    """Draw letter-spaced text. Supports anchor 'la', 'ma', 'ra' on the first axis."""
    widths = [draw.textlength(ch, font=fnt) for ch in text]
    total = sum(widths) + tracking * max(0, len(text) - 1)
    x, y = xy
    if anchor == "ma":
        x -= total / 2
    elif anchor == "ra":
        x -= total
    for ch, w in zip(text, widths):
        draw.text((x, y), ch, font=fnt, fill=fill, anchor="la")
        x += w + tracking
    return total


def layer() -> tuple[Image.Image, ImageDraw.ImageDraw]:
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    return im, ImageDraw.Draw(im)


def composite(base: np.ndarray, rgba: Image.Image, alpha: float = 1.0) -> np.ndarray:
    if alpha < 1.0:
        a = np.asarray(rgba).astype(np.float32)
        a[..., 3] *= clamp(alpha)
        rgba = Image.fromarray(a.astype(np.uint8), "RGBA")
    fg = np.asarray(rgba.convert("RGBA")).astype(np.float32)
    a = fg[..., 3:4] / 255.0
    return base * (1 - a) + fg[..., :3] * a


def scene_intro(t: float, base: np.ndarray, local: float, length: float) -> np.ndarray:
    im, d = layer()
    reveal = ease_out(local / 0.8)
    out = 1 - ease_in_out((local - (length - 0.35)) / 0.35)

    ox = (1 - reveal) * -90
    d.text((72 + ox, 62), "PORTFOLIO  /  VOL. 01", font=font("bold", 18), fill=ROSE)
    f_big = font("display", 292)
    d.text((56 + ox, 98), "OMAR", font=f_big, fill=CREAM)
    second = ease_out((local - 0.16) / 0.8)
    d.text((122 + (1 - second) * 110, 322), "YASSER", font=f_big, fill=PEACH)

    line_w = 84 * ease_out((local - 0.35) / 0.6)
    d.rectangle((76, 572, 76 + line_w, 574), fill=ROSE)
    tracked(d, (76, 596), "VIDEO EDITOR  &  MOTION GRAPHICS DESIGNER", font("bodysb", 20), (245, 225, 220), 3)

    # decorative outlined circle + coordinates
    cx, cy = 1085, 560
    rr = 62 + 8 * math.sin(local * 1.6)
    d.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), outline=(*ROSE, 190), width=2)
    d.ellipse((cx - 6, cy - 6, cx + 6, cy + 6), fill=PEACH)
    tracked(d, (76, 662), "STORY  /  RHYTHM  /  MOTION", font("body", 14), (188, 150, 155), 4)

    base = composite(base, im, out)
    return base


def scene_title(t: float, base: np.ndarray, local: float, length: float) -> np.ndarray:
    im, d = layer()
    out = 1 - ease_in_out((local - (length - 0.35)) / 0.35)
    e = ease_out(local / 0.7)

    # film sprockets
    for i in range(16):
        x = 30 + i * 82 + (local * 30) % 82
        d.rounded_rectangle((x, 28, x + 34, 42), radius=4, fill=(*PEACH, 70))
        d.rounded_rectangle((x, 678, x + 34, 692), radius=4, fill=(*PEACH, 70))

    f_huge = font("display", 270)
    slide = (1 - e) * 160
    d.text((62 - slide, 142), "SHOW", font=f_huge, fill=CREAM)
    tw = d.textlength("SHOW", font=f_huge)
    e2 = ease_out((local - 0.14) / 0.7)
    d.text((62 + tw + 30 + (1 - e2) * 220, 142), "REEL", font=f_huge, fill=PEACH)
    tw2 = d.textlength("REEL", font=f_huge)
    d.ellipse((62 + tw + tw2 + 62, 220, 62 + tw + tw2 + 106, 264), fill=PINK)

    tracked(d, (70, 92), "A CINEMATIC COLLECTION OF FRAMES", font("body", 18), (238, 205, 205), 5)
    d.rectangle((70, 466, 70 + 520 * e2, 468), fill=(*ROSE, 170))

    # rotating orbit
    cx, cy = 1050, 550
    for k, rad in enumerate((118, 92, 64)):
        start = (local * (26 + k * 9)) % 360
        d.arc((cx - rad, cy - rad, cx + rad, cy + rad), start, start + 250, fill=(*ROSE, 160 - k * 30), width=2)
    d.text((cx, cy), "PLAY", font=font("bodysb", 20), fill=CREAM, anchor="mm")
    d.polygon([(cx - 8, cy - 36), (cx + 18, cy - 20), (cx - 8, cy - 4)], fill=PINK)

    # outlined echo word
    f_out = font("display", 180)
    tmp = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    td = ImageDraw.Draw(tmp)
    td.text((540, 478), "SHOWREEL", font=f_out, fill=(0, 0, 0, 0), stroke_width=2, stroke_fill=(*ROSE, 60))
    im.alpha_composite(tmp)

    return composite(base, im, out)


def scene_story(t: float, base: np.ndarray, local: float, length: float) -> np.ndarray:
    im, d = layer()
    out = 1 - ease_in_out((local - (length - 0.35)) / 0.35)
    e = ease_out(local / 0.75)

    tracked(d, (72, 86), "THE CRAFT", font("bold", 17), ROSE, 5)
    f_disp = font("display", 188)
    d.text((66, 118), "EVERY FRAME", font=f_disp, fill=CREAM)
    e2 = ease_out((local - 0.14) / 0.75)
    d.text((70 - (1 - e) * 120, 296), "TELLS A", font=f_disp, fill=PEACH)
    tw = d.textlength("TELLS A", font=f_disp)
    d.text((70 + tw + 36, 270 + (1 - e2) * 70), "story.", font=font("serif", 170), fill=ROSE)

    d.rectangle((72, 548, 72 + 340 * e2, 550), fill=(*PEACH, 160))
    for i, line in enumerate(("Precision in the cut. Intention in every move.", "Emotion in every single frame.")):
        d.text((74, 574 + i * 32), line, font=font("body", 21), fill=(220, 190, 190))

    # three phone frames drifting upward in a staggered parallax
    for i in range(3):
        x = 790 + i * 142
        y = 156 + i * 24 - local * (16 + i * 4)
        pw, ph = 118, 408
        d.rounded_rectangle((x, y, x + pw, y + ph), radius=26, fill=(20, 8, 13, 235), outline=(*ROSE, 110), width=2)
        d.rounded_rectangle((x + 34, y + 16, x + 84, y + 22), radius=3, fill=(*ROSE, 120))
        d.ellipse((x + 24, y + 58, x + pw - 24, y + 190), fill=(*BURGUNDY, 220))
        d.rectangle((x + 22, y + 220, x + pw - 22, y + 234), fill=(*CREAM, 200))
        d.rectangle((x + 22, y + 246, x + pw - 46, y + 254), fill=(*ROSE, 140))
        d.rectangle((x + 22, y + 264, x + pw - 60, y + 272), fill=(*ROSE, 90))
        d.text((x + 22, y + ph - 64), f"0{i + 1}", font=font("display", 42), fill=PEACH)

    return composite(base, im, out)


def scene_placeholder(t: float, base: np.ndarray, local: float, length: float) -> np.ndarray:
    im, d = layer()
    out = 1 - ease_in_out((local - (length - 0.35)) / 0.35)
    e = ease_out(local / 0.7)

    # badge
    bw = 356
    d.rounded_rectangle((W / 2 - bw / 2, 156, W / 2 + bw / 2, 206), radius=25, outline=PEACH, width=2)
    tracked(d, (W / 2, 170), "SHOWREEL PLACEHOLDER", font("bold", 18), PEACH, 4, anchor="ma")

    d.text((W / 2, 332), "COMING SOON", font=font("display", 184), fill=CREAM, anchor="mm")
    f_serif = font("serif", 66)
    d.text((W / 2, 448), "The official reel is on its way.", font=f_serif, fill=ROSE, anchor="mm")

    d.text((W / 2, 520), "Replace  /public/assets/videos/showreel.mp4  with your real showreel.", font=font("body", 19), fill=(214, 186, 186), anchor="mm")

    # progress bar tied to scene time
    x0, x1, y = 410, 870, 592
    d.rounded_rectangle((x0, y, x1, y + 3), radius=2, fill=(255, 255, 255, 40))
    d.rounded_rectangle((x0, y, x0 + (x1 - x0) * ease_in_out(local / (length - 0.2)), y + 3), radius=2, fill=PEACH)
    d.ellipse((94, 104, 122, 132), outline=(*ROSE, 140), width=2)
    d.ellipse((W - 128, H - 138, W - 88, H - 98), outline=(*PEACH, 120), width=2)

    return composite(base, im, out)


def scene_outro(t: float, base: np.ndarray, local: float, length: float) -> np.ndarray:
    im, d = layer()
    fade_end = 1 - ease_in_out((local - (length - 0.6)) / 0.55)
    e = ease_out(local / 0.8)

    tracked(d, (72, 76), "LET'S CREATE SOMETHING", font("bold", 18), ROSE, 5)
    f_disp = font("display", 204)
    d.text((64, 106 - (1 - e) * 30), "UNFORGETTABLE.", font=f_disp, fill=CREAM)
    d.text((70, 300), "Omar Yasser", font=font("serif", 106), fill=PEACH)
    d.rectangle((72, 454, 72 + 420 * e, 456), fill=(*ROSE, 150))
    tracked(d, (72, 486), "VIDEO EDITOR  &  MOTION GRAPHICS DESIGNER", font("bodysb", 20), CREAM, 3)
    d.text((72, 588), "01140952597   /   01129609053", font=font("body", 22), fill=(224, 194, 194))
    d.text((72, 626), "WhatsApp  ·  01129609053     @montage.x6", font=font("body", 18), fill=(184, 150, 155))

    cx, cy, rr = 1090, 470, 82 + 5 * math.sin(local * 2.0)
    d.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), outline=(*PEACH, 190), width=2)
    d.polygon([(cx - 16, cy - 34), (cx + 32, cy), (cx - 16, cy + 34)], fill=PINK)

    return composite(base, im, fade_end)


SCENES = [
    (2.8, 0, scene_intro),
    (3.4, 1, scene_title),
    (3.4, 2, scene_story),
    (2.4, 3, scene_placeholder),
    (2.0, 3, scene_outro),
]


def render_frame(frame: int) -> Image.Image:
    t = frame / FPS
    elapsed = 0.0
    for length, palette, fn in SCENES:
        if t < elapsed + length or (length, fn) == (SCENES[-1][0], SCENES[-1][2]):
            local = t - elapsed
            base = gradient_bg(t, palette)
            base = fn(t, base, local, length)
            base = grain(base, frame)
            return Image.fromarray(base.astype(np.uint8), "RGB")
        elapsed += length
    return Image.new("RGB", (W, H), DARK)


def main() -> None:
    TMP.mkdir(parents=True, exist_ok=True)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    POSTER.parent.mkdir(parents=True, exist_ok=True)
    THUMB.parent.mkdir(parents=True, exist_ok=True)

    total = int(DURATION * FPS)
    for i in range(total):
        render_frame(i).save(TMP / f"f_{i:04d}.jpg", quality=93)
        if i % 48 == 0:
            print(f"  frame {i}/{total}", flush=True)

    run = lambda cmd: subprocess.run(cmd, check=True)
    run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-framerate", str(FPS), "-i", str(TMP / "f_%04d.jpg"),
        "-c:v", "libx264", "-preset", "medium", "-crf", "22",
        "-pix_fmt", "yuv420p", "-profile:v", "high", "-movflags", "+faststart",
        "-an", str(OUT),
    ])

    # Poster + lighter card thumbnail.
    subprocess.run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-ss", "4.7", "-i", str(OUT), "-frames:v", "1",
        "-c:v", "libwebp", "-quality", "86", str(POSTER),
    ], check=True)
    subprocess.run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-ss", "4.7", "-i", str(OUT), "-frames:v", "1", "-vf", "scale=960:-2",
        "-c:v", "libwebp", "-quality", "82", str(THUMB),
    ], check=True)

    # A tiny, silent, low-bitrate teaser used only for hover-to-preview on the showreel card.
    subprocess.run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(OUT), "-t", "6", "-vf", "scale=640:-2", "-an",
        "-c:v", "libx264", "-preset", "faster", "-crf", "28",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(PREVIEW),
    ], check=True)

    size = OUT.stat().st_size / 1_048_576
    print(f"Showreel placeholder ready: {OUT} ({size:.2f} MB)")


if __name__ == "__main__":
    main()
