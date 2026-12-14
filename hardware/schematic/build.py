"""Build the Plant Buddy circuit document (HTML + PDF).

    py hardware/schematic/build.py

Writes hardware/schematic/plant-buddy-circuit.html, then prints it to
hardware/schematic/Plant-Buddy-Circuit.pdf with headless Chrome/Edge.
The schematic is hand-placed inline SVG, so every coordinate lives here.
"""
import os
import shutil
import subprocess
import sys
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = HERE
HTML = os.path.join(OUT, "plant-buddy-circuit.html")
PDF = os.path.join(OUT, "Plant-Buddy-Circuit.pdf")

CHROME_CANDIDATES = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    "google-chrome", "chromium", "chromium-browser",
]

# ---------- colours ----------
BAT = "#d62828"    # battery + after switch
GND = "#222222"
V33 = "#f08c00"    # 3.3 V rail
SIG = "#1c6dd0"    # touch signal
SNS = "#8e44ad"    # battery sense
LR, LG, LB = "#e03131", "#2f9e44", "#1971c2"
INK = "#1f2937"
MUTED = "#9ca3af"


# ---------- SVG helpers ----------
def line(pts, color, w=2.4):
    d = "M" + " L".join(f"{x} {y}" for x, y in pts)
    return f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{w}" stroke-linejoin="round" stroke-linecap="round"/>'


def hline_hop(x1, x2, y, hops, color, w=2.4):
    """Horizontal wire left->right that hops over vertical wires at x in hops."""
    d = f"M{x1} {y}"
    for c in sorted(hops):
        d += f" H{c - 7} A7 7 0 0 1 {c + 7} {y}"
    d += f" H{x2}"
    return f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{w}" stroke-linecap="round"/>'


def dot(x, y, color):
    return f'<circle cx="{x}" cy="{y}" r="4.2" fill="{color}"/>'


def text(x, y, s, size=12, anchor="start", color=INK, weight=400, italic=False):
    st = ' font-style="italic"' if italic else ""
    return (f'<text x="{x}" y="{y}" font-size="{size}" text-anchor="{anchor}" '
            f'fill="{color}" font-weight="{weight}"{st}>{s}</text>')


def gnd(x, y):
    return (line([(x, y), (x, y + 12)], GND)
            + line([(x - 11, y + 12), (x + 11, y + 12)], GND)
            + line([(x - 7, y + 17), (x + 7, y + 17)], GND)
            + line([(x - 3, y + 22), (x + 3, y + 22)], GND))


def res_h(cx, y, label, color):
    return (f'<rect x="{cx - 24}" y="{y - 7}" width="48" height="14" rx="2" fill="#fff" '
            f'stroke="{color}" stroke-width="2.2"/>' + text(cx, y - 12, label, 12, "middle", weight=600))


def res_v(x, cy, label, color):
    return (f'<rect x="{x - 7}" y="{cy - 20}" width="14" height="40" rx="2" fill="#fff" '
            f'stroke="{color}" stroke-width="2.2"/>' + text(x + 13, cy + 4, label, 12, weight=600))


def pin(x, y, side):
    """Small square pin marker on a block edge."""
    return f'<rect x="{x - 3.5}" y="{y - 3.5}" width="7" height="7" fill="#fff" stroke="{INK}" stroke-width="1.6"/>'


def block(x, y, w, h, fill="#f8fafc"):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="{fill}" stroke="{INK}" stroke-width="2"/>'


def diode_v(x, y_a, color):
    """LED pointing down: anode at y_a, cathode leaves at y_a+34."""
    t1, t2 = y_a + 8, y_a + 30
    s = line([(x, y_a), (x, t1)], color)
    s += f'<path d="M{x - 10} {t1} L{x + 10} {t1} L{x} {t2} Z" fill="{color}" stroke="{color}" stroke-width="1.5"/>'
    s += line([(x - 10, t2), (x + 10, t2)], color, 2.6)
    # light arrows
    for dy in (0, 9):
        ax, ay = x + 13, t1 + 4 + dy
        s += line([(ax, ay), (ax + 9, ay - 7)], color, 1.4)
        s += f'<path d="M{ax + 9} {ay - 7} l-4.5 0.8 l2.2 2.6 Z" fill="{color}"/>'
    return s


