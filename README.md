# Plant Buddy 🌱💡

[![Latest release](https://img.shields.io/github/v/release/ratheesk/plant-buddy?label=firmware)](https://github.com/ratheesk/plant-buddy/releases/latest)
[![Deploy](https://github.com/ratheesk/plant-buddy/actions/workflows/pages.yml/badge.svg)](https://github.com/ratheesk/plant-buddy/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Open the app](https://img.shields.io/badge/app-open-2f7d4f.svg)](https://ratheesk.github.io/plant-buddy/)
![ESP32-C3](https://img.shields.io/badge/ESP32--C3-Arduino-00979D.svg)

**Touch your plant and the lamp under it changes colour. Your phone shows it live, as an animated little buddy.**

<p align="center">
  <img src="docs/images/plant-buddy-demo.gif" width="300" alt="Demo: each touch on the plant makes the buddy hop into a new outfit colour; a new look from the wardrobe; falling asleep and waking up">
</p>

Plant Buddy is a battery-powered lamp that sits under a glass vase. A thin wire runs from
a touch sensor to the plant, so the whole plant becomes the button. An ESP32-C3 lights
an RGB LED, reports every touch to the cloud over Wi-Fi (or straight to a nearby phone
over Bluetooth), and the Plant Buddy web app turns that into a character whose outfit
follows the lamp's colour and who falls asleep when the lamp does.

## Screenshots

<p align="center">
  <img src="docs/images/app-buddy-asleep.jpg" width="240" alt="The buddy asleep">
  <img src="docs/images/app-menu.jpg" width="240" alt="Game-style icon menu">
  <img src="docs/images/app-wardrobe.jpg" width="240" alt="Wardrobe with outfits and hairstyles">
</p>
<p align="center">
  <img src="hardware/enclosure/renders/round_assembly.png" width="300" alt="3D-printed base with the vase on top">
</p>

**App:** https://ratheesk.github.io/plant-buddy/ (install it from the browser as an app)

## Features

- **Touch the plant** to step through 10 colours; cuddle it as long as you like; it sleeps by itself 2 minutes after the last touch.
- **Runs on an 18650 cell** charged over USB-C, with a low-battery warning and deep sleep between uses.
- **Wi-Fi setup from your phone**: the plant opens its own hotspot with a setup page, no app or cable needed.
- **Live in the app from anywhere** through a free EMQX Cloud MQTT broker (TLS), or **over Bluetooth** when you are nearby with no internet.
- **Animated buddy**: the outfit takes the lamp's colour, hops when the plant is touched, curls up asleep when the lamp sleeps. Pick from 4 outfits, 6 hairstyles and 2 glow styles.
- **Installable web app (PWA)** that works offline and asks before updating itself.
- **Firmware updates over the air**: plants fetch new firmware from GitHub Pages and install it while asleep, with automatic rollback.
- **Printable enclosure** with a screwless twist lock: parametric [OpenSCAD](https://openscad.org/) model plus ready-to-print STLs.

## How it works

![A touch travels through the plant wire and TTP223 sensor to the ESP32-C3, which changes the RGB LED colour and updates the phone app via EMQX Cloud or nearby Bluetooth LE.](docs/images/how-it-works.svg)

Details: [docs/architecture.md](docs/architecture.md).

## Documentation

| I want to… | Read |
|---|---|
| Use a finished Plant Buddy and the app | [User guide](docs/user-guide.md) |
| Build one: parts, wiring, enclosure | [Build guide](docs/build-guide.md) |
| Change or re-export the 3D-printed base | [Enclosure guide (OpenSCAD)](hardware/enclosure/README.md) |
| Compile and flash the firmware | [Firmware](docs/firmware.md) |
| Run my own cloud broker | [Cloud setup](docs/cloud-setup.md) |
| Develop or deploy the app | [App](docs/app.md) |
| Understand the protocol and design | [Architecture](docs/architecture.md) |
| Fix a problem | [Troubleshooting](docs/troubleshooting.md) |

## Repository layout

```
app/                    Phone app: TypeScript + Vite PWA (deployed to GitHub Pages)
firmware/
  plant_buddy/          Main ESP32-C3 firmware (Arduino sketch)
  extras/               Older offline-only sketch and an LED/touch test sketch
  tools/                mqtt_watch.py: watch the plant's cloud messages
hardware/
  enclosure/            OpenSCAD model, STLs, renders, 1:1 drawing, measurements
  schematic/            Circuit document (PDF/HTML) and the script that draws it
docs/                   Guides (start at docs/README.md) and images
.github/workflows/      Firmware + app build, deploy to GitHub Pages
```

## Quick start

1. **Build the hardware**: [docs/build-guide.md](docs/build-guide.md).
2. **Set up a broker** (or use an existing one): [docs/cloud-setup.md](docs/cloud-setup.md).
3. **Flash the firmware**: copy `firmware/plant_buddy/secrets.example.h` to `secrets.h`, add the device password, upload. See [docs/firmware.md](docs/firmware.md).
4. **Switch it on** and join the `PlantBuddy-XXXXXX` hotspot to give it your Wi-Fi.
5. **Open the app**, enter the app password in Settings, and add the plant with its ID and pairing key.

## Releases

Firmware versions are listed in [CHANGELOG.md](CHANGELOG.md) and published as
[GitHub releases](https://github.com/ratheesk/plant-buddy/releases) with the `.bin` attached.
Plants on 1.4.1 or newer update themselves; older ones need one USB flash.

## Contributing

Issues and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md). Please report security problems privately ([SECURITY.md](SECURITY.md)).

## License

[MIT](LICENSE) © 2026 ratheesk
