# Enclosure (OpenSCAD)

The base is a parametric model written in **[OpenSCAD](https://openscad.org/)**, the free "programmer's CAD":
the shape is described in a text file, and every dimension is a variable you can change and re-export.
Ready-to-print STLs are included, so you only need OpenSCAD if your parts or vase differ.

<p align="center">
  <img src="renders/round_assembly.png" width="300" alt="Assembled base with the vase">
  <img src="renders/round_layout_top.png" width="300" alt="Parts layout inside the base">
</p>

## Files

| File | What |
|---|---|
| `plant_buddy_base.scad` | The model. All dimensions are variables at the top of the file. |
| `stl/round_base.stl` | Base, ready to print |
| `stl/round_top.stl` | Top plate with the twist lock |
| `stl/round_window.stl` | 1 mm clear disc for the light window |
| `renders/` | Preview images (assembly, layout, lock section, top underside) |
| `drawings/views.scad`, `drawings/make_pdf.py` | Build the 1:1 A4 drawing from 2D views of the model |
| `drawings/plant_buddy_A4_1to1.pdf` | That drawing: print at 100 % and hold your parts against it |
| `MEASUREMENTS.md` | Where every dimension came from, and what to measure first |

## Install OpenSCAD

Download from **https://openscad.org/downloads.html** (version 2021.01 or newer; the 2024+ development snapshots
render much faster).

- Windows: installer, or `winget install OpenSCAD.OpenSCAD`
- macOS: `brew install --cask openscad`
- Linux: `sudo apt install openscad` (or the AppImage from the site)

## View and customise the model

1. Open `plant_buddy_base.scad` in OpenSCAD. It shows the **assembly**: base, top, vase outline and see-through
   "ghost" components (perfboard, battery holder, TP4056) so you can check the fit.
2. Press **F5** to preview after each change. Use **View → Show Edges / Axes** and the mouse to orbit.
3. Pick what to show with the `part` variable on line 33:

   | `part` | Shows |
   |---|---|
   | `"assembly"` | Everything plus vase and ghost components (default) |
   | `"layout"` | Base and ghost components without the top |
   | `"base"` | The base only, ready to export |
   | `"top"` | The top plate only |
   | `"window"` | The window disc only |

   Or use **Window → Customizer** to change `part` and the numbers without editing text.
4. Change dimensions at the top of the file. The ones you are most likely to adjust:

   | Variable | Default | What |
   |---|---|---|
   | `pot_d_bot`, `pot_circ` | 68, 215 | Your vase: diameter at the bottom, and circumference 8 mm up (mm) |
   | `pot_clear` | 1.0 | Gap around the vase in the tray |
   | `led_h` | 30 | LED tip height above the perfboard |
   | `sw_y`, `sw_z`, `sw_lever`, `sw_travel` | 37, 4.5, … | Slide switch position and lever size (lines up with the POWER slot) |
   | `usb_xy`, `tp_usb` | … | ESP32 and TP4056 USB-C positions |
   | `holder` | 21.5 × 77 × 20 | Battery holder outer size with the cell in |
   | `tp` | 28 × 21 × 1.6 | TP4056 board size |
   | `standoff_h` | 5 | Room under the perfboard for solder joints |
   | `lock_twist`, `lock_clear` | 12°, 0.3 | Twist-lock angle and fit (raise `lock_clear` if the top is too tight) |

   Everything else (interior height, pillars, slots, window) is derived from these. See
   [MEASUREMENTS.md](MEASUREMENTS.md) for what to measure with calipers, in order of risk.

## Export STLs

In the app: set `part`, press **F6** (full render), then **File → Export → Export as STL**.

From the command line (run in this folder; on Windows use `openscad.com`, e.g.
`"C:\Program Files\OpenSCAD\openscad.com"` or `"C:\Program Files (x86)\OpenSCAD\openscad.com"`):

```sh
openscad -o stl/round_base.stl   -D 'part="base"'   plant_buddy_base.scad
openscad -o stl/round_top.stl    -D 'part="top"'    plant_buddy_base.scad
openscad -o stl/round_window.stl -D 'part="window"' plant_buddy_base.scad
```

Preview images:

```sh
openscad -o renders/round_assembly.png -D 'part="assembly"' --imgsize=1000,1000 --viewall --autocenter plant_buddy_base.scad
```

## Rebuild the 1:1 drawing

`drawings/views.scad` slices the model into 2D views; `make_pdf.py` lays them out on an A4 page at true scale.

```sh
cd drawings
mkdir -p svg
for v in top_sil top_rim front_sil front_cut front_ghost side_sil side_cut side_ghost \
         floor_cut floor_ghost under_sil under_cut under_cav; do
  openscad -o svg/$v.svg -D "view=\"$v\"" views.scad
done
pip install reportlab
python make_pdf.py svg plant_buddy_A4_1to1.pdf
```

`make_pdf.py` repeats a few key dimensions from the model in its `P = dict(...)` line; update them if you change
the size of the base.

## Printing

| Part | Material | Notes |
|---|---|---|
| Base | **White or natural PLA/PETG** | The LED glow shows through the wall |
| Top | Any colour | Prints flat side down |
| Window | Clear PETG or natural PLA | 1 mm, press into the recess under the light window |

All parts print upright with **no supports**. 0.2 mm layers, 3 walls, 15–20 % infill is plenty.
Assembly steps are in the [build guide](../../docs/build-guide.md#assembly).
