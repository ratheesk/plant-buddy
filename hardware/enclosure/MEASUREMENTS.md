# Plant Buddy enclosure: draft measurements

These were estimated from the two build photos (2026-12-07), not measured.
Method: the perfboard is printed "40×60MM" and has a 2.54 mm hole grid. Its four
corners in the top-down photo give a perspective correction (homography), and
every point was then mapped onto the board in mm. Check: the four LED legs come
out 7.0 mm apart and should be 7.6 mm (3 × 2.54), so expect **±1–2 mm**.
Points that sit high above the board (the ESP top, the switch lever) have extra
parallax error. Their values were corrected by hand.

Board coordinates: **x from the LEFT edge (switch side), y from the FRONT edge (ESP USB side)**, z = height above the board's top surface.

| Item | SCAD variable | Draft value | Source | Confidence |
|---|---|---|---|---|
| Perfboard | `pb` | 40 × 60 × 1.6 | printed on the board | high |
| Corner mount holes, inset from edges | `pb_hole_inset` | 2.2 | photo (2.0–2.9) | medium |
| Corner mount hole Ø | `pb_hole_d` | 2.0 | typical for these boards | medium |
| ESP32 USB-C centre, x | `usb_xy[0]` | 17 | photo (16.0); LED is on the same line (17.5) | medium |
| ESP32 USB-C face, y | `usb_xy[1]` | 3 | photo (4.0 with parallax) | medium |
| ESP32 USB-C centre height | `usb_z` | 12.6 | female header 8.5 + pin spacer 2.5 + PCB 1.0 + half port 1.6 | medium |
| Slide switch lever, y | `sw_y` | 37 | photo (body 35.8, lever 41.8 with parallax) | medium |
| Slide switch lever height | `sw_z` | 4.5 | photo 2 | **low** |
| Switch lever length past the body / width / height | `sw_lever` | 4 × 2 × 2 | SS12D00 typical | medium |
| Switch lever throw (end to end) | `sw_travel` | 3 | SS12D00 typical | medium |
| Switch body overhang past the board edge | `sw_body_over` | 0.5 | photo | low |
| TTP223 centre | `touch_xy` | 31, 42 | photo (x 25–37, y 35–49) | medium |
| Vase bottom diameter | `pot_d_bot` | 68 | measured by user | high |
| Vase 8 mm up | `pot_circ` → `pot_d` | 215 circumference → Ø68.4 | measured by user | high |
| Touch wire hole (round base) | `wire_r`, `wire_a` | r ≈38.5, 95° | 1 mm from the glass, between TP4056 and battery holder | n/a |
| 18650 holder W × L × H (with cell) | `holder` | 21.5 × 77 × 20 | photo + typical 1×18650 holder | medium |
| TP4056 Type-C (HW-373) | `tp` | 28 × 21 × 1.6 | measured by user (~) | high |
| LED top above the perfboard | `led_h` | 30 | measured by user (~) | high |
| Floor to perfboard underside (solder + wires) | `standoff_h` | 5 | required by user | high |

## Current design: round pot base (`plant_buddy_base.scad`)

* Ø130 × 51 mm tall. The interior height follows the LED: board on 5 mm standoffs + 1.6 board + 30 mm LED + 1.5 mm gap = 38.1 mm (`IH`). The Ø68.4 mm vase (21.5 cm round) sits in a tray 8 mm deep (`rim_h`). The pocket tapers to follow the glass, from Ø70 at the bottom to Ø70.4 at the top (1 mm clearance all round).
* A flat side sits just outside the vase, with a 2 mm tray wall between them. The perfboard's switch edge is against it, so the **slide switch lever pokes straight out through a slot** (about 2 mm proud, labelled POWER). No slider or extra parts.
* The TP4056 (28 × 21) sits beside the perfboard on the same flat. Its USB-C comes out under "CHARGE".
* Because the board is against the flat, the LED is about 17 mm from the vase centre. That is still well inside the 34 mm vase radius.
* 12 pillars carry the top plate. The area in front of the ESP32 USB-C is kept clear so a cable can be plugged in with the top off.
* **Twist lock (no screws, no glue):** 4 pillars in the ring around the vase have mushroom heads. The top has hidden keyhole slots on its underside. Put the top on turned about 12° clockwise (seen from above) so the heads drop into the wide holes, then twist it anticlockwise until the **flat sides line up**: the heads slide under a 45° ledge and the top can't lift off. Twist back to open. See `renders/lock_section.png` and `renders/round_top_underside.png`.
* The touch wire comes up through a Ø3.5 hole about 1 mm from the glass, at the back between the TP4056 and the battery holder.
* LED light window under the vase, straight above the LED: Ø8 on top, flaring to Ø16 underneath, with a recess for `round_window.stl` (1 mm clear disc).
* Print `round_base.stl` in white/natural PLA so the wall glows, and `round_top.stl` in any colour. Both print upright with no supports.

## What to measure with calipers before printing (in order of risk)

1. **Switch lever**: its height above the board (`sw_z`), its y position (`sw_y`), how far it sticks out past the switch body (`sw_lever`), its throw (`sw_travel`), and how far the switch body overhangs the board edge (`sw_body_over`). The lever has to line up with the slot and stick out through a 2 mm wall.
2. **ESP32 USB-C centre height above the board** (`usb_z`). This depends on your header heights.
3. **Battery holder** outer W × L, and the height of the cell top above the table (`holder`).
4. **Perfboard corner-hole inset** (`pb_hole_inset`). The standoff pins are made 0.5 mm undersize so they still fit if this is off by about ±0.4 mm.
5. **TP4056 board**: 28 × 21 now measured. Still check the USB-C port centre height above the board's bottom face. The model assumes 1.6 + 1.6 = 3.2 mm.
6. LED top height above the board (`led_h`, measured ~30 mm). The interior height follows it automatically, with 1.5 mm to spare (`led_gap`). If the LED is taller, change `led_h` and re-export both parts. The window flare covers a few mm of position error.

Change the numbers at the top of `plant_buddy_base.scad`, then re-export:

```
"C:\Program Files (x86)\OpenSCAD\openscad.com" -o stl/round_base.stl -D "part=\"base\"" plant_buddy_base.scad
"C:\Program Files (x86)\OpenSCAD\openscad.com" -o stl/round_top.stl  -D "part=\"top\""  plant_buddy_base.scad
"C:\Program Files (x86)\OpenSCAD\openscad.com" -o stl/round_window.stl -D "part=\"window\"" plant_buddy_base.scad
```
