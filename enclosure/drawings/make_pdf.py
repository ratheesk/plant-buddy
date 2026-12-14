"""Compose the OpenSCAD 2D views into a 1:1 A4 PDF.
usage: python make_pdf.py <svg_dir> <out.pdf>
"""
import re, sys, math, os
from reportlab.pdfgen import canvas
from reportlab.lib.units import mm
from reportlab.lib.pagesizes import A4

SVG_DIR, OUT = sys.argv[1], sys.argv[2]
W, H = 210, 297  # mm

# values echoed from plant_buddy_base.scad (kept in sync by hand)
P = dict(D=130, height=51.1, floor_t=2, IH=38.1, top_t=3, rim_h=8, flat_x=-37.2,
         led=(-17.2, 0), wire=(-3.3, 37.3), pot_bot=70, pot_top=70.4)


def load(name):
    """Return list of polygons [(x, y), ...] in model mm (y up)."""
    txt = open(os.path.join(SVG_DIR, name + ".svg"), encoding="utf-8").read()
    polys = []
    for d in re.findall(r'd="([^"]*)"', txt):
        for sub in re.findall(r"M([^z]*)z", d, flags=re.S):
            nums = [float(n) for n in re.findall(r"-?\d+(?:\.\d+)?(?:e-?\d+)?", sub)]
            pts = [(nums[i], -nums[i + 1]) for i in range(0, len(nums) - 1, 2)]
            if len(pts) >= 2:
                polys.append(pts)
    return polys


def bounds(polys):
    xs = [p[0] for poly in polys for p in poly]
    ys = [p[1] for poly in polys for p in poly]
    return min(xs), min(ys), max(xs), max(ys)


class Page:
    def __init__(self, c, title, subtitle):
        self.c = c
        c.setFont("Helvetica-Bold", 13)
        c.drawString(12 * mm, (H - 14) * mm, "Plant Buddy enclosure  -  " + title)
        c.setFont("Helvetica", 8.5)
        c.drawString(12 * mm, (H - 19.5) * mm, subtitle)
        self.check_bar()

    def check_bar(self):
        c = self.c
        x0, y0 = 12, 12
        c.setLineWidth(0.4)
        c.setStrokeColorRGB(0, 0, 0)
        c.line(x0 * mm, y0 * mm, (x0 + 100) * mm, y0 * mm)
        for i in range(0, 101, 10):
            t = 2.5 if i % 50 == 0 else 1.3
            c.line((x0 + i) * mm, y0 * mm, (x0 + i) * mm, (y0 + t) * mm)
        c.setFont("Helvetica", 6.5)
        c.drawString(x0 * mm, (y0 - 3.5) * mm,
                     "SCALE CHECK: this bar must measure exactly 100 mm. Print at 100% / 'Actual size' (NOT 'Fit to page').")
        c.rect((x0 + 110) * mm, y0 * mm, 20 * mm, 20 * mm)
        c.drawString((x0 + 110) * mm, (y0 - 3.5) * mm, "20 x 20 mm")
        c.drawRightString((W - 12) * mm, (y0 - 3.5) * mm, "Scale 1:1, A4, units mm")

    def at(self, ox, oy):
        self.ox, self.oy = ox, oy  # page mm position of model (0, 0)

    def P(self, x, y):
        return (self.ox + x) * mm, (self.oy + y) * mm

    def polys(self, polys, fill=None, stroke=(0, 0, 0), lw=0.3, dash=None):
        c = self.c
        p = c.beginPath()
        for poly in polys:
            p.moveTo(*self.P(*poly[0]))
            for pt in poly[1:]:
                p.lineTo(*self.P(*pt))
            p.close()
        c.setLineWidth(lw)
        c.setDash(*(dash or ([], 0)))
        if stroke:
            c.setStrokeColorRGB(*stroke)
        if fill:
            c.setFillColorRGB(*fill)
        c.drawPath(p, stroke=1 if stroke else 0, fill=1 if fill else 0, fillMode=0)  # even-odd
        c.setDash([], 0)

    def text(self, x, y, s, size=7, align="l", color=(0, 0, 0)):
        c = self.c
        c.setFillColorRGB(*color)
        c.setFont("Helvetica", size)
        fx, fy = self.P(x, y)
        {"l": c.drawString, "c": c.drawCentredString, "r": c.drawRightString}[align](fx, fy, s)

    def label(self, x, y, tx, ty, s, size=6.5):
        """leader line from model point (x, y) to text at (tx, ty)."""
        c = self.c
        c.setStrokeColorRGB(0.1, 0.3, 0.7)
        c.setLineWidth(0.25)
        c.line(*self.P(x, y), *self.P(tx, ty))
        c.circle(*self.P(x, y), 0.5 * mm, stroke=1, fill=0)
        self.text(tx + (0.8 if tx >= x else -0.8), ty - 0.8, s, size, "l" if tx >= x else "r", (0.1, 0.3, 0.7))

    def dim_h(self, x1, x2, y, s=None, off=0):
        c = self.c
        c.setStrokeColorRGB(0.7, 0.1, 0.1)
        c.setLineWidth(0.25)
        c.line(*self.P(x1, y), *self.P(x2, y))
        for x in (x1, x2):
            c.line(*self.P(x, y - 1.5), *self.P(x, y + 1.5))
        self.text((x1 + x2) / 2, y + 1.0, s or f"{abs(x2 - x1):.1f}", 7, "c", (0.7, 0.1, 0.1))

    def dim_v(self, x, y1, y2, s=None):
        c = self.c
        c.setStrokeColorRGB(0.7, 0.1, 0.1)
        c.setLineWidth(0.25)
        c.line(*self.P(x, y1), *self.P(x, y2))
        for y in (y1, y2):
            c.line(*self.P(x - 1.5, y), *self.P(x + 1.5, y))
        c.saveState()
        fx, fy = self.P(x - 1.0, (y1 + y2) / 2)
        c.translate(fx, fy)
        c.rotate(90)
        c.setFillColorRGB(0.7, 0.1, 0.1)
        c.setFont("Helvetica", 7)
        c.drawCentredString(0, 0, s or f"{abs(y2 - y1):.1f}")
        c.restoreState()


