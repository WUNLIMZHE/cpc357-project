"""
FloodSense wiring diagram generator.

Writes (next to this script):
  feather_zone1_wiring.svg / .png   Zone 1: Maker Feather AIoT S3 + breadboard 1 (main) + breadboard 3 (ultrasonic C)
  rpi_zone2_wiring.svg / .png       Zone 2: Raspberry Pi + breadboard 2 (ultrasonic B) + Camera A (mounted at Container A)

PNG rendering uses headless Chrome or Edge (no extra Python packages needed).
Run:  python images/gen_wiring.py
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = "Segoe UI, Arial, Helvetica, sans-serif"


def esc(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


class Svg:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.parts = []

    def add(self, s):
        self.parts.append(s)

    def rect(self, x, y, w, h, fill="none", stroke="none", sw=1, rx=0, dash=None, opacity=1):
        d = f' stroke-dasharray="{dash}"' if dash else ""
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" '
                 f'stroke="{stroke}" stroke-width="{sw}" opacity="{opacity}"{d}/>')

    def circle(self, x, y, r, fill="none", stroke="none", sw=1):
        self.add(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"/>')

    def line(self, x1, y1, x2, y2, stroke="#000", sw=1, dash=None):
        d = f' stroke-dasharray="{dash}"' if dash else ""
        self.add(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{stroke}" stroke-width="{sw}"{d}/>')

    def text(self, x, y, s, size=12, fill="#222", weight="normal", anchor="start", italic=False, rotate=None):
        st = ' font-style="italic"' if italic else ""
        rt = f' transform="rotate({rotate} {x} {y})"' if rotate is not None else ""
        self.add(f'<text x="{x}" y="{y}" font-family="{FONT}" font-size="{size}" fill="{fill}" '
                 f'font-weight="{weight}" text-anchor="{anchor}"{st}{rt}>{esc(s)}</text>')

    def wire(self, pts, color, sw=5, dash=None, dots=True):
        p = " ".join(f"{x},{y}" for x, y in pts)
        d = f' stroke-dasharray="{dash}"' if dash else ""
        self.add(f'<polyline points="{p}" fill="none" stroke="{color}" stroke-width="{sw}" '
                 f'stroke-linejoin="round" stroke-linecap="round"{d}/>')
        if dots:
            for (x, y) in (pts[0], pts[-1]):
                self.circle(x, y, 3.2, fill="#111")

    def tag(self, x, y, s, color, size=12, anchor="middle", w=None):
        """Small rounded label box with coloured border (like 'TDS A -> A2 (GPIO6)')."""
        w = w or (len(s) * size * 0.56 + 18)
        x0 = x - w / 2 if anchor == "middle" else x
        self.rect(x0, y - size - 2, w, size + 9, fill="#fff", stroke=color, sw=1.6, rx=4)
        self.text(x0 + w / 2, y + 1, s, size=size, anchor="middle", fill="#1a237e" if color != "#c62828" else "#c62828")

    def save(self, path):
        body = "\n".join(self.parts)
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{self.w}" height="{self.h}" '
               f'viewBox="0 0 {self.w} {self.h}">\n<rect width="100%" height="100%" fill="#ffffff"/>\n{body}\n</svg>\n')
        with open(path, "w", encoding="utf-8") as f:
            f.write(svg)


# --------------------------------------------------------------------------- parts
BANDS = {
    "1k": ["#6d4c41", "#111", "#d32f2f"],
    "2k": ["#d32f2f", "#111", "#d32f2f"],
    "10k": ["#6d4c41", "#111", "#ef6c00"],
    "20k": ["#d32f2f", "#111", "#ef6c00"],
    "220": ["#d32f2f", "#d32f2f", "#6d4c41"],
}


def hole(s, x, y, fill="#222"):
    s.rect(x - 3.5, y - 3.5, 7, 7, fill=fill)


def resistor(s, x1, y1, x2, y2, value, label=None, label_side="left"):
    s.line(x1, y1, x2, y2, stroke="#666", sw=2.2)
    s.circle(x1, y1, 3.2, fill="#111")
    s.circle(x2, y2, 3.2, fill="#111")
    cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
    vertical = abs(x2 - x1) < abs(y2 - y1)
    L, W = 34, 12
    if vertical:
        s.rect(cx - W / 2, cy - L / 2, W, L, fill="#e8c999", stroke="#9c7a4a", sw=1, rx=4)
        for i, c in enumerate(BANDS[value]):
            s.rect(cx - W / 2, cy - L / 2 + 6 + i * 6, W, 3, fill=c)
        s.rect(cx - W / 2, cy + L / 2 - 8, W, 3, fill="#c9a227")
        if label:
            if label_side == "left":
                s.text(cx - W / 2 - 3, cy + 4, label, size=10, weight="bold", anchor="end")
            else:
                s.text(cx + W / 2 + 3, cy + 4, label, size=10, weight="bold")
    else:
        s.rect(cx - L / 2, cy - W / 2, L, W, fill="#e8c999", stroke="#9c7a4a", sw=1, rx=4)
        for i, c in enumerate(BANDS[value]):
            s.rect(cx - L / 2 + 6 + i * 6, cy - W / 2, 3, W, fill=c)
        s.rect(cx + L / 2 - 8, cy - W / 2, 3, W, fill="#c9a227")
        if label:
            s.text(cx, cy - W / 2 - 4, label, size=11, weight="bold", anchor="middle")


def led(s, xa, ya, xc, yc):
    """5 mm red LED, anode (long leg) at (xa,ya), cathode (short leg) at (xc,yc) - vertical."""
    cx, cy = (xa + xc) / 2 + 18, (ya + yc) / 2
    s.add(f'<polyline points="{xa},{ya} {cx - 4},{ya} {cx - 4},{cy - 10}" fill="none" stroke="#777" stroke-width="2"/>')
    s.add(f'<polyline points="{xc},{yc} {cx + 4},{yc} {cx + 4},{cy + 10}" fill="none" stroke="#777" stroke-width="2"/>')
    s.add(f'<path d="M {cx - 11} {cy + 12} L {cx - 11} {cy - 4} A 11 11 0 0 1 {cx + 11} {cy - 4} L {cx + 11} {cy + 12} Z" '
          f'fill="#ff3b3b" stroke="#a31212" stroke-width="1.5" opacity="0.95"/>')
    s.rect(cx - 13, cy + 10, 26, 4, fill="#d32020", rx=1)
    s.circle(xa, ya, 3.2, fill="#111")
    s.circle(xc, yc, 3.2, fill="#111")
    s.text(xa - 6, ya + 4, "+", size=13, weight="bold", fill="#c62828", anchor="end")
    s.text(xc - 6, yc + 4, "−", size=13, weight="bold", fill="#111", anchor="end")


def module(s, x, y, w, h, fill, title, sub, pins, pin_side="right", title_color="#fff"):
    """Sensor board box. pins = list of names; returns {name: (x, y)} of pin tips."""
    s.rect(x, y, w, h, fill=fill, stroke="#00000033", sw=1.5, rx=6)
    s.text(x + w / 2 - (10 if pin_side == "right" else -10), y + 20, title, size=13, weight="bold",
           anchor="middle", fill=title_color)
    if sub:
        s.text(x + w / 2 - (10 if pin_side == "right" else -10), y + 36, sub, size=10, anchor="middle",
               fill="#e8eaf6")
    out = {}
    n = len(pins)
    top = y + h / 2 - (n - 1) * 11
    for i, p in enumerate(pins):
        py = top + i * 22
        px = x + w if pin_side == "right" else x
        s.rect(px - 4, py - 4, 8, 8, fill="#e8b923", stroke="#333", sw=1)
        if pin_side == "right":
            s.text(px - 10, py + 4, p, size=11, weight="bold", anchor="end", fill="#fff")
        else:
            s.text(px + 10, py + 4, p, size=11, weight="bold", fill="#fff")
        out[p] = (px, py)
    return out


def hcsr04(s, x, y, name, note, w=250, h=120):
    s.rect(x, y, w, h, fill="#1565c0", stroke="#0d47a1", sw=2, rx=6)
    s.text(x + w / 2 + 25, y + 20, f"HC-SR04 · {name}", size=13, weight="bold", anchor="middle", fill="#fff")
    for cx in (x + 115, x + 197):
        s.circle(cx, y + 68, 34, fill="#cfd8dc", stroke="#90a4ae", sw=2)
        s.circle(cx, y + 68, 24, fill="#37474f")
    s.text(x + w / 2 + 25, y + h - 8, note, size=9, anchor="middle", fill="#e3f2fd")
    pins = {}
    for i, p in enumerate(["VCC", "TRIG", "ECHO", "GND"]):
        py = y + 30 + i * 22
        s.rect(x - 4, py - 4, 8, 8, fill="#e8b923", stroke="#333", sw=1)
        s.text(x + 10, py + 4, p, size=11, weight="bold", fill="#fff")
        pins[p] = (x, py)
    return pins


# Half-size horizontal breadboard (same geometry as the Pi breadboard): 20 columns, rails on top.
class HalfBB:
    def __init__(self, s, x0, y0, title=None, w=460, h=330):
        self.s, self.x0, self.y0 = s, x0, y0
        s.rect(x0, y0, w, h, fill="#f3f3f1", stroke="#cfcfcf", sw=2, rx=8)
        s.line(x0 + 10, y0 + 10, x0 + w - 10, y0 + 10, stroke="#d32f2f", sw=1.5)
        s.line(x0 + 10, y0 + 50, x0 + w - 10, y0 + 50, stroke="#1e66c8", sw=1.5)
        s.text(x0 + 12, y0 + 8, "+ 5 V rail", size=10, fill="#d32f2f", weight="bold")
        s.text(x0 + 12, y0 + 63, "− GND rail", size=10, fill="#1e66c8", weight="bold")
        for c in range(1, 21):
            hole(s, self.cx(c), self.rail("+"))
            hole(s, self.cx(c), self.rail("-"))
            for r in "abcdefghij":
                hole(s, self.cx(c), self.ry(r))
        for r in "abcdefghij":
            s.text(x0 + 12, self.ry(r) + 4, r, size=9, fill="#888")
        for c in (1, 5, 6, 9, 10, 11, 15, 20):
            s.text(self.cx(c), y0 + h - 12, str(c), size=10, fill="#777", anchor="middle")
        if title:
            s.text(x0 + w / 2, y0 + h + 18, title, size=12, weight="bold", anchor="middle", fill="#333")

    def cx(self, c):
        return self.x0 + 30 + (c - 1) * 20

    def ry(self, r):
        i = "abcdefghij".index(r)
        return self.y0 + 75 + i * 20 + (50 if i >= 5 else 0)

    def rail(self, sign):
        return self.y0 + (20 if sign == "+" else 40)

    def at(self, ref):
        """'a6' -> (x, y); '+15' / '-9' -> rail hole at column."""
        if ref[0] in "+-":
            return (self.cx(int(ref[1:])), self.rail(ref[0]))
        return (self.cx(int(ref[1:])), self.ry(ref[0]))


# --------------------------------------------------------------------------- Zone 1
# Main 30-row breadboard geometry (matches the original photo-based diagram)
COLX = {"a": 640, "b": 670, "c": 700, "d": 730, "e": 760, "f": 850, "g": 880, "h": 910, "i": 940, "j": 970}
LRP, LRN, RRP, RRN = 560, 588, 1032, 1060  # rail hole x: left +, left -, right +, right -


def ry(r):
    return 150 + (r - 1) * 30


def H(ref):
    """'a12' -> hole coordinates on the main breadboard; 'L+5', 'L-3', 'R+7', 'R-28' -> rail holes."""
    if ref[0] in "LR":
        side, sign, row = ref[0], ref[1], int(ref[2:])
        x = {("L", "+"): LRP, ("L", "-"): LRN, ("R", "+"): RRP, ("R", "-"): RRN}[(side, sign)]
        return (x, ry(row))
    return (COLX[ref[0]], ry(int(ref[1:])))


C = dict(
    v33="#f28c13", v5="#e53935", gnd="#1b1b1b", tds="#1aa3c9", ir="#6a3fb5", rain="#7cb342",
    ph="#8d6e63", turb="#3b8fe0", trigA="#f2c12e", echoA="#43a047", nodeA="#0f8f7f",
    trigC="#b05cd6", echoC="#0f8f7f", nodeC="#00897b", led="#e85a9b", buzz="#ff7043",
)


def zone1():
    s = Svg(2100, 1290)
    s.text(30, 38, "FloodSense — Zone 1 node: Maker Feather AIoT S3 (Containers A & C)", size=24, weight="bold",
           fill="#1a237e")
    s.text(30, 62, "Breadboard 1 (main): board placed as in the photo — left header in column b (rows 1–16), right header "
                   "in column i (rows 5–16). Plug each jumper into column a / j of that pin's row.   "
                   "Breadboard 3: ultrasonic C junction board.", size=13, fill="#444")

    # ---- main breadboard
    s.rect(528, 90, 562, 962, fill="#f3f3f1", stroke="#cfcfcf", sw=2, rx=10)
    for x, col in ((548, "#d32f2f"), (600, "#1e66c8"), (1020, "#d32f2f"), (1072, "#1e66c8")):
        s.line(x, 112, x, 1035, stroke=col, sw=1.5)
    s.text(548, 108, "+", size=13, weight="bold", fill="#d32f2f", anchor="middle")
    s.text(600, 108, "−", size=13, weight="bold", fill="#1e66c8", anchor="middle")
    s.text(1020, 108, "+", size=13, weight="bold", fill="#d32f2f", anchor="middle")
    s.text(1072, 108, "−", size=13, weight="bold", fill="#1e66c8", anchor="middle")
    s.text(550, 84, "3V3 rail", size=12, weight="bold", fill="#ef6c00", anchor="middle")
    s.text(1046, 84, "5 V rail", size=12, weight="bold", fill="#d32f2f", anchor="middle")

    # divider / LED strip highlights (behind holes)
    def strip(cols, row, fill):
        x0 = COLX[cols[0]] - 14
        x1 = COLX[cols[-1]] + 14
        s.rect(x0, ry(row) - 11, x1 - x0, 22, fill=fill, rx=5)

    for row, fill in ((23, "#fff3b0"), (24, "#fff3b0"), (26, "#f6c6c6"), (27, "#f6c6c6"), (29, "#cfcfcf")):
        strip("abcde", row, fill)
    for row, fill in ((23, "#fbd3e6"), (25, "#fbd3e6"), (24, "#fff3b0"), (27, "#f6c6c6"), (28, "#cfcfcf")):
        strip("fghij", row, fill)

    for r in range(1, 31):
        y = ry(r)
        for x in (LRP, LRN, RRP, RRN):
            hole(s, x, y)
        for c, x in COLX.items():
            hole(s, x, y)
        s.text(538, y + 4, str(r), size=9, fill="#999", anchor="middle")
        s.text(1082, y + 4, str(r), size=9, fill="#999", anchor="middle")
    for c, x in COLX.items():
        s.text(x, 1043, c, size=11, fill="#777", anchor="middle")
    mid = 805
    for row, label in ((23, "node | LED"), (24, "junction"), (25, "LED + ►"), (26, "◄ 5V in"),
                       (27, "5V in"), (28, "GND ►"), (29, "◄ GND")):
        s.text(mid, ry(row) + 4, label, size=9, anchor="middle", fill="#333", weight="bold")

    # ---- Feather board
    s.rect(652, 90, 306, 705, fill="#5b2a86", stroke="#3d1a5e", sw=2, rx=14)
    s.rect(775, 76, 60, 34, fill="#cfcfcf", stroke="#999", sw=1, rx=5)
    s.text(805, 128, "USB-C", size=10, fill="#e0d7ec", anchor="middle")
    s.rect(850, 120, 75, 50, fill="#f5f5f5", rx=4)
    s.text(887, 150, "BATT", size=10, fill="#777", anchor="middle")
    s.text(805, 212, "onboard buzzer GPIO12: NOT used", size=10, fill="#e0d7ec", anchor="middle")
    s.text(805, 227, "(external buzzer on GPIO39)", size=10, fill="#e0d7ec", anchor="middle")
    for bx, lab in ((770, "BOOT"), (822, "RESET")):
        s.rect(bx, 298, 34, 28, fill="#f5f5f5", rx=5)
        s.text(bx + 17, 342, lab, size=10, fill="#fff", anchor="middle", weight="bold")
    s.rect(770, 372, 34, 28, fill="#f5f5f5", rx=5)
    s.text(787, 414, "USER #3", size=10, fill="#fff", anchor="middle", weight="bold")
    s.rect(820, 470, 44, 44, fill="#f5f5f5", rx=4)
    s.circle(842, 492, 10, fill="#eee", stroke="#999")
    s.text(842, 532, "RGB #46", size=10, fill="#fff", anchor="middle", weight="bold")
    s.text(842, 546, "(status LED)", size=9.5, fill="#e0d7ec", anchor="middle")
    s.rect(700, 650, 70, 85, fill="#f5f5f5", rx=4)
    s.text(735, 696, "Maker port", size=9, fill="#777", anchor="middle")
    s.rect(850, 650, 70, 85, fill="#f5f5f5", rx=4)
    s.text(885, 696, "I2C port", size=9, fill="#777", anchor="middle")
    s.text(805, 772, "MAKER FEATHER AIOT S3", size=15, fill="#fff", anchor="middle", weight="bold")

    left = ["RST", "3V3", "VP", "GND", "A0 (10)", "A1 (9)", "A2 (6)", "A3 (5)", "A4 (4)", "A5 (7)", "SCK (17)",
            "MO (8)", "MI (18)", "RX (16)", "TX (15)", "DBG"]
    left_used = {"3V3", "GND", "A2 (6)", "A3 (5)", "A4 (4)", "A5 (7)", "MO (8)"}
    for i, lab in enumerate(left):
        y = ry(i + 1)
        used = lab in left_used
        s.circle(670, y, 7, fill="#e8b923" if used else "#8a8a8a", stroke="#3d1a5e", sw=1.5)
        s.text(683, y + 4, lab, size=11, fill="#fff", weight="bold")
    right = ["BAT", "EN", "USB 5V", "14", "21", "47", "48", "38", "39", "40", "SCL (41)", "SDA (42)"]
    right_used = {"USB 5V", "14", "21", "47", "48", "38", "39"}
    for i, lab in enumerate(right):
        y = ry(i + 5)
        used = lab in right_used
        s.circle(940, y, 7, fill="#e8b923" if used else "#8a8a8a", stroke="#3d1a5e", sw=1.5)
        s.text(927, y + 4, lab, size=11, fill="#fff", weight="bold", anchor="end")

    # ---- on-board power jumpers
    s.wire([H("a2"), H("L+2")], C["v33"])
    s.wire([H("a4"), H("L-4")], C["gnd"])
    s.wire([H("j7"), H("R+7")], C["v5"])
    s.wire([H("a29"), H("L-29")], C["gnd"])
    s.wire([H("j28"), H("R-28")], C["gnd"])
    # GND bridge under the board
    s.add(f'<path d="M {LRN} {ry(30)} C {LRN} 1110, {RRN} 1110, {RRN} {ry(30)}" fill="none" stroke="{C["gnd"]}" '
          f'stroke-width="5" stroke-linecap="round"/>')
    s.circle(LRN, ry(30), 3.2, fill="#111")
    s.circle(RRN, ry(30), 3.2, fill="#111")
    s.text(805, 1120, "GND bridge: left − rail ↔ right − rail", size=12, weight="bold", anchor="middle")

    # ---- divider node -> GPIO jumpers
    s.wire([H("a23"), (622, ry(23)), (622, ry(12)), H("a12")], C["ph"])
    s.wire([H("a24"), (607, ry(24)), (607, ry(10)), H("a10")], C["turb"])
    s.wire([H("j24"), (988, ry(24)), (988, ry(11)), H("j11")], C["nodeA"])
    # LED signal jumper j10 (GPIO47) -> j23
    s.wire([H("j10"), (1005, ry(10)), (1005, ry(23)), H("j23")], C["led"])

    # ---- resistors (main board)
    resistor(s, *H("b23"), *H("b26"), "10k", "R1")
    resistor(s, *H("c23"), *H("c29"), "20k", "R2", "right")
    resistor(s, *H("d24"), *H("d27"), "10k", "R1", "right")
    resistor(s, *H("e24"), *H("e29"), "20k", "R2", "right")
    resistor(s, *H("f24"), *H("f28"), "2k", "R2", "right")
    resistor(s, *H("i24"), *H("i27"), "1k", "R1", "right")
    resistor(s, *H("h23"), *H("h25"), "220", None)
    s.text(H("h23")[0] - 8, ry(24) + 19, "220 Ω", size=10, weight="bold", fill="#ad1457", anchor="end")
    led(s, *H("g25"), *H("g28"))

    # ---- left-side sensors
    tds = module(s, 300, 100, 170, 100, "#2e7d32", "EC Meter K=1", "Gravity V2, 3.3 V", ["+", "−", "A"])
    s.rect(40, 100, 26, 110, fill="#222", rx=6)
    s.line(66, 150, 300, 150, stroke="#333", sw=3)
    s.line(47, 210, 47, 228, stroke="#999", sw=2)
    s.line(58, 210, 58, 228, stroke="#999", sw=2)
    s.text(52, 244, "EC probe (K=1)", size=10, anchor="middle", fill="#555")
    s.wire([tds["+"], (560, tds["+"][1]), H("L+1")], C["v33"])
    s.wire([tds["−"], (505, tds["−"][1]), (505, ry(3)), H("L-3")], C["gnd"])
    s.wire([tds["A"], (490, tds["A"][1]), (490, ry(7)), H("a7")], C["tds"])
    s.tag(400, 230, "EC A → A2 (GPIO6)", C["tds"])

    ir = module(s, 300, 300, 170, 90, "#37474f", "IR FC-51", "LOW = object", ["VCC", "GND", "OUT"])
    s.circle(285, 324, 9, fill="#cfd8dc", stroke="#777")
    s.circle(285, 359, 9, fill="#222", stroke="#777")
    s.text(230, 345, "tape above", size=9, anchor="middle", fill="#555")
    s.text(230, 358, "A's outlet", size=9, anchor="middle", fill="#555")
    s.wire([ir["VCC"], (480, ir["VCC"][1]), (480, ry(6)), H("L+6")], C["v33"])
    s.wire([ir["GND"], (525, ir["GND"][1]), (525, ry(11)), H("L-11")], C["gnd"])
    s.wire([ir["OUT"], (497, ir["OUT"][1]), (497, ry(8)), H("a8")], C["ir"])
    s.tag(395, 414, "IR OUT → A3 (GPIO5)", C["ir"])

    rain = module(s, 300, 465, 170, 90, "#1565c0", "RAIN", "LOW = wet", ["VCC", "GND", "D0"])
    s.rect(40, 460, 120, 100, fill="#c0702e", stroke="#8d4f1d", sw=2, rx=3)
    for k in range(6):
        s.line(50, 474 + k * 15, 150, 474 + k * 15, stroke="#f0b27a", sw=2)
    s.line(160, 510, 300, 510, stroke="#333", sw=3)
    s.text(100, 577, "rain plate (spray)", size=10, anchor="middle", fill="#555")
    s.wire([rain["VCC"], (532, rain["VCC"][1]), (532, ry(13)), H("L+13")], C["v33"])
    s.wire([rain["GND"], (522, rain["GND"][1]), (522, ry(15)), H("L-15")], C["gnd"])
    s.wire([rain["D0"], (510, rain["D0"][1]), (510, ry(9)), H("a9")], C["rain"])
    s.tag(392, 580, "RAIN D0 → A4 (GPIO4)", C["rain"])

    ph = module(s, 300, 730, 170, 100, "#1565c0", "PH-4502C", "use Po only", ["V+", "G", "Po"])
    s.line(73, 745, 300, 745, stroke="#333", sw=3)
    s.rect(60, 760, 28, 110, fill="#90a4ae", rx=12)
    s.circle(74, 882, 13, fill="#e0f7fa", stroke="#80cbc4", sw=2)
    s.text(74, 915, "pH probe", size=10, anchor="middle", fill="#555")
    s.wire([ph["V+"], (478, ph["V+"][1]), (478, 1168), (RRP, 1168), H("R+30")], C["v5"])
    s.wire([ph["G"], (530, ph["G"][1]), (530, ry(22)), H("L-22")], C["gnd"])
    s.wire([ph["Po"], (500, ph["Po"][1]), (500, ry(26)), H("a26")], C["ph"])
    s.tag(362, 853, "pH Po → divider → MO (GPIO8)", C["ph"])

    tu = module(s, 300, 940, 170, 100, "#2e7d32", "TURBIDITY", "switch → A", ["V", "G", "A"])
    s.rect(60, 950, 80, 120, fill="#222", rx=12)
    s.text(100, 1005, "TURBIDITY", size=9, anchor="middle", fill="#fff", weight="bold")
    s.text(100, 1018, "PROBE", size=9, anchor="middle", fill="#fff", weight="bold")
    s.line(140, 990, 300, 990, stroke="#333", sw=3)
    s.wire([tu["V"], (490, tu["V"][1]), (490, 1148), (1002, 1148), (1002, ry(29)), H("R+29")], C["v5"])
    s.wire([tu["G"], (525, tu["G"][1]), (525, ry(28)), H("L-28")], C["gnd"])
    s.wire([tu["A"], (505, tu["A"][1]), (505, ry(27)), H("a27")], C["turb"])
    s.tag(360, 1066, "TURB A → divider → A5 (GPIO7)", C["turb"])

    # ---- ultrasonic A (direct to main board)
    ua = hcsr04(s, 1290, 90, "ULTRASONIC A", "face-down over Container A")
    s.wire([ua["VCC"], (1100, ua["VCC"][1]), (1100, ry(1)), H("R+1")], C["v5"])
    s.wire([ua["TRIG"], (1160, ua["TRIG"][1]), (1160, ry(8)), H("j8")], C["trigA"])
    s.wire([ua["ECHO"], (1250, ua["ECHO"][1]), (1250, ry(27)), H("j27")], C["echoA"])
    s.wire([ua["GND"], (1200, ua["GND"][1]), (1200, ry(3)), H("R-3")], C["gnd"])
    s.text(1415, 228, "TRIG → GPIO14 · ECHO → divider → GPIO48", size=11, anchor="middle", fill="#1a237e",
           weight="bold")

    # ---- breadboard 3: ultrasonic C junction
    bb = HalfBB(s, 1300, 262, title="Breadboard 3 — ultrasonic C junction (place next to Container C)")
    # main <-> breadboard 3 links
    s.wire([bb.at("+1"), (1110, bb.at("+1")[1]), (1110, ry(5)), H("R+5")], C["v5"])
    s.wire([bb.at("-2"), (1125, bb.at("-2")[1]), (1125, ry(6)), H("R-6")], C["gnd"])
    s.wire([bb.at("a15"), (bb.cx(15), 247), (1180, 247), (1180, ry(9)), H("j9")], C["trigC"])
    s.wire([bb.at("a6"), (bb.cx(6), 240), (1140, 240), (1140, ry(12)), H("j12")], C["nodeC"])
    # breadboard 3 internals
    s.wire([bb.at("a9"), bb.at("-9")], C["gnd"])
    resistor(s, *bb.at("b6"), *bb.at("b11"), "1k", "R1 1 kΩ")
    resistor(s, *bb.at("d6"), *bb.at("d9"), "2k", "R2 2 kΩ")
    # ultrasonic C
    uc = hcsr04(s, 1830, 300, "ULTRASONIC C", "face-down over Container C", w=250)
    s.wire([uc["VCC"], (1775, uc["VCC"][1]), (1775, bb.rail("+")), bb.at("+20")], C["v5"])
    s.wire([bb.at("e15"), (bb.cx(15), 432), (1790, 432), (1790, uc["TRIG"][1]), uc["TRIG"]], C["trigC"])
    s.wire([bb.at("e11"), (bb.cx(11), 444), (1803, 444), (1803, uc["ECHO"][1]), uc["ECHO"]], C["echoC"])
    s.wire([bb.at("e9"), (bb.cx(9), 456), (1816, 456), (1816, uc["GND"][1]), uc["GND"]], C["gnd"])
    s.text(1955, 440, "TRIG → bb3 col 15 → GPIO21", size=11, anchor="middle", fill="#1a237e", weight="bold")
    s.text(1955, 456, "ECHO → bb3 divider → GPIO38", size=11, anchor="middle", fill="#1a237e", weight="bold")

    # ---- external buzzer: plugged straight into breadboard 3 (bottom half), + leg g2, - leg g5
    s.wire([H("j13"), (1215, ry(13)), (1215, 472), (bb.cx(2), 472), bb.at("f2")], C["buzz"])
    s.wire([bb.at("j5"), bb.at("-5")], C["gnd"])
    bzx, bzy = (bb.cx(2) + bb.cx(5)) / 2, bb.ry("g")
    s.circle(bzx, bzy, 26, fill="#1b1b1b", stroke="#555", sw=2)
    s.text(bzx - 12, bzy + 1, "+", size=14, weight="bold", fill="#ff8a80", anchor="middle")
    s.text(bzx + 12, bzy + 1, "−", size=14, weight="bold", fill="#fff", anchor="middle")
    s.text(bzx, bzy + 15, "BUZZER", size=7.5, weight="bold", fill="#ddd", anchor="middle")
    for ref in ("g2", "g5"):
        x, y = bb.at(ref)
        s.circle(x, y, 4.5, fill="#e8b923", stroke="#111", sw=1.2)

    # buzzer callout
    s.rect(1650, 760, 420, 100, fill="#fff", stroke=C["buzz"], sw=1.6, rx=6)
    s.text(1665, 782, "BUZZER on breadboard 3 (bottom half)", size=12, weight="bold", fill="#d84315")
    s.text(1665, 802, "• + leg (under the \"+\" mark) → g2, − leg → g5", size=11)
    s.text(1665, 819, "• long jumper bb1 j13 (GPIO39) → bb3 f2", size=11)
    s.text(1665, 836, "• short jumper bb3 j5 → bb3 − rail (GND)", size=11)
    s.text(1665, 853, "  legs closer together? use g2 + g4 and j4 → − rail", size=11, fill="#555")

    # LED callout
    s.rect(1300, 760, 330, 100, fill="#fff", stroke=C["led"], sw=1.6, rx=6)
    s.text(1315, 782, "ROAD-BLOCK LED (replaces SG90 servo)", size=12, weight="bold", fill="#ad1457")
    s.text(1315, 802, "• jumper j10 (GPIO47) → j23", size=11)
    s.text(1315, 819, "• 220 Ω (red-red-brown): h23 ↔ h25", size=11)
    s.text(1315, 836, "• LED long leg (+) g25, short leg (−) g28", size=11)
    s.text(1315, 853, "  row 28 is the GND strip → no extra wire", size=11, fill="#555")

    s.tag(1400, 965, "ECHO A (5 V) → divider → GPIO48", C["echoA"])

    # divider explainer
    dx, dy = 1580, 900
    s.rect(dx, dy, 270, 175, fill="#fff", stroke="#bbb", sw=1.5, rx=6)
    s.text(dx + 135, dy + 20, "Each divider = R1 and R2 in SERIES", size=12, weight="bold", fill="#1a237e",
           anchor="middle")
    s.text(dx + 15, dy + 40, "5 V signal (red row)", size=10.5, fill="#c62828")
    resistor(s, dx + 70, dy + 50, dx + 70, dy + 92, "1k", "R1", "right")
    resistor(s, dx + 70, dy + 92, dx + 70, dy + 138, "2k", "R2", "right")
    s.line(dx + 70, dy + 92, dx + 150, dy + 92, stroke=C["echoA"], sw=3)
    s.text(dx + 155, dy + 88, "junction (yellow)", size=9.5)
    s.text(dx + 155, dy + 101, "→ GPIO ≈ 3.3 V", size=9.5, fill="#2e7d32")
    s.text(dx + 15, dy + 158, "GND strip (grey row) → − rail", size=10.5)
    s.text(dx + 15, dy + 170, "R1 & R2 share ONLY the junction row", size=9, fill="#666")

    # legend
    lx, ly = 1110, 1100
    s.rect(lx, ly, 960, 175, fill="#fafafa", stroke="#ddd", sw=1.5, rx=8)
    s.text(lx + 15, ly + 24, "Legend / notes", size=15, weight="bold", fill="#1a237e")
    items = [(C["v33"], "3.3 V (3V3 pin, row 2) — EC meter, IR, rain"),
             (C["v5"], "5 V (USB pin, row 7) — ultrasonics A & C (via bb3), pH, turbidity"),
             (C["gnd"], "GND (GND pin, row 4) — both − rails bridged; bb3 − rail ← right − rail"),
             (C["echoA"], "5 V ECHO / analog → R1/R2 divider → ≈3.3 V GPIO"),
             (C["led"], "LED signal GPIO47 (old servo pin)"),
             (C["buzz"], "Buzzer signal GPIO39 (bb1 j13 → bb3 f2)")]
    for k, (col, lab) in enumerate(items):
        y = ly + 48 + k * 21
        s.line(lx + 18, y - 4, lx + 58, y - 4, stroke=col, sw=5)
        s.text(lx + 70, y, lab, size=11.5)
    notes = ["ECHO: R1 1k (brown-black-red), R2 2k (red-black-red).",
             "pH/TURB: R1 10k (brown-black-orange), R2 20k (red-black-orange).",
             "LED: 220 Ω (red-red-brown). Servo, its 3 wires and the old",
             "ECHO C divider (g23/h23/h26/j23/j26) are REMOVED from bb1.",
             "Do NOT use VP, GPIO2 (LED), GPIO3 (button) or DBG.",
             "Leave the bottom-left Maker port empty (shares A4/A5)."]
    for k, n in enumerate(notes):
        s.text(lx + 560, ly + 48 + k * 19, n, size=11, fill="#444")
    return s


# --------------------------------------------------------------------------- Zone 2
def zone2():
    s = Svg(1500, 980)
    s.text(30, 38, "FloodSense — Zone 2 node: Raspberry Pi (Ultrasonic B) + Camera A at Container A (Zone 1)",
           size=22, weight="bold", fill="#1a237e")
    s.text(30, 64, "Pi GPIO is 3.3 V only — the HC-SR04 ECHO MUST go through the 1 kΩ / 2 kΩ voltage divider.  "
                   "The camera only plugs into the Pi; it is MOUNTED in Zone 1 over Container A.",
           size=13.5, weight="bold", fill="#c62828")

    # zone frames
    s.rect(720, 128, 770, 380, fill="none", stroke="#1e66c8", sw=2, rx=10, dash="8 6")
    s.text(1480, 147, "ZONE 2 — downstream (Container B)", size=12, weight="bold", fill="#1e66c8", anchor="end")
    s.rect(835, 735, 650, 220, fill="#fff5f5", stroke="#d32f2f", sw=2, rx=10, dash="8 6")
    s.text(1475, 755, "ZONE 1 — high flood zone (Container A)", size=12, weight="bold", fill="#d32f2f", anchor="end")

    bb = HalfBB(s, 740, 150, title="Breadboard 2 — ultrasonic B divider")

    # Pi
    s.rect(60, 540, 600, 380, fill="#2e7d32", stroke="#1b5e20", sw=2, rx=14)
    for cx, cy in ((80, 560), (640, 560), (80, 900), (640, 900)):
        s.circle(cx, cy, 9, fill="#fff")
    s.rect(140, 550, 402, 46, fill="#1b1b1b", rx=3)
    pin_xy = {}
    for k in range(20):
        x = 150 + k * 20
        pin_xy[2 * k + 2] = (x, 562)
        pin_xy[2 * k + 1] = (x, 584)
    used = {2, 6, 16, 18}
    for p, (x, y) in pin_xy.items():
        s.rect(x - 4, y - 4, 8, 8, fill="#e8b923" if p in used else "#9e9e9e")
    s.text(122, 588, "pin 1", size=10, fill="#fff", anchor="end")
    s.text(548, 588, "pin 39", size=10, fill="#fff")
    for p, lab in ((2, "pin 2 · 5V"), (6, "pin 6 · GND"), (16, "pin 16 · GPIO23"), (18, "pin 18 · GPIO24")):
        x, _ = pin_xy[p]
        s.text(x - 2, 608, lab, size=11, fill="#fff", weight="bold", rotate=65)
    s.rect(250, 680, 120, 120, fill="#bdbdbd", stroke="#9e9e9e", rx=4)
    s.text(310, 745, "SoC", size=14, fill="#333", anchor="middle", weight="bold")
    for y, lab in ((590, "USB"), (695, "USB"), (800, "ETH")):
        s.rect(650, y, 75, 90, fill="#cfd8dc", stroke="#90a4ae", rx=3)
        s.text(687, y + 32, lab, size=11, fill="#333", anchor="middle", weight="bold")
    s.rect(460, 690, 110, 22, fill="#f5f5f5", stroke="#999")
    s.text(515, 682, "CAMERA (CSI)", size=10, fill="#fff", anchor="middle", weight="bold")
    s.text(310, 890, "RASPBERRY PI — Zone 2 node", size=18, fill="#fff", anchor="middle", weight="bold")

    # wires Pi -> breadboard
    def lab(x, y, t, col):
        s.tag(x, y, t, col, size=11)

    s.wire([pin_xy[2], (150, 98), (bb.cx(19), 98), bb.at("+19")], C["v5"])
    lab(480, 102, "pin 2 → 5 V rail", "#e53935")
    s.wire([pin_xy[6], (190, 116), (bb.cx(18), 116), bb.at("-18")], C["gnd"])
    lab(480, 120, "pin 6 → GND rail", "#1b1b1b")
    s.wire([pin_xy[16], (290, 137), (bb.cx(15), 137), bb.at("a15")], C["trigA"])
    lab(610, 141, "GPIO23 → TRIG", "#f2c12e")
    s.wire([pin_xy[18], (310, 205), (bb.cx(6), 205), bb.at("a6")], C["echoA"])
    lab(510, 209, "GPIO24 ← ECHO (3.3 V)", "#43a047")

    s.wire([bb.at("a9"), bb.at("-9")], C["gnd"])
    resistor(s, *bb.at("b6"), *bb.at("b11"), "1k", "R1 1 kΩ")
    resistor(s, *bb.at("d6"), *bb.at("d9"), "2k", "R2 2 kΩ")

    ub = hcsr04(s, 1250, 170, "ULTRASONIC B", "face-down over Container B", w=220)
    s.wire([bb.at("+20"), (1215, bb.rail("+")), (1215, ub["VCC"][1]), ub["VCC"]], C["v5"])
    s.wire([bb.at("e15"), (bb.cx(15), 322), (1225, 322), (1225, ub["TRIG"][1]), ub["TRIG"]], C["trigA"])
    s.wire([bb.at("e11"), (bb.cx(11), 334), (1235, 334), (1235, ub["ECHO"][1]), ub["ECHO"]], C["nodeA"])
    s.wire([bb.at("e9"), (bb.cx(9), 346), (1243, 346), (1243, ub["GND"][1]), ub["GND"]], C["gnd"])

    # connections box
    s.rect(740, 515, 735, 205, fill="#fafafa", stroke="#ddd", sw=1.5, rx=8)
    s.text(755, 540, "Connections", size=15, weight="bold", fill="#1a237e")
    lines = ["• Pi pin 2 (5V) → + rail → HC-SR04 VCC",
             "• Pi pin 6 (GND) → − rail → column 9 jumper → R2 and HC-SR04 GND",
             "• Pi pin 16 (GPIO23) → column 15 ← HC-SR04 TRIG (3.3 V trigger is fine)",
             "• HC-SR04 ECHO → column 11 → R1 1 kΩ → column 6 (node) → Pi pin 18 (GPIO24)",
             "• Node (column 6) → R2 2 kΩ → column 9 → GND rail   5 V × 2/3 ≈ 3.3 V",
             "• Camera A ribbon → CSI connector (Pi 5: 22-to-15-pin cable). Use a 30–50 cm ribbon so",
             "  the Pi can stay in Zone 2 while the camera sits on Container A in Zone 1."]
    for k, t in enumerate(lines):
        s.text(760, 568 + k * 21, t, size=12.5, fill="#333")

    # camera (Zone 1)
    s.wire([(515, 712), (515, 845), (870, 845)], "#d9d9d9", sw=14, dots=False)
    s.wire([(515, 712), (515, 845), (870, 845)], "#9e9e9e", sw=2, dash="7 5", dots=False)
    s.text(775, 830, "CSI ribbon 30–50 cm", size=11, weight="bold", fill="#555", anchor="middle")
    s.rect(870, 790, 100, 100, fill="#2e7d32", stroke="#1b5e20", sw=2, rx=6)
    s.circle(920, 840, 24, fill="#333", stroke="#111", sw=2)
    s.circle(920, 840, 11, fill="#283593")
    s.text(990, 800, "CAMERA MODULE (Camera A) — Zone 1", size=15, weight="bold", fill="#222")
    for k, t in enumerate(["Mounted on stand 1 at Container A, pointing at A's outlet (blockage pack).",
                           "No stand: tape it to a book stack, side view through the clear wall of A.",
                           "Wired to the Pi only because the camera needs the Pi's CSI port.",
                           "Stock 15 cm ribbon? Then the Pi must sit right beside Container A",
                           "and ultrasonic B reaches Container B with 30 cm jumpers."]):
        s.text(990, 824 + k * 20, t, size=11.5, fill="#444" if k < 3 else "#777")
    return s


# --------------------------------------------------------------------------- render
def find_browser():
    cands = [r"C:\Program Files\Google\Chrome\Application\chrome.exe",
             r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
             r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
             r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"]
    for c in cands:
        if os.path.exists(c):
            return c
    for n in ("google-chrome", "chromium", "chromium-browser", "msedge"):
        p = shutil.which(n)
        if p:
            return p
    return None


def render_png(svg_path, png_path, w, h, scale=1.5):
    b = find_browser()
    if not b:
        print("  (no Chrome/Edge found - open the .svg in a browser instead)")
        return
    url = "file:///" + svg_path.replace("\\", "/")
    subprocess.run([b, "--headless=new", "--disable-gpu", "--hide-scrollbars", f"--force-device-scale-factor={scale}",
                    f"--window-size={w},{h}", f"--screenshot={png_path}", url],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def main():
    for name, fn in (("feather_zone1_wiring", zone1), ("rpi_zone2_wiring", zone2)):
        s = fn()
        svg = os.path.join(HERE, name + ".svg")
        png = os.path.join(HERE, name + ".png")
        s.save(svg)
        print("wrote", svg)
        if "--no-png" not in sys.argv:
            render_png(svg, png, s.w, s.h)
            print("wrote", png)


if __name__ == "__main__":
    main()
