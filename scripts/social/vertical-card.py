#!/usr/bin/env python3
"""
Vertical social card builder — 1080x1920 (TikTok/Reels/Shorts) from a
landscape SVGator currency card mp4. Two-window numbers hook up top,
the card animation in the center band, closing question + citation below.

Usage:
  python3 scripts/social/vertical-card.py <input.mp4> <output.mp4> \
      --loss "-63%" --gain "+7%" \
      --line1 "The cedi doesn't move in one direction." \
      --line2 "It moves in years you can't predict." \
      --question "Which year is next year?"

Requires ffmpeg + Pillow. Numbers must come from currency-risk.ts — never
invented; windows are indicative mid-market and the citation is mandatory.
"""
import argparse
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont

W, H = 1080, 1920
BG_HEX = "0F1729"  # sampled from the SVGator cards — brand dark
WHITE = (235, 240, 248)
AMBER = (245, 166, 35)
GREEN = (74, 222, 128)
MUTED = (148, 163, 190)

FONT_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
FONT_REG = "/System/Library/Fonts/Helvetica.ttc"


def build_overlay(args, path):
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    def font(size, bold=True):
        return ImageFont.truetype(FONT_BOLD if bold else FONT_REG, size)

    def center(y, text, f, fill):
        bb = d.textbbox((0, 0), text, font=f)
        d.text(((W - (bb[2] - bb[0])) / 2, y), text, font=f, fill=fill)

    f_big, f_label = font(96), font(44, bold=False)
    y = 150
    d.text((110, y), "5 YEARS", font=f_label, fill=MUTED)
    bb = d.textbbox((0, 0), args.loss, font=f_big)
    d.text((W - 110 - (bb[2] - bb[0]), y - 28), args.loss, font=f_big, fill=AMBER)
    y += 130
    d.text((110, y), "LAST YEAR", font=f_label, fill=MUTED)
    bb = d.textbbox((0, 0), args.gain, font=f_big)
    d.text((W - 110 - (bb[2] - bb[0]), y - 28), args.gain, font=f_big, fill=GREEN)
    y += 120
    center(y, "same currency.", font(52, bold=False), WHITE)

    center(1360, args.line1, font(46, bold=False), WHITE)
    center(1435, args.line2, font(46, bold=False), WHITE)
    center(1540, args.question, font(64), AMBER)
    center(1790, "central banks · IMF · World Bank — facts, not advice", font(30, bold=False), MUTED)
    center(1840, "@persidiandotcom", font(30, bold=False), MUTED)
    ov.save(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("inp")
    ap.add_argument("out")
    ap.add_argument("--loss", required=True)
    ap.add_argument("--gain", required=True)
    ap.add_argument("--line1", required=True)
    ap.add_argument("--line2", required=True)
    ap.add_argument("--question", required=True)
    args = ap.parse_args()

    overlay = "/tmp/vertical-overlay.png"
    build_overlay(args, overlay)

    dur = subprocess.run(
        ["ffprobe", "-v", "quiet", "-show_entries", "format=duration", "-of", "csv=p=0", args.inp],
        capture_output=True, text=True,
    ).stdout.strip()
    cmd = [
        "ffmpeg", "-y",
        "-f", "lavfi", "-i", f"color=c=0x{BG_HEX}:size={W}x{H}:duration={dur}:rate=30",
        "-i", args.inp, "-i", overlay,
        "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
        "-filter_complex",
        "[1:v]scale=1080:-2,fps=30[card];[0:v][card]overlay=(W-w)/2:(H-h)/2+90[tmp];"
        "[tmp][2:v]overlay=0:0,format=yuv420p[out]",
        "-map", "[out]", "-map", "3:a",
        "-c:v", "libx264", "-profile:v", "high", "-crf", "20",
        "-c:a", "aac", "-shortest", "-movflags", "+faststart", args.out,
    ]
    r = subprocess.run(cmd, capture_output=True)
    if r.returncode != 0:
        sys.stderr.write(r.stderr.decode()[-800:])
        sys.exit(1)
    print(f"built {args.out}")


if __name__ == "__main__":
    main()
