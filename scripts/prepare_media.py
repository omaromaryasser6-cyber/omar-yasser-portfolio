"""
Build web-optimised copies of Omar's original footage.

Originals at the project root are NEVER modified or overwritten. Every output is
written to public/assets/... with its own descriptive filename.

Usage:  python scripts/prepare_media.py
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public" / "assets"

# source -> (folder, slug, poster timestamp as fraction of duration)
MEDIA = {
    "assets videos.mp4": ("reels", "before-after-plants", 0.22),
    "assets videos2.mp4": ("reels", "talking-head-overlay", 0.35),
    "assetsvideos 3.mp4": ("reels", "before-after-creator", 0.42),
    "assetsvideos 4.mp4": ("motion", "ramadan-night", 0.55),
    "assetsvideos 5.mp4": ("motion", "paper-cut-fitness", 0.35),
    "assetsvideos 6.mp4": ("commercial", "clinic-interview", 0.42),
    "assetsvideos 7.mp4": ("promotional", "episode-teaser", 0.44),
    "assetsvideos 8.mp4": ("motion", "books-and-time", 0.32),
    "assetsvideos 9.mp4": ("promotional", "montage-x-channel", 0.52),
    "assetsvideos 10.mp4": ("promotional", "edit-service-promo", 0.5),
    "assetsvideos 11.mp4": ("reels", "creator-before-after", 0.42),
    "assetsvideos12.mp4": ("promotional", "ramadan-episode-teaser", 0.46),
    "assetsvideos 13.mp4": ("motion", "kinetic-type-red", 0.44),
    "assetsvideos 14.mp4": ("motion", "arabic-quote-motion", 0.45),
    "assetsvideos15.mp4": ("promotional", "program-promo", 0.55),
    "assetsvideos 16.mp4": ("motion", "tech-title-motion", 0.5),
    "assetsvideos17.mp4": ("commercial", "rosy-gym-promo", 0.43),
    "assetsvideos8.mp4": ("commercial", "offer-reel-fifteen", 0.62),
}


def probe(path: Path) -> tuple[float, int, int]:
    out = subprocess.run(
        [
            "ffprobe", "-v", "error",
            "-show_entries", "format=duration:stream=width,height,codec_type",
            "-of", "json", str(path),
        ],
        capture_output=True, text=True, check=True,
    ).stdout
    data = json.loads(out)
    video = next(s for s in data["streams"] if s.get("codec_type") == "video")
    return float(data["format"]["duration"]), int(video["width"]), int(video["height"])


def run(cmd: list[str]) -> None:
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode != 0:
        raise RuntimeError(p.stderr[-1800:])


def build_one(source_name: str) -> str:
    folder, slug, tfrac = MEDIA[source_name]
    src = ROOT / source_name
    dur, w, h = probe(src)
    portrait = h > w

    out_dir = PUBLIC / "videos" / folder
    out_dir.mkdir(parents=True, exist_ok=True)
    thumb_dir = PUBLIC / "images" / "projects"
    poster_dir = PUBLIC / "posters"
    thumb_dir.mkdir(parents=True, exist_ok=True)
    poster_dir.mkdir(parents=True, exist_ok=True)

    target = out_dir / f"{slug}.mp4"

    # 720x1280 for vertical deliverables, 1080p for landscape deliverables.
    if portrait:
        scale = "scale=720:1280:flags=lanczos"
        crf = "26"
    else:
        scale = "scale=1920:1080:flags=lanczos:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2"
        crf = "24"

    run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(src),
        "-vf", scale,
        "-c:v", "libx264", "-preset", "faster", "-crf", crf,
        "-profile:v", "high", "-level", "4.0", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k", "-ac", "2",
        "-movflags", "+faststart",
        str(target),
    ])

    # Thumbnail (card, lighter) and poster (player, sharper) at the same tasteful frame.
    t = max(0.0, min(dur - 0.25, dur * tfrac))
    thumb_w = 480 if portrait else 960
    poster_w = 720 if portrait else 1280
    thumb = thumb_dir / f"{slug}.webp"
    poster = poster_dir / f"{slug}.webp"

    run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-ss", f"{t:.2f}", "-i", str(src), "-frames:v", "1",
        "-vf", f"scale={thumb_w}:-2:flags=lanczos",
        "-c:v", "libwebp", "-quality", "80", "-compression_level", "5",
        str(thumb),
    ])
    run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-ss", f"{t:.2f}", "-i", str(src), "-frames:v", "1",
        "-vf", f"scale={poster_w}:-2:flags=lanczos",
        "-c:v", "libwebp", "-quality", "84", "-compression_level", "5",
        str(poster),
    ])

    new_dur, _, _ = probe(target)
    size_mb = target.stat().st_size / 1_048_576
    return f"{slug:<24} {new_dur:5.1f}s  {size_mb:5.1f} MB  ({folder})"


def main() -> None:
    # Portrait is copied byte-for-byte, never replaced or regenerated.
    profile_dir = PUBLIC / "images" / "profile"
    profile_dir.mkdir(parents=True, exist_ok=True)
    src_portrait = ROOT / "omar.webp"
    if src_portrait.exists():
        shutil.copy2(src_portrait, profile_dir / "omar.webp")

    missing = [name for name in MEDIA if not (ROOT / name).exists()]
    if missing:
        print("Missing source files:", missing)
        sys.exit(1)

    print(f"Building {len(MEDIA)} web-optimised videos from untouched originals...\n")
    failures: list[str] = []
    with ThreadPoolExecutor(max_workers=3) as pool:
        jobs = {pool.submit(build_one, name): name for name in MEDIA}
        for job in as_completed(jobs):
            name = jobs[job]
            try:
                print("OK  " + job.result(), flush=True)
            except Exception as exc:  # noqa: BLE001
                failures.append(name)
                print(f"ERR {name}: {exc}", flush=True)
    if failures:
        print("Failures:", failures)
        sys.exit(1)
    print("\nAll web media ready in public/assets/.")


if __name__ == "__main__":
    main()
