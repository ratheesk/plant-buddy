# Hardware

| Folder | What |
|---|---|
| [`enclosure/`](enclosure/) | Round 3D-printed base. **[Enclosure guide](enclosure/README.md)**: install OpenSCAD, customise, export. Files: OpenSCAD source (`plant_buddy_base.scad`), ready-to-print STLs (`stl/`), renders, a 1:1 A4 drawing, and [MEASUREMENTS.md](enclosure/MEASUREMENTS.md) |
| [`schematic/`](schematic/) | [Plant-Buddy-Circuit.pdf](schematic/Plant-Buddy-Circuit.pdf): schematic, wiring table and pinout. Regenerate with `python hardware/schematic/build.py` (needs Chrome or Edge for the PDF). |

The enclosure drawing PDF is made from OpenSCAD 2D views with `enclosure/drawings/make_pdf.py` (needs `reportlab`).

Parts list, wiring, printing and assembly: [docs/build-guide.md](../docs/build-guide.md).

<p align="center"><img src="enclosure/renders/round_layout_top.png" width="360" alt="Layout of the parts inside the base"></p>
