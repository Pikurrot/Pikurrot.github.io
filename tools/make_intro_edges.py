#!/usr/bin/env python3
"""Generate intro-edges.js (pen strokes for the intro animation) from an edge-strength map of the portrait
(white lines on black, same framing/aspect as assets/profile.jpg, background already removed).
Needs ImageMagick (`magick`).
Usage: python3 tools/make_intro_edges.py path/to/edge_map.png [threshold%=18]"""
import subprocess, math, sys, os
src = sys.argv[1]; thr = sys.argv[2] if len(sys.argv) > 2 else '18'
W = 900
sw, sh = map(int, subprocess.run(['magick', 'identify', '-format', '%w %h', src+'[0]'], capture_output=True, check=True).stdout.split())
H = round(W*sh/sw)
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
raw = subprocess.run(['magick', src, '-colorspace', 'Gray', '-resize', f'{W}x{H}!', '-threshold', thr + '%',
                      '-morphology', 'Thinning:-1', 'Skeleton', '-depth', '8', 'pgm:-'],
                     capture_output=True, check=True).stdout
parts = raw.split(b'\n', 3); w, h = map(int, parts[1].split()); data = parts[3]
on = {(x, y) for y in range(h) for x in range(w) if data[y*w+x] > 127}

N8 = [(1,0),(-1,0),(0,1),(0,-1),(1,1),(1,-1),(-1,1),(-1,-1)]
def nb(p): return [(p[0]+dx, p[1]+dy) for dx, dy in N8 if (p[0]+dx, p[1]+dy) in on]
seen = set()
def extend(cur):
    out = []
    while True:
        cand = [q for q in nb(cur) if q not in seen]
        if not cand: return out
        cand.sort(key=lambda q: abs(q[0]-cur[0]) + abs(q[1]-cur[1]))
        cur = cand[0]; seen.add(cur); out.append(cur)
chains = []
for p in sorted(on, key=lambda p: (len(nb(p)) != 1, p[1], p[0])):
    if p in seen: continue
    seen.add(p)
    fwd = extend(p); back = extend(p)
    chain = back[::-1] + [p] + fwd
    jacket = sum(q[1] for q in chain) / len(chain) > 0.7*H   # textured jacket: keep only long, clean lines
    if len(chain) >= (40 if jacket else 12): chains.append(chain)

def rdp(pts, eps):
    if len(pts) < 3: return pts
    (x1, y1), (x2, y2) = pts[0], pts[-1]
    dx, dy = x2-x1, y2-y1; L = math.hypot(dx, dy) or 1e-9
    md, mi = 0, 0
    for i in range(1, len(pts)-1):
        d = abs(dy*pts[i][0]-dx*pts[i][1]+x2*y1-y2*x1)/L
        if d > md: md, mi = d, i
    if md > eps: return rdp(pts[:mi+1], eps)[:-1] + rdp(pts[mi:], eps)
    return [pts[0], pts[-1]]
chains = [rdp(c, 0.8) for c in chains]

# pen order: start at the top of the head, always jump to the nearest stroke end
rem = sorted(chains, key=lambda c: min(p[1] for p in c))
cur = rem.pop(0); out = [cur]; pen = cur[-1]
while rem:
    best, bd, rev = None, 1e18, False
    for c in rem:
        for r, pt in ((False, c[0]), (True, c[-1])):
            d = (pt[0]-pen[0])**2 + (pt[1]-pen[1])**2
            if d < bd: best, bd, rev = c, d, r
    rem.remove(best)
    if rev: best = best[::-1]
    out.append(best); pen = best[-1]
strokes = ['M' + ' L'.join(f'{x} {y}' for x, y in c) for c in out]
js = 'window.INTRO_EDGES={w:%d,h:%d,strokes:[%s]};\n' % (w, h, ','.join('"%s"' % s for s in strokes))
open(os.path.join(root, 'intro-edges.js'), 'w').write(js)
print(len(strokes), 'strokes', len(js)//1024, 'KB')