# ---------- schematic ----------
def schematic():
    s = []
    X = 560  # BAT+ vertical bus

    # --- Battery holder ---
    s.append(block(40, 390, 140, 150, "#fff7ed"))
    s.append(text(110, 412, "18650 holder", 13, "middle", weight=700))
    s.append(text(110, 428, "3.7 V · 2300 mAh", 11, "middle", MUTED))
    # cell symbol
    for i, (yy, long_) in enumerate([(455, True), (467, False), (479, True), (491, False)]):
        half = 26 if long_ else 14
        s.append(line([(110 - half, yy), (110 + half, yy)], INK, 3 if long_ else 4))
    s.append(line([(110, 440), (110, 455)], INK, 2))
    s.append(line([(110, 491), (110, 515)], INK, 2))
    s.append(text(150, 452, "+", 16, "middle", BAT, 700))
    s.append(text(150, 503, "−", 18, "middle", GND, 700))
    s.append(line([(110, 440), (180, 440), (180, 420)], BAT) if False else "")
    s.append(pin(180, 420, "r") + pin(180, 510, "r"))
    s.append(text(172, 424, "+", 11, "end", BAT, 700))
    s.append(text(172, 514, "−", 11, "end", GND, 700))

    # --- TP4056 ---
    s.append(block(260, 390, 180, 150, "#eef6ff"))
    s.append(text(350, 444, "TP4056", 15, "middle", weight=800))
    s.append(text(350, 461, "Type-C · with protection", 11, "middle", MUTED))
    s.append(text(350, 476, "(DW01A) · 1 A charge", 11, "middle", MUTED))
    for (px, py, lab, anchor, col) in [(260, 420, "B+", "start", BAT), (260, 510, "B−", "start", GND),
                                        (440, 420, "OUT+", "end", BAT), (440, 510, "OUT−", "end", GND)]:
        s.append(pin(px, py, ""))
        s.append(text(px + (9 if anchor == "start" else -9), py + 4, lab, 11, anchor, col, 700))
    # USB-C port
    s.append(f'<rect x="328" y="536" width="44" height="12" rx="6" fill="#cbd5e1" stroke="{INK}" stroke-width="1.6"/>')
    s.append(line([(350, 578), (350, 552)], INK, 1.6))
    s.append(f'<path d="M350 550 l-5 9 h10 Z" fill="{INK}"/>')
    s.append(text(350, 593, "USB-C 5 V in — charging only", 11, "middle", INK, 600))

    # battery -> TP4056
    s.append(line([(180, 420), (260, 420)], BAT))
    s.append(line([(180, 510), (260, 510)], GND))
    s.append(text(220, 413, "red", 10, "middle", BAT, italic=True))
    s.append(text(220, 503, "black", 10, "middle", GND, italic=True))

    # OUT- -> ground
    s.append(line([(440, 510), (480, 510)], GND))
    s.append(gnd(480, 510))

    # --- Slide switch ---
    s.append(line([(440, 420), (468, 420)], BAT))
    s.append(f'<circle cx="472" cy="420" r="4" fill="#fff" stroke="{INK}" stroke-width="2"/>')
    s.append(f'<circle cx="512" cy="420" r="4" fill="#fff" stroke="{INK}" stroke-width="2"/>')
    s.append(line([(475, 418), (509, 402)], INK, 2.4))
    s.append(text(492, 393, "power switch", 11, "middle", INK, 600))
    s.append(line([(516, 420), (X, 420)], BAT))

    # --- BAT+ bus ---
    s.append(line([(X, 420), (X, 60), (1030, 60), (1030, 110)], BAT))
    s.append(dot(X, 420, BAT))
    s.append(text(700, 52, "BAT+  (3.0 – 4.2 V, after switch)", 12, "middle", BAT, 700))

    # --- Battery divider ---
    s.append(line([(X, 420), (X, 432)], BAT))
    s.append(res_v(X, 452, "100 kΩ", SNS))
    s.append(line([(X, 472), (X, 498)], SNS))
    s.append(dot(X, 485, SNS))
    s.append(res_v(X, 518, "100 kΩ", SNS))
    s.append(line([(X, 538), (X, 552)], GND))
    s.append(gnd(X, 552))

    # --- ESP32-C3 ---
    ex, ey, ew, eh = 620, 130, 220, 385
    s.append(block(ex, ey, ew, eh, "#f1f5f9"))
    s.append(text(ex + ew / 2, ey + 22, "ESP32-C3 SuperMini", 14, "middle", weight=800))
    s.append(f'<rect x="{ex + 75}" y="{ey + 150}" width="70" height="70" rx="4" fill="#334155"/>')
    s.append(text(ex + ew / 2, ey + 190, "C3", 16, "middle", "#fff", 700))
    s.append(f'<rect x="{ex + 88}" y="{ey + eh - 8}" width="44" height="12" rx="6" fill="#cbd5e1" stroke="{INK}" stroke-width="1.6"/>')
    s.append(text(ex + ew / 2, ey + eh - 16, "USB-C: programming", 10, "middle", MUTED))
    left = [("5V", BAT, True), ("GND", GND, True), ("3V3", V33, True), ("GPIO4", None, False),
            ("GPIO3", SIG, True), ("GPIO2", None, False), ("GPIO1", None, False), ("GPIO0", SNS, True)]
    right = [("GPIO5", LR, True), ("GPIO6", LG, True), ("GPIO7", LB, True), ("GPIO8", None, False),
             ("GPIO9", None, False), ("GPIO10", None, False), ("GPIO20", None, False), ("GPIO21", None, False)]
    for i, (lab, col, used) in enumerate(left):
        y = 170 + 45 * i
        s.append(pin(ex, y, "l"))
        s.append(text(ex + 10, y + 4, lab, 12, "start", col if used else MUTED, 700 if used else 400))
    for i, (lab, col, used) in enumerate(right):
        y = 170 + 45 * i
        s.append(pin(ex + ew, y, "r"))
        s.append(text(ex + ew - 10, y + 4, lab, 12, "end", col if used else MUTED, 700 if used else 400))

    # 5V tap
    s.append(line([(X, 170), (ex, 170)], BAT))
    s.append(dot(X, 170, BAT))
    # ESP GND
    s.append(line([(ex, 215), (600, 215)], GND))
    s.append(gnd(600, 215))
    # divider -> GPIO0
    s.append(line([(X, 485), (ex, 485)], SNS))

    # --- TTP223 ---
    tx, ty, tw, th = 300, 225, 160, 140
    s.append(block(tx, ty, tw, th, "#fef2f2"))
    s.append(text(tx + tw / 2, ty + 24, "TTP223", 15, "middle", weight=800))
    s.append(text(tx + tw / 2, ty + 40, "touch module", 11, "middle", MUTED))
    s.append(text(tx + tw / 2, ty + 56, "jumpers A/B open", 10, "middle", MUTED))
    s.append(f'<circle cx="{tx + tw / 2}" cy="{ty + 92}" r="15" fill="none" stroke="#e5a0a0" stroke-width="2" stroke-dasharray="3 3"/>')
    for (py, lab, col) in [(260, "VCC", V33), (350, "I/O", SIG)]:
        s.append(pin(tx + tw, py, "r"))
        s.append(text(tx + tw - 9, py + 4, lab, 11, "end", col, 700))
    for (py, lab, col) in [(280, "PAD", INK), (330, "GND", GND)]:
        s.append(pin(tx, py, "l"))
        s.append(text(tx + 9, py + 4, lab, 11, "start", col, 700))
    s.append(hline_hop(tx + tw, ex, 260, [X], V33))
    s.append(hline_hop(tx + tw, ex, 350, [X], SIG))
    s.append(line([(tx, 330), (280, 330)], GND))
    s.append(gnd(280, 330))

    # --- Plant electrode ---
    s.append(line([(tx, 280), (152, 280)], "#b45309", 2.4))
    # pot
    s.append('<path d="M102 300 L178 300 L170 345 L110 345 Z" fill="#c2703d" stroke="#7c3f1d" stroke-width="2"/>')
    s.append('<rect x="98" y="294" width="84" height="10" rx="3" fill="#a85a2c" stroke="#7c3f1d" stroke-width="2"/>')
    # stem + leaves
    s.append(line([(140, 294), (140, 205)], "#2f9e44", 3))
    for (cx, cy, rot) in [(122, 245, -35), (158, 228, 35), (124, 212, -30), (155, 262, 30)]:
        s.append(f'<ellipse cx="{cx}" cy="{cy}" rx="17" ry="8" transform="rotate({rot} {cx} {cy})" fill="#69db7c" stroke="#2f9e44" stroke-width="1.6"/>')
    # coil of copper wire on stem
    for yy in (272, 279, 286):
        s.append(f'<ellipse cx="140" cy="{yy}" rx="7" ry="2.6" fill="none" stroke="#b45309" stroke-width="2"/>')
    s.append(text(140, 364, "Plant electrode", 12, "middle", weight=700))
    s.append(text(140, 378, "copper wire on stem / in soil", 10, "middle", MUTED))
    s.append(text(225, 272, "copper wire", 10, "middle", "#b45309", italic=True))

    # --- RGB LED ---
    s.append(f'<rect x="965" y="96" width="135" height="58" rx="6" fill="none" stroke="{MUTED}" stroke-width="1.4" stroke-dasharray="5 4"/>')
    s.append(text(1022, 88, "RGB LED · common anode", 12, "end", INK, 700))
    s.append(line([(990, 110), (1070, 110)], BAT))
    s.append(dot(1030, 110, BAT))
    s.append(text(1104, 114, "anode", 10, "start", BAT, italic=True))
    s.append(text(1104, 126, "longest", 10, "start", BAT, italic=True))
    s.append(text(1104, 138, "leg", 10, "start", BAT, italic=True))
    for (x, y, col, rlabel, name) in [(990, 170, LR, "150 Ω", "R"), (1030, 215, LG, "68 Ω", "G"), (1070, 260, LB, "68 Ω", "B")]:
        s.append(diode_v(x, 110, col))
        s.append(line([(x, 140), (x, y), (ex + ew, y)], col))
        s.append(res_h(910, y, rlabel, col))
        s.append(text(x + 8, y - 6, name, 11, "start", col, 800))

    # --- Legend ---
    lx, ly = 880, 330
    s.append(text(lx, ly, "Wire colours", 12, "start", INK, 800))
    for i, (col, lab) in enumerate([(BAT, "Battery + (after switch)"), (GND, "Ground"), (V33, "3.3 V from ESP32"),
                                    (SIG, "Touch signal"), (SNS, "Battery sense"),
                                    (LR, "LED red"), (LG, "LED green"), (LB, "LED blue")]):
        yy = ly + 18 + i * 17
        s.append(line([(lx, yy - 4), (lx + 26, yy - 4)], col, 3))
        s.append(text(lx + 34, yy, lab, 11))

    # --- Title block ---
    s.append(f'<rect x="880" y="490" width="250" height="100" rx="6" fill="#fff" stroke="{INK}" stroke-width="1.6"/>')
    s.append(text(895, 516, "Plant Buddy", 18, "start", INK, 800))
    s.append(text(895, 536, "Touch-to-change-colour plant light", 11, "start", MUTED))
    s.append(line([(880, 548), (1130, 548)], INK, 1))
    s.append(text(895, 568, f"Circuit diagram · Rev A", 11, "start", INK, 600))
    s.append(text(895, 583, date.today().isoformat(), 11, "start", MUTED))

    return ('<svg viewBox="20 30 1150 575" xmlns="http://www.w3.org/2000/svg" '
            'font-family="Inter, Segoe UI, Arial, sans-serif">' + "".join(s) + "</svg>")


