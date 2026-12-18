#!/usr/bin/env python3
"""Generates the app icons (pure Python, no dependencies).

Run from the project root:  python3 tools/make-icons.py
Writes icons/apple-touch-icon.png (180), icons/icon-192.png, icons/icon-512.png.

The mark is deliberately abstract: a thin ring (the classic frame) around a
solid dot (the small seed a song grows from). No musical symbols.
"""
import os
import struct
import zlib

BG = (14, 14, 15)        # matches --bg in styles.css
ACCENT = (217, 174, 95)  # matches --accent in styles.css

RING_RADIUS = 0.255      # as a fraction of the icon size
RING_WIDTH = 0.034
DOT_RADIUS = 0.072


def clamp01(v):
    return 0.0 if v < 0 else 1.0 if v > 1 else v


def render(size):
    rows = []
    c = (size - 1) / 2.0
    r_ring = RING_RADIUS * size
    half_w = RING_WIDTH * size / 2.0
    r_dot = DOT_RADIUS * size
    for y in range(size):
        row = bytearray([0])  # PNG filter type 0 for this row
        dy = y - c
        for x in range(size):
            dx = x - c
            d = (dx * dx + dy * dy) ** 0.5
            # Analytic anti-aliasing: coverage from distance to each edge.
            ring = clamp01(half_w - abs(d - r_ring) + 0.5)
            dot = clamp01(r_dot - d + 0.5)
            a = max(ring, dot)
            row += bytes(round(BG[i] + (ACCENT[i] - BG[i]) * a) for i in range(3))
        rows.append(bytes(row))
    return b"".join(rows)


def chunk(tag, data):
    body = tag + data
    return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)


def write_png(path, size):
    raw = render(size)
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)  # 8-bit RGB
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)
    print(f"wrote {path} ({size}x{size}, {len(png)} bytes)")


if __name__ == "__main__":
    os.makedirs("icons", exist_ok=True)
    write_png("icons/apple-touch-icon.png", 180)
    write_png("icons/icon-192.png", 192)
    write_png("icons/icon-512.png", 512)
