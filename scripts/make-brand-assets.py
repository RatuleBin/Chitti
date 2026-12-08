"""Derives Chitti's brand assets from the owner's logo (brand/logo-source.jpeg).

The source sits on an off-white background. Only the background connected to the edges is made
transparent (flood fill from the corners), so the white inside the chain links and the white
"pixel" of the design survive. Outputs:
  public/brand/logo.png      256  transparent mark on a square canvas (in-app tiles)
  src/app/icon.png           256  mark on a white rounded-square tile (browser tab)
  src/app/favicon.ico        16/32/48  the same tile
  src/app/apple-icon.png     180  mark on a full white square (iOS rounds it itself)
"""
from collections import deque
from PIL import Image, ImageDraw

SRC = "brand/logo-source.jpeg"
BG_TOL = 60          # summed RGB distance still counted as background
EDGE_SOFTEN = 110    # distance at which an edge pixel counts as fully opaque


def transparent_mark():
    im = Image.open(SRC).convert("RGB")
    w, h = im.size
    px = im.load()
    bg = px[3, 3]
    # Flood fill from every border pixel that is background: marks them in `outside`.
    outside = bytearray(w * h)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            q.append((x, y))
    while q:
        x, y = q.popleft()
        i = y * w + x
        if outside[i]:
            continue
        c = px[x, y]
        if sum(abs(c[k] - bg[k]) for k in range(3)) > BG_TOL:
            continue
        outside[i] = 1
        if x > 0:
            q.append((x - 1, y))
        if x < w - 1:
            q.append((x + 1, y))
        if y > 0:
            q.append((x, y - 1))
        if y < h - 1:
            q.append((x, y + 1))

    out = Image.new("RGBA", (w, h))
    op = out.load()
    for y in range(h):
        for x in range(w):
            i = y * w + x
            c = px[x, y]
            if outside[i]:
                continue  # alpha stays 0
            # Edge pixels are a blend with the off-white background; give them partial alpha so
            # the mark does not carry a light fringe onto coloured tiles.
            near_edge = any(
                0 <= x + dx < w and 0 <= y + dy < h and outside[(y + dy) * w + x + dx]
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
            )
            if near_edge:
                d = sum(abs(c[k] - bg[k]) for k in range(3))
                a = max(0, min(255, int(255 * min(1.0, d / EDGE_SOFTEN))))
            else:
                a = 255
            op[x, y] = (c[0], c[1], c[2], a)
    return out


def square_crop(im, pad_ratio=0.08):
    bbox = im.getchannel("A").point(lambda v: 255 if v > 0 else 0).getbbox()
    x0, y0, x1, y1 = bbox
    side = max(x1 - x0, y1 - y0)
    pad = int(side * pad_ratio)
    side += 2 * pad
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    canvas.paste(im, (side // 2 - cx, side // 2 - cy), im)
    return canvas


def tile(mark, size, radius_ratio, bg=(255, 255, 255, 255), fill=0.84):
    """The mark centred on a (rounded) tile; outside the tile stays transparent."""
    s = int(size * fill)
    m = mark.resize((s, s), Image.LANCZOS)
    tile_im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    r = int(size * radius_ratio)
    ImageDraw.Draw(tile_im).rounded_rectangle((0, 0, size - 1, size - 1), radius=r, fill=bg)
    tile_im.alpha_composite(m, ((size - s) // 2, (size - s) // 2))
    return tile_im


if __name__ == "__main__":
    mark = square_crop(transparent_mark())
    mark.resize((256, 256), Image.LANCZOS).save("public/brand/logo.png", optimize=True)
    icon = tile(mark, 256, 0.22)
    icon.save("src/app/icon.png", optimize=True)
    icon.save("src/app/favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    tile(mark, 180, 0.0).save("src/app/apple-icon.png", optimize=True)
    print("logo.png", mark.size, "| icon.png", icon.size)
