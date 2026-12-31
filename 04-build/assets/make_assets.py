from PIL import Image, ImageFilter
import os

raw = Image.open('ntmax-logo-raw.png').convert('RGB')
W, H = raw.size
# --- 1) horizontal lockup: black -> transparent via luminance ---
px = raw.load()
rgba = Image.new('RGBA', (W, H), (0, 0, 0, 0))
out = rgba.load()
for y in range(H):
    for x in range(W):
        r, g, b = px[x, y]
        m = max(r, g, b)
        a = 0 if m < 10 else min(255, int((m - 6) * 1.18))
        out[x, y] = (min(255, int(r * 255 / max(m, 1))), min(255, int(g * 255 / max(m, 1))), min(255, int(b * 255 / max(m, 1))), a)
bbox = rgba.getbbox()
logo = rgba.crop(bbox)
pad = 10
canvas = Image.new('RGBA', (logo.width + pad * 2, logo.height + pad * 2), (0, 0, 0, 0))
canvas.paste(logo, (pad, pad))
# web logo 1017x220 style
def fit_h(im, h):
    w = int(round(im.width * h / im.height))
    return im.resize((w, h), Image.LANCZOS)
big = fit_h(canvas, 220)
big.save('ntmax-logo.png')
fit_h(canvas, 121).save('ntmax-logo-tv.png')
print('logo', big.size, 'tv', fit_h(canvas, 121).size)

# --- 2) emblem icon from horizontal logo (left half content) ---
left = rgba.crop((0, 0, int(W * 0.47), H))
lb = left.getbbox()
em = left.crop(lb)
side = max(em.width, em.height)
sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
sq.paste(em, ((side - em.width) // 2, (side - em.height) // 2))
# square transparent icon with small margin
m = int(side * 0.06)
sqm = Image.new('RGBA', (side + 2 * m, side + 2 * m), (0, 0, 0, 0))
sqm.paste(sq, (m, m))
sqm.save('ntmax-emblem-transparent.png')
# opaque launcher icon (black bg)
def opaque(im, size):
    bg = Image.new('RGB', (size, size), (8, 4, 6))
    t = im.resize((size, size), Image.LANCZOS)
    bg.paste(t, (0, 0), t)
    return bg
opaque(sqm, 512).save('icon-512.png')
opaque(sqm, 192).save('icon-192.png')
opaque(sqm, 180).save('icon-180.png')
opaque(sqm, 144).save('icon-144.png')
opaque(sqm, 96).save('icon-96.png')
print('emblem', sqm.size)

# --- 3) og image 1200x630 from key art ---
art = Image.open('ntmax-art.png').convert('RGB')
tw, th = 1200, 630
ratio = tw / th
ah = int(art.width / ratio)
top = max(0, (art.height - ah) // 2 + int(art.height * 0.04))
og = art.crop((0, top, art.width, min(art.height, top + ah))).resize((tw, th), Image.LANCZOS)
og.save('og-ntmax.jpg', quality=88)
# wide banner for TV (drawable banner 320x180-ish): use art
print('og', og.size)
