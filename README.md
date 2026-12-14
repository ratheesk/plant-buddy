# Plant Buddy 🌱💡

Touch the plant and the light changes colour.

A wire from a TTP223 touch sensor goes to the plant, so the whole plant acts as the touch button.
An ESP32-C3 reads the touches and drives an RGB LED. It runs from an 18650 cell that charges over USB-C.

## Controls

| Touch | Result |
|---|---|
| Touch (shorter than 3 s) | Next colour, then it stays (red → orange → yellow → green → mint → sky → blue → purple → pink → white) |
| Hold 3 s | Off (deep sleep) |
| No touch for 2 min | Fades out and sleeps |
| Touch while asleep | Wakes up with the last colour |
| Battery low (< 3.3 V) | Blinks red 3× and sleeps. Charge it. |

## Parts

| Part | Qty | Notes |
|---|---|---|
| ESP32-C3 SuperMini | 1 | |
| TTP223 touch module | 1 | Leave jumpers A/B open (momentary, active-high) |
| TP4056 Type-C charger, **protected (6 pads: B+ B− OUT+ OUT−)** | 1 | |
| 18650 3.7 V 2300 mAh cell | 1 | |
| 1× 18650 holder | 1 | |
| 5 mm RGB LED, **common anode**, diffused | 1 | |
| Resistors: 150 Ω (red), 68 Ω ×2 (green, blue) | 3 | LED current limit |
| Resistors: 100 kΩ | 2 | Battery voltage divider |
| Mini slide switch (SS12D00) | 1 | Main power |
| Thin copper wire | ~30 cm | Plant electrode |
| Perfboard, header pins, hook-up wire, heat-shrink | — | |

## Power supply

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

Notes on the power side:

* **The TTP223 must run from the 3V3 pin, not from the battery.** Its output swings up to its own supply voltage, and a full cell (4.2 V) on that output would damage the ESP32 input.
* The battery (3.0–4.2 V) feeds the SuperMini's **5V pin**. The onboard LDO brings it down to 3.3 V. This works until the cell drops to about 3.4 V, and the firmware stops at 3.3 V anyway.
* **The RGB LED anode goes on the battery line**, which is brighter than the 3.3 V rail. The ESP32 pins *sink* the current, and each colour stays under 20 mA.
* **Turn the slide switch OFF before plugging USB into the ESP32** to upload code. Otherwise USB 5 V can backfeed into the battery line.
* To charge, plug USB-C into the **TP4056**, not the ESP32. Red light = charging, blue/green = full. The lamp can still be used while charging.
* At 1 A charge current the cell needs about 2.5 h to fill.

### Battery life (rough)

| State | Current |
|---|---|
| Light on (ESP32 at 80 MHz + LED) | ~30–60 mA |
| Asleep, **with** the power LEDs on the TTP223 and SuperMini | ~2–4 mA → flat in ~1 month just sitting there |
| Asleep, **with those two LEDs desoldered** | ~0.1 mA |

If you desolder the two small power LEDs and use it about 1 hour a day, expect roughly **1–2 months per charge**.

## Wiring

| From | To |
|---|---|
| TTP223 VCC | ESP32 3V3 |
| TTP223 GND | GND |
| TTP223 I/O | ESP32 GPIO3 |
| TTP223 touch pad (back of board) | Copper wire → wrap around plant stem, or push into the soil |
| RGB LED common anode (longest leg) | BAT+ (after the switch) |
| RGB LED red | 150 Ω → GPIO5 |
| RGB LED green | 68 Ω → GPIO6 |
| RGB LED blue | 68 Ω → GPIO7 |
| Battery divider middle | GPIO0 |

Check your LED's datasheet or test each leg with a coin cell. Leg order varies between sellers.

## Firmware

`firmware/plant_buddy/plant_buddy.ino` (Arduino IDE)

1. Arduino IDE → Boards Manager → install **esp32 by Espressif** (v3.x).
2. Board: **ESP32C3 Dev Module**. Set **USB CDC On Boot: Enabled**.
3. Open the sketch and upload. No extra libraries are needed.
4. If the board doesn't show up after it has been asleep: hold **BOOT**, plug in USB, release, then upload.

Using a common-cathode LED instead? Set `COMMON_ANODE = false`, wire the common leg to GND, and change the resistors to about 100 Ω / 33 Ω / 33 Ω. Blue and green will be dimmer at 3.3 V.

## Troubleshooting

* **Touch triggers by itself / doesn't trigger:** the TTP223 calibrates at power-on, so don't touch the plant while switching on. Try a shorter electrode wire, or move it from the stem to the soil (or the other way round).
* **Wakes up straight away:** the touch output is stuck HIGH. Check the TTP223 jumpers are both open.
* **One colour missing:** check that LED leg's wiring and resistor.