GREY, LIGHT, CUT, GHOST = (0.85, 0.85, 0.85), (0.94, 0.94, 0.94), (0.55, 0.55, 0.6), (0.2, 0.6, 0.2)

c = canvas.Canvas(OUT, pagesize=A4)
c.setTitle("Plant Buddy enclosure - 1:1 drawings")

# ---------------- page 1: top view + front view ----------------
pg = Page(c, "TOP VIEW and FRONT VIEW", "Top: looking down on the assembled base. Front: looking at the flat side (switch + charge port).")
sil, rim = load("top_sil"), load("top_rim")
x0, y0, x1, y1 = bounds(sil)
pg.at(W / 2 - (x0 + x1) / 2, 192)
pg.polys(sil, fill=LIGHT)
pg.polys(rim, fill=GREY)
circ = lambda cx, cy, r: [[(cx + r*math.cos(a*math.pi/32), cy + r*math.sin(a*math.pi/32)) for a in range(64)]]
pg.polys(circ(*P["led"], 4), fill=(1, 1, 1))
pg.polys(circ(*P["led"], 8), fill=None, stroke=(0.4, 0.4, 0.4), lw=0.2, dash=([1, 0.8], 0))
pg.dim_h(x0, x1, y1 + 6)
pg.dim_v(x1 + 6, y0, y1)
pg.label(*P["led"], -10, -48, "LED window: dia 8 (flares to 16 below)")
pg.label(*P["wire"], 20, 75, "touch wire hole dia 3.5")
pg.label(0, -P["pot_top"] / 2, 25, -72, f"vase pocket dia {P['pot_top']} top / {P['pot_bot']} bottom, 8 deep")
pg.label(x0, 0, x0 - 4, 30, "flat side", 6.5)
pg.text(x1 - 30, y0 + 2, "")

