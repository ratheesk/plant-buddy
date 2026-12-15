# Changelog

Firmware versions follow [Semantic Versioning](https://semver.org/); the format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Each version is a
[GitHub release](https://github.com/ratheesk/plant-buddy/releases) with the firmware attached.
The web app is deployed continuously and is not versioned here.

## [Unreleased]

### Added
- **Guest pass (app):** a QR code (for exhibitions) opens the app on one plant for 3 minutes with no
  password or setup, then asks the visitor to scan again. It uses a watch-only `plantbuddy-guest` cloud login. Cloud
  errors (including a used-up free quota) are never shown to guests; they get the usual screen with Bluetooth.

## [1.4.3] - 2026-12-15

### Changed
- **Holding the plant is a cuddle:** Buddy giggles in the app as soon as the hold passes 1.5 s, and
  again every 6 s while it's held. Letting go after a hold no longer changes the colour; only quick
  taps do.
- The app reacts only to the real plant: tapping Buddy on the screen shows a hint instead.

### Added
- `cuddle` cloud message and a 9th Bluetooth state byte (cuddle counter). Both are additions that
  older apps ignore.
- Four giggly voice lines for cuddles.

## [1.4.2] - 2026-12-15

### Fixed
- Waking up took long, over Bluetooth and the cloud, especially when the plant was held: it only
  started Bluetooth and Wi-Fi after the waking touch was let go. The radios now start the moment it
  wakes; the waking touch still doesn't change the colour.
- While the plant was held, it couldn't tell the cloud it was online until it was let go.
- The app now retries a Bluetooth link every second instead of every 5 seconds after the plant sleeps.

### Added
- The `state` message reports wake-up timings in milliseconds after waking, for diagnosing slow
  wake-ups: `ble_adv_ms` (Bluetooth advertising), `ble_ms` (first phone linked over Bluetooth),
  `wifi_ms` (Wi-Fi joined) and `online_ms` (broker reached). 0 means not yet.

## [1.4.1] - 2026-12-14

### Fixed
- Over-the-air updates never started on 1.4.0: with Bluetooth and the cloud link running, only about
  19 KB of RAM was free and the HTTPS request could not connect. The update check now runs on the way
  to sleep, after both are closed (about 129 KB free). The light is already off, so nothing changes
  for the user; a download takes about 45 s.

> Plants on 1.4.0 can't fetch this release by themselves. Flash them once over USB
> ([firmware guide](docs/firmware.md)); after that they update on their own.

## [1.4.0] - 2026-12-14

### Added
- Over-the-air firmware updates from GitHub Pages, installed at sleep, with automatic rollback if the new
  firmware can't reach the cloud within 30 s. A version that fails once is never retried.
- The cloud login is stored on the plant (saved from `secrets.h` on a USB flash), so published firmware
  files contain no secrets.

### Changed
- Holding the plant (a cuddle) no longer switches the lamp off. It sleeps 2 minutes after it is let go.
- Long presses don't count towards the 5-tap Wi-Fi setup gesture.

### Removed
- The 3-second hold to switch off. Use the power switch, or let it sleep.

## [1.3.0] - 2026-12-14

First public release.

### Added
- Touch the plant to step through 10 colours; deep sleep after 2 minutes; low-battery warning.
- Wi-Fi setup from a phone through the plant's own hotspot and setup page.
- Live state in the app through EMQX Cloud (MQTT over TLS), or over Bluetooth LE when nearby.
- Per-plant device ID and pairing key, with QR pairing in the app.

[Unreleased]: https://github.com/ratheesk/plant-buddy/compare/v1.4.3...HEAD
[1.4.3]: https://github.com/ratheesk/plant-buddy/releases/tag/v1.4.3
[1.4.2]: https://github.com/ratheesk/plant-buddy/releases/tag/v1.4.2
[1.4.1]: https://github.com/ratheesk/plant-buddy/releases/tag/v1.4.1
[1.4.0]: https://github.com/ratheesk/plant-buddy/compare/db049b9...079b59e
[1.3.0]: https://github.com/ratheesk/plant-buddy/tree/db049b9
