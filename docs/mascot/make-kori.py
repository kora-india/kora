"""Generates the Kori mascot SVGs (Kora School Software).

Usage, from the repo root:
    python3 docs/mascot/make-kori.py apps/admin-web/public/mascot
    python3 docs/mascot/make-kori.py apps/teacher-pwa/public/mascot

Writes kori-<pose>.svg files into the given folder, overwriting existing ones.
Colours: INK/VIOLET/LAV match the apps' brand-950/600/200; SAF is Kori's saffron.
Poses live in the `poses` dict near the bottom; body() draws the plane, eyes()/mouth() the face.
"""
import sys, os
OUT = sys.argv[1]
INK = "#2E1065"; VIOLET = "#7C3AED"; LAV = "#DDD6FE"; LAV2 = "#EDE9FE"; SAF = "#F59E0B"; SAF2 = "#FCD34D"; TEAL = "#14B8A6"
SW = 4.5
def stroke(w=SW, c=INK): return f'stroke="{c}" stroke-width="{w}" stroke-linejoin="round" stroke-linecap="round"'

E1, E2 = (-9, -15), (14, -11)

def eyes(kind):
    s = ""
    for (x, y) in (E1, E2):
        if kind == "open":
            s += f'<ellipse cx="{x}" cy="{y}" rx="5.6" ry="7" fill="{INK}"/><circle cx="{x+1.4}" cy="{y-2}" r="2.1" fill="#fff"/>'
        elif kind == "up":
            s += f'<ellipse cx="{x}" cy="{y}" rx="5.6" ry="7" fill="{INK}"/><circle cx="{x+0.8}" cy="{y-3}" r="2.3" fill="#fff"/>'
        elif kind == "happy":
            s += f'<path d="M{x-6} {y+2} Q{x} {y-7} {x+6} {y+2}" fill="none" {stroke(3.4)}/>'
        elif kind == "closed":
            s += f'<path d="M{x-6} {y-1} Q{x} {y+5} {x+6} {y-1}" fill="none" {stroke(3.2)}/>'
        elif kind == "worried":
            s += f'<ellipse cx="{x}" cy="{y+1}" rx="5" ry="6" fill="{INK}"/><circle cx="{x+1.2}" cy="{y-1}" r="1.8" fill="#fff"/>'
    if kind == "worried":
        s += f'<path d="M{E1[0]-6} {E1[1]-9} L{E1[0]+4} {E1[1]-11}" {stroke(2.6)}/><path d="M{E2[0]-4} {E2[1]-12} L{E2[0]+6} {E2[1]-9}" {stroke(2.6)}/>'
    return s

def mouth(kind):
    if kind == "smile": return f'<path d="M-3 0 Q3 6 9 1" fill="none" {stroke(3)}/>'
    if kind == "open": return f'<path d="M-5 -1 Q2 11 11 0 Z" fill="{INK}" {stroke(2)}/><path d="M-0.5 4 Q3 7 7 4" fill="{SAF}"/>'
    if kind == "o": return f'<ellipse cx="2.5" cy="2" rx="3" ry="3.6" fill="{INK}"/>'
    if kind == "wavy": return f'<path d="M-5 2 q2.5 -3 5 0 t5 0 t5 0" fill="none" {stroke(2.6)}/>'
    if kind == "flat": return f'<path d="M-2 1.5 Q3 3.5 8 1.5" fill="none" {stroke(2.8)}/>'
    if kind == "sleep": return f'<ellipse cx="2.5" cy="2.5" rx="2.2" ry="1.8" fill="{INK}"/>'
    return ""

def cheeks():
    return f'<ellipse cx="-21" cy="-1" rx="5" ry="3" fill="{SAF}" opacity=".75"/><ellipse cx="26" cy="1" rx="4.2" ry="2.6" fill="{SAF}" opacity=".75"/>'

def body(e="open", m="smile", ck=True):
    N, A, C, B, K = (66, -4), (-76, -66), (-30, 18), (-60, 50), (-2, 42)
    p = lambda *pts: " ".join(f"{x},{y}" for x, y in pts)
    s  = f'<polygon points="{p(C, K, N)}" fill="{VIOLET}" {stroke()}/>'
    s += f'<polygon points="{p(N, C, B)}" fill="{LAV}" {stroke()}/>'
    s += f'<polygon points="{p(N, A, C)}" fill="#fff" {stroke()}/>'
    # faint notebook ruling on the top wing
    s += f'<path d="M-60 -46 L-34 -34 M-58 -32 L-38 -23" stroke="{LAV}" stroke-width="2" stroke-linecap="round"/>'
    s += eyes(e) + mouth(m) + (cheeks() if ck else "")
    return s

def crumpled():
    pts = [(-44,-30),(-20,-50),(8,-44),(30,-52),(48,-26),(44,0),(52,22),(26,44),(0,38),(-26,48),(-50,24),(-42,2)]
    s  = f'<polygon points="{" ".join(f"{x},{y}" for x,y in pts)}" fill="#fff" {stroke()}/>'
    s += f'<path d="M-20 -50 L-10 -30 L8 -44 M30 -52 L22 -30 L48 -26 M-50 24 L-30 22 L-26 48 M26 44 L22 26 L52 22 M-42 2 L-30 -8" fill="none" stroke="{LAV}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>'
    s += f'<polygon points="30,-52 44,-64 48,-26" fill="{VIOLET}" {stroke(3.6)}/>'
    # face, centred
    s += '<g transform="translate(-8,10)">' + eyes("worried") + mouth("wavy") + cheeks() + '</g>'
    return s

