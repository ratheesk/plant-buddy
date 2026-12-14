# Contributing to Plant Buddy

Thanks for helping! Bug reports, build photos, fixes and ideas are all welcome.

## Before you start

- **Questions and ideas:** open an issue with the *Feature request* template.
- **Bugs:** use the *Bug report* template and include the firmware version (shown in the app's
  **Plant info**) and, if you can, the serial log (`arduino-cli monitor -p <port> -c baudrate=115200`).
- **Security problems:** don't open a public issue, see [SECURITY.md](SECURITY.md).

## Project layout

| Folder | What | Guide |
|---|---|---|
| `firmware/` | ESP32-C3 Arduino sketch | [docs/firmware.md](docs/firmware.md) |
| `app/` | Web app (TypeScript, Vite, PWA) | [docs/app.md](docs/app.md) |
| `hardware/` | Schematic and OpenSCAD enclosure | [hardware/README.md](hardware/README.md) |
| `docs/` | Build, user and architecture guides | [docs/README.md](docs/README.md) |

## Making a change

1. Fork the repo and create a branch from `main`.
2. **Firmware:** build with Arduino core **esp32 4.0.0**, board *ESP32C3 Dev Module*, *USB CDC On Boot:
   Enabled*, *Partition Scheme: Minimal SPIFFS*. Test it on a real plant over USB.
   Never commit `secrets.h`; `secrets.example.h` must keep an empty `MQTT_PASS` (the build checks this).
3. **App:** `cd app && npm ci && npm run build` must pass (it type-checks too). Try it with `npm run dev`.
4. **Docs:** update the guide that describes what you changed, and add a line to
   [CHANGELOG.md](CHANGELOG.md) under *Unreleased*.
5. Open a pull request and fill in the template.

Keep pull requests small and focused; one change per PR is easiest to review.

## Releasing firmware (maintainers)

1. Bump `FW_VERSION` in `firmware/plant_buddy/plant_buddy.ino` and move the *Unreleased* notes in
   `CHANGELOG.md` under the new version.
2. Push to `main`. The Pages workflow builds the firmware and publishes it; plants update themselves.
3. Tag the commit `v<version>` and create a GitHub release with the changelog notes and the `.bin`
   from `https://ratheesk.github.io/plant-buddy/firmware/` (check its SHA-256 against `manifest.json`).

## Code of conduct

Be kind. This project follows the [Code of Conduct](CODE_OF_CONDUCT.md).