# ---------- page 2 data ----------
WIRING = [
    ("18650 holder red (+)", "TP4056 B+", "Check polarity with a multimeter first"),
    ("18650 holder black (−)", "TP4056 B−", ""),
    ("TP4056 OUT+", "Slide switch (one side)", ""),
    ("Slide switch (other side)", "BAT+ line", "Feeds ESP32 5V, LED anode, divider"),
    ("BAT+", "ESP32-C3 5V pin", "Onboard regulator makes 3.3 V"),
    ("TP4056 OUT−", "GND (common)", "All grounds join here"),
    ("ESP32-C3 GND", "GND", ""),
    ("ESP32-C3 3V3", "TTP223 VCC", "Never power the TTP223 from BAT+"),
    ("TTP223 GND", "GND", ""),
    ("TTP223 I/O", "ESP32-C3 GPIO3", "Touch input + wake from sleep"),
    ("TTP223 touch pad", "Copper wire → plant", "Solder to the pad on the back"),
    ("BAT+ → 100 kΩ → node → 100 kΩ → GND", "Node → GPIO0", "Battery voltage ÷ 2"),
    ("RGB LED anode (longest leg)", "BAT+", ""),
    ("RGB LED red leg", "150 Ω → GPIO5", ""),
    ("RGB LED green leg", "68 Ω → GPIO6", ""),
    ("RGB LED blue leg", "68 Ω → GPIO7", ""),
]

