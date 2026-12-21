#!/usr/bin/env python3
"""Builds sprites.js (pixel-art character for the life path) from the maps below.
Usage: python3 tools/make_sprites.py [preview.ppm]   (preview: all frames side by side, 1px = 1 pixel)"""
import json, os, sys
PAL = {'o': '#2b1d1a', 'h': '#3d261c', 'H': '#5a3a2b', 's': '#f2c9a8', 'S': '#d9a583', 'g': '#33343d', 'w': '#cfe6f2', 'G': '#5e5a66', 'L': '#e3f1f8',
       'e': '#241a17', 'j': '#3a2219', 'c': '#ead7b1', 'r': '#c9563d', 't': '#4b2b23',
       'z': '#c9ccd2', 'p': '#aeb6bd', 'P': '#8d969e', 'b': '#2c2c2f'}
W, H = 16, 24

HEAD = [  # front-facing head + neck (rows 0-11): thin round glasses
 "....oooooooo....",
 "...ohhhHhhhho...",
 "..ohhHhhhhhhho..",
 "..ohhhhhHhhhho..",
 "..ohhhhhhhhhho..",
 "..oshhsssshhso..",
 "..ossGGssGGsso..",
 "..osGeLGGeLGso..",
 "..ossGGssGGsso..",
 "..osssSSSSssso..",
 "...ossssssssso..",
 ".....osssso.....",
]
BODY = [  # rows 12-18 : jacket (cream yoke, red stripe, open zip showing shirt), arms down
 ".occccjttjcccco.",
 ".occccjttjcccco.",
 ".ojjjjzttzjjjjo.",
 ".orrrrzttzrrrro.",
 ".ojjjjzttzjjjjo.",
 ".ojjjjzttzjjjjo.",
 ".ojjjjzttzjjjjo.",
]
LEGS = [  # rows 19-23 : hands, jeans, shoes
 ".osssopppppossso",
 "..ooopppppppooo.",
 ".....ppPPPpp....",
 ".....ppP.Ppp....",
 ".....bbb..bbb...",
]
# fix row widths of LEGS by construction
LEGS = [
 ".osso.pppppp.oso".replace('oso', 'sso'),
 "..oo.pppppppp.o.",
 "....ppppPPpppp..",
 "....pppp..pppp..",
 "....bbbb..bbbb..",
]
front = HEAD + BODY + LEGS

def sh(rows, dx):  # shift columns
    out = []
    for r in rows:
        r = ('.' * dx + r)[:W] if dx > 0 else (r[-dx:] + '.' * (-dx))
        out.append(r)
    return out

# 3/4 view (facing diagonally to the right): face features shifted right, zip line off-centre, one ear
HEAD_34 = HEAD[:4] + ['..o' + 'h' + r[3:12] + 'o..' for r in HEAD[4:10]] + HEAD[10:]
BODY_34 = [
 ".occccjtttjccco.",
 ".occccjtttjccco.",
 ".ojjjjzttzjjjjo.",
 ".orrrrzttzrrrro.",
 ".ojjjjzttzjjjjo.",
 ".ojjjjzttzjjjjo.",
 ".ojjjjzttzjjjjo.",
]
side = HEAD_34 + BODY_34 + LEGS

def bob(rows):  # body drops one pixel (squash): everything above the legs moves down, one jeans row is lost
    return ['.' * W] + rows[:19] + rows[20:]

def wave(rows, f):  # raise the viewer's-left arm (character's right hand)
    r = [list(x) for x in rows]
    for y in range(12, 20):  # clear arm area (cols 0-3) rows 14..19
        pass
    for y in range(14, 20):
        for x in range(0, 4): r[y][x] = '.'
    # upper arm going up and out
    up = [(1, 13), (1, 12), (0, 11), (0, 10)] if f == 0 else [(1, 13), (1, 12), (1, 11), (2, 10)]
    for x, y in up: r[y][x] = 'j'
    hand = [(0, 9), (1, 9), (0, 8), (1, 8)] if f == 0 else [(1, 9), (2, 9), (1, 8), (2, 8)]
    for x, y in hand: r[y][x] = 's'
    for y in range(14, 17): r[y][1] = 'j'
    for y in range(14, 17): r[y][2] = 'j'
    return [''.join(x) for x in r]

frames = {
    'side': [side, bob(side)],
    'front': [front, bob(front)],
    'wave': [wave(front, 0), wave(front, 1)],
}
for k, fr in frames.items():
    for rows in fr:
        assert len(rows) == H, (k, len(rows))
        for i, r in enumerate(rows): assert len(r) == W, (k, i, len(r), r)
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
open(os.path.join(root, 'sprites.js'), 'w').write(
    'window.SPRITES=' + json.dumps({'palette': PAL, 'w': W, 'h': H, 'frames': frames}, separators=(',', ':')) + ';\n')
if len(sys.argv) > 1:
    names = [(k, i) for k, fr in frames.items() for i in range(len(fr))]
    S = 1; gap = 2; tw = len(names) * (W + gap); bg = (245, 245, 245)
    img = [[bg] * tw for _ in range(H)]
    for n, (k, i) in enumerate(names):
        for y, row in enumerate(frames[k][i]):
            for x, c in enumerate(row):
                if c != '.':
                    h = PAL[c].lstrip('#'); img[y][n * (W + gap) + x] = tuple(int(h[a:a+2], 16) for a in (0, 2, 4))
    with open(sys.argv[1], 'wb') as f:
        f.write(b'P6 %d %d 255\n' % (tw, H))
        for row in img:
            for p in row: f.write(bytes(p))
print('ok', {k: len(v) for k, v in frames.items()})
