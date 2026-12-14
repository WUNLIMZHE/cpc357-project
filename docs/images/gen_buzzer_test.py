"""
Buzzer troubleshooting diagram  ->  images/buzzer_test.svg / .png
Run:  python images/gen_buzzer_test.py
"""
import os

from gen_wiring import C, HERE, HalfBB, Svg, hole, led, render_png


def buzzer(s, x, y, label=True):
    """12 mm buzzer seen from the side: body + two legs. Returns (+leg tip, -leg tip)."""
    s.rect(x - 30, y - 22, 60, 30, fill="#1b1b1b", stroke="#555", sw=2, rx=8)
    s.circle(x, y - 22, 5, fill="#444")
    s.text(x - 13, y - 2, "+", size=14, weight="bold", fill="#ff8a80", anchor="middle")
    s.text(x + 13, y - 2, "−", size=14, weight="bold", fill="#fff", anchor="middle")
    s.line(x - 12, y + 8, x - 12, y + 30, stroke="#999", sw=3)
    s.line(x + 12, y + 8, x + 12, y + 30, stroke="#999", sw=3)
    if label:
        s.text(x, y - 32, "BUZZER (out of the breadboard)", size=11, weight="bold", anchor="middle", fill="#333")
    return (x - 12, y + 30), (x + 12, y + 30)


def rail_strip(s, x, y0, n, sign, label, col):
    s.line(x - 12, y0 - 14, x - 12, y0 + (n - 1) * 30 + 14, stroke=col, sw=2)
    for k in range(n):
        hole(s, x, y0 + k * 30)
    s.text(x, y0 - 22, label, size=11, weight="bold", fill=col, anchor="middle")