fs, fc, fg = load("front_sil"), load("front_cut"), load("front_ghost")
x0, y0, x1, y1 = bounds(fs)
pg.at(W / 2 - (x0 + x1) / 2, 48)
pg.polys(fs, fill=LIGHT)
pg.polys(fc, fill=GREY)
pg.polys(fg, fill=None, stroke=GHOST, lw=0.25, dash=([1.2, 0.8], 0))
pg.dim_h(x0, x1, y1 + 5)
pg.dim_v(x1 + 5, y0, y1)
pg.dim_v(x0 - 5, y0, P["IH"], f"base {P['IH'] + P['floor_t']:.1f}")
pg.label(-3.5, 10.1, 20, 30, "POWER: switch lever slot 5.6 x 2.6 (lever sticks out 2 mm)")
pg.label(-39.5, 5.2, -45, 30, "CHARGE: USB-C opening")
pg.text(x0, y0 - 5, "Middle (darker): the flat wall. Light strips each side: the round part of the base behind it.", 6)

c.showPage()

# ---------------- page 2: side view + section ----------------
pg = Page(c, "SIDE VIEW and CENTRE SECTION", "Seen from the front (ESP32 USB side). Upper: outside. Lower: cut through the middle (y = 0), parts shown green.")
ss, sc, sg = load("side_sil"), load("side_cut"), load("side_ghost")
x0, y0, x1, y1 = bounds(ss)
pg.at(W / 2 - (x0 + x1) / 2, 200)
pg.polys(ss, fill=LIGHT)
pg.dim_h(x0, x1, y1 + 6)
pg.dim_v(x1 + 6, y0, y1)
pg.text(x0 + 2, y1 + 12, "flat side (switch) on the left", 7)

pg.at(W / 2 - (x0 + x1) / 2, 85)
pg.polys(ss, fill=None, stroke=(0.7, 0.7, 0.7), lw=0.2)
pg.polys(sc, fill=GREY)
pg.polys(sg, fill=None, stroke=GHOST, lw=0.3)
pg.dim_v(x1 + 6, 0, P["IH"], f"inside {P['IH']}")
pg.dim_v(x1 + 14, P["IH"], P["IH"] + P["top_t"] + P["rim_h"], "top 11")
pg.label(P["led"][0], P["IH"] - 1.5, P["led"][0] - 10, P["IH"] + 22, "LED tip 1.5 below window")
pg.label(P["led"][0] + 10, 6.6 - 1.6, P["led"][0] + 25, -12, "perfboard on 5 mm standoffs")
pg.label(37.5, 20, 52, 28, "pillar")
c.showPage()

# ---------------- page 3: floor layout ----------------
pg = Page(c, "BASE FLOOR LAYOUT", "Cut 3 mm above the floor. Lay your perfboard, battery holder and charging module on the dashed outlines to test the fit.")
fl, fg = load("floor_cut"), load("floor_ghost")
x0, y0, x1, y1 = bounds(fl)
pg.at(W / 2 - (x0 + x1) / 2, 160)
pg.polys(fl, fill=GREY)
pg.polys(fg, fill=None, stroke=GHOST, lw=0.3, dash=([1.5, 1], 0))
pg.dim_h(x0, x1, y1 + 6)
pg.dim_v(x1 + 6, y0, y1)
pg.label(-17.2, -15, -10, -80, "perfboard 40 x 60 (on 4 standoffs)")
pg.label(20, -20, 70, -75, "18650 holder")
pg.label(-25, 40, -50, 75, "TP4056 28 x 21")
pg.label(-37.2, 3.5, -55, 10, "switch slot")
pg.label(-17.7, -38, -40, -70, "keep clear: ESP32 USB cable")
c.showPage()

# ---------------- page 4: top seen from below ----------------
pg = Page(c, "TOP PART SEEN FROM BELOW", "Mirror image (as you see it when you turn the top over). Dashed = hidden lock cavities above the slots.")
us, uc, ua = load("under_sil"), load("under_cut"), load("under_cav")
x0, y0, x1, y1 = bounds(us)
pg.at(W / 2 - (x0 + x1) / 2, 160)
pg.polys(us, fill=LIGHT)
pg.polys(uc, fill=GREY)
pg.polys(ua, fill=None, stroke=(0.2, 0.2, 0.2), lw=0.25, dash=([1, 0.8], 0))
pg.dim_h(x0, x1, y1 + 6)
pg.dim_v(x1 + 6, y0, y1)
pg.label(-50, 30, -60, 75, "lock slot: head drops in the round end, twist to lock")
pg.label(-P["led"][0], 0, 10, -70, "LED window (flared underside)")
c.showPage()
c.save()
print("wrote", OUT)