def svg(inner, w=240, h=200, title="Kori"):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img" aria-label="{title}"><title>{title}</title>{inner}</svg>'

def trail(d, dash=True, c=SAF, w=4):
    da = ' stroke-dasharray="2 11"' if dash else ""
    return f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{w}" stroke-linecap="round"{da}/>'

def sparkle(x, y, r=7, c=SAF):
    return f'<path d="M{x} {y-r} Q{x} {y} {x+r} {y} Q{x} {y} {x} {y+r} Q{x} {y} {x-r} {y} Q{x} {y} {x} {y-r} Z" fill="{c}"/>'

poses = {}
poses["hello"] = svg(trail("M20 150 C60 160 70 110 52 104") + f'<g transform="translate(134 104) rotate(-8)">{body("open","open")}</g>' + sparkle(214, 58, 8) + sparkle(200, 40, 4.5, VIOLET), title="Kori says hello")
poses["sending"] = svg(trail("M14 170 C50 168 58 136 60 122") + f'<path d="M24 92 H54 M14 110 H46 M30 128 H56" {stroke(4, LAV)}/>' + f'<g transform="translate(140 98) rotate(-14)">{body("open","smile")}</g>' , title="Kori sending a message")
poses["thinking"] = svg(f'<g transform="translate(124 116) rotate(-4)">{body("up","o")}</g>' + f'<circle cx="168" cy="44" r="5" fill="{LAV}"/><circle cx="186" cy="34" r="6.5" fill="{VIOLET}" opacity=".55"/><circle cx="206" cy="26" r="8" fill="{VIOLET}"/>', title="Kori thinking")
conf = "".join(f'<rect x="{x}" y="{y}" width="9" height="5" rx="1.5" fill="{c}" transform="rotate({r} {x} {y})"/>' for x,y,c,r in [(30,40,SAF,20),(70,22,VIOLET,-30),(176,24,TEAL,40),(210,62,SAF,-15),(196,150,VIOLET,30),(40,150,TEAL,-40),(118,18,SAF2,10)])
poses["celebrate"] = svg(conf + trail("M18 186 C50 186 70 160 74 140") + f'<g transform="translate(138 108) rotate(-20)">{body("happy","open")}</g>', title="Kori celebrating")
poses["oops"] = svg(f'<g transform="translate(120 104)">{crumpled()}</g>' + f'<path d="M66 172 H174" {stroke(3, LAV)}/>', title="Kori crumpled after an error")
poses["sleeping"] = svg(f'<path d="M28 166 H212" {stroke(3.5, LAV)}/>' + f'<g transform="translate(124 130) rotate(6)">{body("closed","sleep", ck=True)}</g>' + f'<text x="178" y="62" font-family="Inter, Helvetica, Arial, sans-serif" font-weight="800" font-size="22" fill="{VIOLET}">z</text><text x="196" y="40" font-family="Inter, Helvetica, Arial, sans-serif" font-weight="800" font-size="15" fill="{VIOLET}" opacity=".6">z</text>', title="Kori sleeping")
cloud = f'<g transform="translate(58 34)"><path d="M10 30 H48 A12 12 0 0 0 46 6 A16 16 0 0 0 16 10 A11 11 0 0 0 10 30 Z" fill="#fff" {stroke(3.4, VIOLET)}/><path d="M6 2 L52 38" {stroke(3.4, VIOLET)}/></g>'
poses["offline"] = svg(f'<path d="M28 172 H212" {stroke(3.5, LAV)}/><path d="M60 172 v-6 M100 172 v-6 M140 172 v-6 M180 172 v-6" {stroke(3, LAV)}/>' + f'<g transform="translate(130 134) rotate(4)">{body("open","flat")}</g>' + cloud, title="Kori waiting offline")
diya = f'<g transform="translate(184 148)"><path d="M-26 0 Q0 26 26 0 Z" fill="{SAF}" {stroke(3.6)}/><path d="M-30 0 H30" {stroke(3.6)}/><path d="M0 -4 C-8 -14 -2 -24 0 -32 C2 -24 8 -14 0 -4 Z" fill="{SAF2}" {stroke(2.6, SAF)}/></g>'
poses["festive"] = svg(diya + sparkle(36, 40, 7) + sparkle(214, 40, 5, VIOLET) + sparkle(60, 170, 5, SAF2) + f'<g transform="translate(116 96) rotate(-6)">{body("happy","smile")}</g>', title="Kori celebrating a festival")
# avatar / app-icon: Kori in a violet disc
poses["avatar"] = svg(f'<circle cx="80" cy="80" r="78" fill="{VIOLET}"/><g transform="translate(90 88) scale(.66) rotate(-8)">{body("open","smile")}</g>', 160, 160, title="Kori avatar")
# hero: large hello
poses["hero"] = svg(trail("M10 190 C80 200 96 132 70 120", w=5) + f'<g transform="translate(176 122) scale(1.45) rotate(-8)">{body("open","open")}</g>' + sparkle(300, 54, 11) + sparkle(280, 26, 6, VIOLET) + sparkle(40, 70, 6, SAF2), 340, 230, title="Kori, the Kora mascot")
for k, v in poses.items():
    open(os.path.join(OUT, f"kori-{k}.svg"), "w").write(v)
print(len(poses), "svgs")