BOM = [
    ("ESP32-C3 SuperMini (MD0929)", "1", "Rs. 850", "✔ chosen"),
    ("TP4056 Type-C with protection (MD0744)", "1", "Rs. 120", "✔ chosen"),
    ("18650 3.7 V 2300 mAh button top (BA0250)", "1", "Rs. 300", "✔ chosen"),
    ("Battery holder case 1×18650 (BA0039)", "1", "Rs. 50", "✔ chosen"),
    ("TTP223 1-ch touch module (MD0679)", "1", "Rs. 60", "✔ chosen"),
    ("RGB LED 5 mm clear, common anode (LE0015)", "3", "Rs. 20 ea", "✔ chosen"),
    ("Resistor 150 Ω", "1", "", "to buy"),
    ("Resistor 68 Ω", "2", "", "to buy"),
    ("Resistor 100 kΩ", "2", "", "to buy"),
    ("Mini slide switch SS12D00", "1", "", "to buy"),
    ("Copper wire, perfboard, headers, hook-up wire", "—", "", "to buy"),
]

NOTES = [
    "<b>Switch OFF before plugging USB into the ESP32</b> (programming), or USB 5 V backfeeds the battery line.",
    "Charge through the <b>TP4056</b> USB-C port. Red = charging, blue/green = full (~2.5 h).",
    "The TTP223 calibrates at power-on: <b>don’t touch the plant while switching on.</b>",
    "Clear LED lens: lightly sand the dome, or cover it with hot glue or a frosted cap, so colours blend.",
    "Confirm the LED legs before soldering: anode to 3V3, touch each other leg to GND through 68 Ω.",
    "For long standby, desolder the always-on red power LEDs on the TTP223 and the SuperMini.",
    "Firmware stops at 3.3 V (3 red blinks). The TP4056 protection cuts off at ~2.5 V as a last resort.",
]


