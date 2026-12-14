# Build guide

This builds one Plant Buddy: the electronics on a 40 × 60 mm perfboard inside a 3D-printed
round base, with a glass vase (about Ø68 mm) standing on top over the LED.

The full schematic, wiring table and pinout are also in
[hardware/schematic/Plant-Buddy-Circuit.pdf](../hardware/schematic/Plant-Buddy-Circuit.pdf).

## 1. Parts

| Part | Qty | Notes |
|---|---|---|
| ESP32-C3 SuperMini | 1 | USB-C, with Bluetooth LE |
| TTP223 capacitive touch module | 1 | Leave jumpers A and B **open** (momentary, active-high) |
| TP4056 Type-C charger, **protected version** (6 pads: B+ B− OUT+ OUT−) | 1 | e.g. HW-373, 28 × 21 mm |
| 18650 Li-ion cell, 3.7 V ~2300 mAh, button top | 1 | |
| 1 × 18650 battery holder | 1 | |
| 5 mm RGB LED, **common anode**, diffused | 1 | |
| Resistor 150 Ω | 1 | LED red |
| Resistor 68 Ω | 2 | LED green, blue |
| Resistor 100 kΩ | 2 | Battery voltage divider |
| Mini slide switch SS12D00 | 1 | Main power |
| Perfboard 40 × 60 mm, female headers, hook-up wire, heat-shrink | — | |
| Thin copper wire | ~30 cm | Touch electrode to the plant |
| Glass vase, about Ø68 mm at the base | 1 | The base pocket fits Ø68–70 mm |
| PLA filament | ~80 g | White/natural for the base so it glows |

Tools: soldering iron, multimeter, 3D printer, a computer with USB-C.
Software: Arduino IDE (firmware), and [OpenSCAD](https://openscad.org/) only if you want to change the enclosure.

## 2. Power

```
 USB-C (charging)
      │
      ▼
 ┌──────────┐  B+ ───── red  ──┐
 │  TP4056  │                  18650 holder
 │ (DW01    │  B− ───── black ─┘
 │ protect) │
 └──────────┘
   OUT+  OUT−
    │      │
  slide    │
  switch   │
    │      │
    ▼      ▼
  "BAT+"  GND ── common ground for everything
    │
    ├──► ESP32-C3 "5V" pin ──► onboard regulator ──► "3V3" pin
    ├──► RGB LED common anode
    └──► 100k ─┬─ 100k ─► GND
               └──► GPIO0 (battery sense)

 ESP32-C3 "3V3" ──► TTP223 VCC
```

- **Power the TTP223 from 3V3, never from the battery.** Its output swings to its own supply,
  and 4.2 V from a full cell on that output would damage the ESP32 input.
- The cell (3.0–4.2 V) feeds the SuperMini's **5V pin**; its regulator makes 3.3 V. That works down
  to about 3.4 V, and the firmware stops at 3.3 V anyway.
- The **LED anode is on the battery line** (brighter than 3.3 V). The ESP32 pins sink the current; each colour stays under 20 mA.
- **Switch OFF before plugging USB into the ESP32** to upload firmware, or USB 5 V backfeeds into the battery line.
- Charge through the **TP4056's** USB-C, not the ESP32's.

## 3. Wiring

| From | To |
|---|---|
| TTP223 VCC | ESP32 3V3 |
| TTP223 GND | GND |
| TTP223 I/O | ESP32 **GPIO3** |
| TTP223 touch pad (back of the board) | Copper wire → wrapped round the plant stem or pushed into the soil |
| RGB LED common anode (longest leg) | BAT+ (after the switch) |
| RGB LED red | 150 Ω → **GPIO5** |
| RGB LED green | 68 Ω → **GPIO6** |
| RGB LED blue | 68 Ω → **GPIO7** |
| Divider middle (between the two 100 kΩ) | **GPIO0** |

LED leg order differs between sellers: check with the datasheet or a coin cell before soldering.

The touch input must stay on GPIO0–5, because only those pins can wake the ESP32-C3 from deep sleep.

## 4. Test before closing it up

1. Flash [`firmware/extras/led_touch_test`](../firmware/extras/led_touch_test/led_touch_test.ino) to check the LED colours and the touch input, or go straight to the main firmware ([firmware.md](firmware.md)).
2. Switch on: the LED should light red. Touch the plant wire: it should step to orange.
3. Measure the battery line; GPIO0 should read about half of it.

## 5. Enclosure

Files are in [`hardware/enclosure/`](../hardware/enclosure/):

| File | What |
|---|---|
| `stl/round_base.stl` | Base: Ø130 × 51 mm, vase pocket, standoffs, switch slot, USB-C cut-out. Print in **white/natural PLA** so the wall glows. |
| `stl/round_top.stl` | Top plate with the twist lock. Any colour. |
| `stl/round_window.stl` | 1 mm clear disc for the light window under the vase. Clear/natural PLA or PETG. |
| `plant_buddy_base.scad` | OpenSCAD source; all dimensions are variables at the top. See the [enclosure guide](../hardware/enclosure/README.md). |
| `MEASUREMENTS.md` | Where every dimension came from, and **what to measure with calipers before printing**. |
| `drawings/plant_buddy_A4_1to1.pdf` | 1:1 printable drawing to check parts against paper. |

All parts print upright with no supports (0.2 mm layers are fine).

The model is written in **OpenSCAD** (free, parametric). If your vase or parts differ (switch lever
height, USB-C height, battery holder, LED height), change the numbers at the top of
`plant_buddy_base.scad` and export new STLs. Installing OpenSCAD, the variables to change, exporting
and rebuilding the drawing are all covered in the
**[enclosure guide](../hardware/enclosure/README.md)**.

### Assembly

1. Press the window disc into the recess under the light window.
2. Fit the perfboard on the four standoffs with the slide switch edge against the flat side, so the lever pokes through the **POWER** slot.
3. Place the TP4056 beside it with its USB-C at the **CHARGE** opening, and the battery holder at the back.
4. Feed the touch wire up through the small hole next to the vase pocket.
5. **Twist lock (no screws):** put the top on turned about 12° clockwise so the four mushroom heads drop into the holes, then twist anticlockwise until the flat sides line up. Twist back to open.
6. Stand the vase in the pocket and wrap or push the touch wire to the plant.

![Section through the twist lock](../hardware/enclosure/renders/lock_section.png)

## 6. Flash and set up

Continue with [firmware.md](firmware.md), then the first-time setup in the [user guide](user-guide.md#first-time-wi-fi-setup).

## Optional: longer standby

The power LEDs on the TTP223 and the SuperMini draw a few mA while the lamp sleeps. Desoldering
both brings sleep current down to about 0.1 mA, which takes standby from about a month to several months.