def build():
    s = Svg(1560, 820)
    s.text(30, 38, "Buzzer troubleshooting — two quick tests", size=24, weight="bold", fill="#1a237e")
    s.text(30, 62, "Known so far: typing  d  lights the pin-39 indicator, so the Feather drives GPIO39. "
                   "These tests find out whether the BUZZER or the WIRE PATH is the problem.", size=13, fill="#444")

    # ------------------------------------------------------------------ Test 1
    s.rect(20, 85, 740, 715, fill="#fafafa", stroke="#ccc", sw=1.5, rx=10)
    s.text(40, 115, "TEST 1 — buzzer alone, straight from the power rails", size=17, weight="bold", fill="#d84315")
    s.text(40, 137, "No code involved. Uses the rails of breadboard 1 (main board).", size=12, fill="#555")

    # rails of breadboard 1 (cut-out)
    s.rect(60, 165, 300, 330, fill="#f3f3f1", stroke="#cfcfcf", sw=2, rx=8)
    s.text(210, 158, "breadboard 1 — LEFT rails", size=11, fill="#777", anchor="middle")
    rail_strip(s, 120, 210, 9, "+", "+ 3.3 V", "#ef6c00")
    rail_strip(s, 160, 210, 9, "-", "− GND", "#1e66c8")
    s.rect(400, 165, 330, 330, fill="#f3f3f1", stroke="#cfcfcf", sw=2, rx=8)
    s.text(565, 158, "breadboard 1 — RIGHT rails", size=11, fill="#777", anchor="middle")
    rail_strip(s, 620, 210, 9, "+", "+ 5 V", "#e53935")
    rail_strip(s, 660, 210, 9, "-", "− GND", "#1e66c8")

    bp, bn = buzzer(s, 390, 600)
    # step a: + to 3V3, - to GND (solid)
    s.wire([bp, (bp[0], 690), (90, 690), (90, 330), (120, 330)], C["v33"])
    s.wire([bn, (bn[0], 710), (190, 710), (190, 390), (160, 390)], C["gnd"])
    s.text(120, 322, "a", size=13, weight="bold", fill="#ef6c00", anchor="end")
    # step b: + moved to 5 V (dashed)
    s.wire([bp, (bp[0], 655), (590, 655), (590, 330), (620, 330)], C["v5"], dash="9 6")
    s.text(600, 320, "b", size=13, weight="bold", fill="#e53935", anchor="end")

    s.rect(40, 730, 700, 60, fill="#fff", stroke="#ddd", rx=6)
    s.text(55, 752, "a)  + leg → LEFT + (3.3 V),  − leg → any − rail.   Beep / click? → buzzer OK → do TEST 2", size=12)
    s.text(55, 774, "b)  silent? move + leg to RIGHT + (5 V).   Beep only at 5 V → 5 V buzzer → needs a transistor",
           size=12)

    # ------------------------------------------------------------------ Test 2
    s.rect(780, 85, 760, 715, fill="#fafafa", stroke="#ccc", sw=1.5, rx=10)
    s.text(800, 115, "TEST 2 — use the working LED to test the buzzer path", size=17, weight="bold",
           fill="#ad1457")
    s.text(800, 137, "Take the LED off breadboard 1 and put it where the buzzer was on breadboard 3.", size=12,
           fill="#555")

    bb = HalfBB(s, 840, 205, title="Breadboard 3 (bottom half = buzzer area)")
    # existing wires (unchanged)
    s.wire([(800, 412), (bb.cx(2), 412), bb.at("f2")], C["buzz"])
    s.text(800, 404, "from bb1 j13 (GPIO39) → f2", size=11, weight="bold", fill="#d84315")
    s.wire([bb.at("j5"), bb.at("-5")], C["gnd"])
    s.wire([(800, 245), bb.at("-1")], C["gnd"])
    s.text(800, 192, "from bb1 right − rail → bb3 − rail", size=11, weight="bold", fill="#333")
    # LED in buzzer position: + in g2, - in g5 (horizontal)
    ax, ay = bb.at("g2")
    cx_, cy_ = bb.at("g5")
    s.add(f'<polyline points="{ax},{ay} {ax},{ay + 30} {ax + 22},{ay + 30}" fill="none" stroke="#777" stroke-width="2"/>')
    s.add(f'<polyline points="{cx_},{cy_} {cx_},{cy_ + 30} {cx_ - 22},{cy_ + 30}" fill="none" stroke="#777" stroke-width="2"/>')
    mx, my = (ax + cx_) / 2, ay + 30
    s.add(f'<path d="M {mx - 12} {my + 12} L {mx - 12} {my - 4} A 12 12 0 0 1 {mx + 12} {my - 4} '
          f'L {mx + 12} {my + 12} Z" fill="#ff3b3b" stroke="#a31212" stroke-width="1.5"/>')
    s.circle(ax, ay, 4.5, fill="#e8b923", stroke="#111", sw=1.2)
    s.circle(cx_, cy_, 4.5, fill="#e8b923", stroke="#111", sw=1.2)
    s.rect(cx_ + 40, ay + 8, 250, 44, fill="#fff", stroke="#ad1457", sw=1.2, rx=5)
    s.text(cx_ + 50, ay + 26, "LED long leg (+) → g2", size=12, weight="bold", fill="#c62828")
    s.text(cx_ + 50, ay + 44, "LED short leg (−) → g5", size=12, weight="bold", fill="#111")

    s.rect(800, 600, 720, 190, fill="#fff", stroke="#ddd", rx=6)
    lines = [("1.  LED long leg (+) → g2, short leg (−) → g5  (exactly where the buzzer legs were).", "#222"),
             ("2.  Type  d  in the Serial Monitor (pin 39 HIGH for 3 s).", "#222"),
             ("✔ LED lights 3 s  → path is GOOD → problem is the buzzer (see TEST 1 b).", "#2e7d32"),
             ("✘ LED stays dark → path is BROKEN: check the j13 jumper really ends in f2 (column 2,", "#c62828"),
             ("     bottom half), j5 → − rail, and bb1 right − → bb3 − rail.", "#c62828"),
             ("3.  Put the LED back on breadboard 1: long leg g25, short leg g28.", "#222")]
    for k, (t, col) in enumerate(lines):
        s.text(815, 626 + k * 27, t, size=12.5, fill=col, weight="bold" if t[0] in "✔✘" else "normal")
    return s


if __name__ == "__main__":
    s = build()
    svg = os.path.join(HERE, "buzzer_test.svg")
    png = os.path.join(HERE, "buzzer_test.png")
    s.save(svg)
    render_png(svg, png, s.w, s.h)
    print("wrote", png)