def table(head, rows, cls=""):
    h = "".join(f"<th>{c}</th>" for c in head)
    b = "".join("<tr>" + "".join(f"<td>{c}</td>" for c in r) + "</tr>" for r in rows)
    return f'<table class="{cls}"><thead><tr>{h}</tr></thead><tbody>{b}</tbody></table>'


CSS = """
@page { size: A4 landscape; margin: 0; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: Inter, 'Segoe UI', Arial, sans-serif; color: #1f2937; background: #e5e7eb; }
.page { width: 297mm; height: 210mm; padding: 10mm 12mm; background: #fff; margin: 0 auto;
        break-after: page; page-break-after: always; overflow: hidden; position: relative; }
h1 { font-size: 20pt; margin: 0 0 1mm; letter-spacing: -0.02em; }
h2 { font-size: 11.5pt; margin: 0 0 2mm; color: #2f9e44; text-transform: uppercase; letter-spacing: .06em; }
.sub { color: #6b7280; font-size: 10pt; margin: 0 0 3mm; }
svg { width: 100%; height: auto; display: block; }
.cols { display: grid; grid-template-columns: 1.15fr 1fr; gap: 8mm; }
table { width: 100%; border-collapse: collapse; font-size: 8.4pt; margin-bottom: 4mm; }
th { text-align: left; background: #f1f5f9; padding: 1.4mm 2mm; border-bottom: 1.5px solid #cbd5e1; }
td { padding: 1.1mm 2mm; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
td:last-child { color: #6b7280; }
ul { margin: 0; padding-left: 4.5mm; font-size: 8.6pt; line-height: 1.45; }
li { margin-bottom: 1mm; }
.foot { position: absolute; bottom: 6mm; left: 12mm; right: 12mm; font-size: 8pt; color: #9ca3af;
        display: flex; justify-content: space-between; }
pre { font-size: 7.6pt; line-height: 1.25; background: #f8fafc; border: 1px solid #e5e7eb;
      padding: 2.5mm 3mm; border-radius: 2mm; margin: 0 0 3mm; }
@media print { body { background: #fff; } .page { margin: 0; } }
"""

PINOUT = """\
            ┌──────────────────┐
 GPIO5  ●───┤  ▓ antenna       ├───● 5V    ◄ BAT+
 GPIO6  ●───┤                  ├───● GND
 GPIO7  ●───┤     ESP32-C3     ├───● 3V3   ► TTP223 VCC
 GPIO8  ●───┤    SuperMini     ├───● GPIO4
 GPIO9  ●───┤                  ├───● GPIO3 ◄ TTP223 I/O
 GPIO10 ●───┤                  ├───● GPIO2
 GPIO20 ●───┤   [BOOT] [RST]   ├───● GPIO1
 GPIO21 ●───┤     [USB-C]      ├───● GPIO0 ◄ divider
            └──────────────────┘
 Check the printed labels on the back of your board."""


def build_html():
    p1 = f"""
<section class="page">
  <h1>Plant Buddy — Circuit Diagram</h1>
  <p class="sub">Touch the plant → the RGB light changes colour. ESP32-C3 SuperMini · TTP223 · 18650 + TP4056.</p>
  {schematic()}
  <div class="foot"><span>Plant Buddy · Rev A</span><span>Page 1 / 2</span></div>
</section>"""
    p2 = f"""
<section class="page">
  <h1>Wiring, parts &amp; notes</h1>
  <p class="sub">Build it on a breadboard first, then move it to perfboard.</p>
  <div class="cols">
    <div>
      <h2>Connections</h2>
      {table(["From", "To", "Note"], WIRING)}
    </div>
    <div>
      <h2>Parts</h2>
      {table(["Part", "Qty", "Price", "Status"], BOM)}
      <h2>Notes</h2>
      <ul>{''.join(f'<li>{n}</li>' for n in NOTES)}</ul>
    </div>
  </div>
  <div class="foot"><span>Firmware: firmware/plant_buddy/plant_buddy.ino</span><span>Page 2 / 2</span></div>
</section>"""
    return f"""<!doctype html><html><head><meta charset="utf-8"><title>Plant Buddy — Circuit</title>
<style>{CSS}</style></head><body>{p1}{p2}</body></html>"""


def chrome():
    for c in CHROME_CANDIDATES:
        if os.path.isabs(c):
            if os.path.exists(c):
                return c
        elif shutil.which(c):
            return shutil.which(c)
    return None


def main():
    os.makedirs(OUT, exist_ok=True)
    with open(HTML, "w", encoding="utf-8") as f:
        f.write(build_html())
    print("wrote", HTML)
    exe = chrome()
    if not exe:
        print("Chrome/Edge not found; open the HTML and print to PDF (A4 landscape, background graphics on).")
        return 1
    subprocess.run([exe, "--headless=new", "--disable-gpu", "--no-sandbox",
                    "--run-all-compositor-stages-before-draw",
                    f"--print-to-pdf={PDF}", "--no-pdf-header-footer",
                    "file:///" + HTML.replace("\\", "/")],
                   check=True, capture_output=True, timeout=120)
    print("wrote", PDF)
    return 0


if __name__ == "__main__":
    sys.exit(main())
