# Architecture

## Overview

![System overview: inside the ESP32-C3, touch logic drives the RGB LED and three services: the Wi-Fi setup portal (used by a phone browser for first setup), the MQTT client (TLS to EMQX Cloud) and the BLE peripheral (read by the app nearby). The app talks to EMQX over secure WebSockets and is served by GitHub Pages, which also serves firmware updates to the plant.](images/architecture.svg)

- **The plant is the source of truth.** It reports; nothing in the cloud or app can change its colour.
- **Cloud path:** works from anywhere. Plant ⇄ broker over MQTT/TLS, app ⇄ broker over MQTT on secure WebSockets.
- **Bluetooth path:** works without internet when the phone is nearby. Read-only.
- **The plant sleeps most of the time** (deep sleep, radios off). It only connects while awake, i.e. for about
  2 minutes after a touch. Retained messages let the app show the last known state while it sleeps.

## Lifecycle on the plant

1. **Power on** (switch): start on red. No Wi-Fi saved → open the setup portal. Otherwise join Wi-Fi in the
   background; if that fails for 30 s, open the setup portal.
2. **Wake from sleep** (touch): restore the last colour, start Wi-Fi + MQTT + BLE in the background. Touch handling
   never waits for the network.
3. **Each touch:** next colour; publish `touch` and the new `state`; notify BLE.
4. **Sleep** (2 min after the last touch is released; holding never switches it off): publish `status = asleep`
   and `state.on = false`, stop BLE, fade out, deep sleep with wake-on-touch on GPIO3. If a firmware update
   has been downloaded, restart into it instead (see below).
5. **Lost power / out of range:** the broker publishes the last will, `status = offline`.

## Firmware updates (OTA)

![Update flow: on the way to sleep (light off, Bluetooth and cloud closed) the plant fetches the manifest; if the version is newer, not known-bad and the battery is at least 3.6 V it downloads it, otherwise it sleeps as usual. Then it restarts into the update with the light off; if it reaches the cloud within 30 s it confirms and reports the new version, otherwise the bootloader rolls back at the next wake and the version is marked bad.](images/ota-flow.svg)

- **When:** once per wake, on the way to sleep. HTTPS needs about 40 KB of RAM, which is only free after
  Bluetooth and the MQTT/TLS link are closed (awake with both running, about 19 KB is left). A check takes a
  second or two; a download about 45 s, with the light already off.
- **Hosting:** the Pages workflow compiles `firmware/plant_buddy` with the pinned core and publishes
  `firmware/plant_buddy-<version>.bin` and `firmware/manifest.json`:

  ```json
  {"version":"1.4.1","url":"https://ratheesk.github.io/plant-buddy/firmware/plant_buddy-1.4.1.bin","size":1679337,"sha256":"…"}
  ```

  To release, bump `FW_VERSION` in `plant_buddy.ino` and push to `main`. Plants compare versions numerically
  (`major.minor.patch`) and only install newer ones.
- **No secrets in the binary:** it is built from `secrets.example.h` (no password). Each plant keeps its cloud
  login in NVS (`mq_host`, `mq_user`, `mq_pass`), saved from `secrets.h` the first time it is flashed over USB.
- **Integrity:** downloads only over HTTPS (certificate bundle) and only from the `…/plant-buddy/firmware/` URL
  prefix. The ESP-IDF OTA code checks the image (header, chip, appended SHA-256) before it can boot.
  Images are not signed, so the GitHub account is the trust anchor.
- **Rollback:** the bootloader has rollback enabled. The firmware defers confirmation (`verifyRollbackLater()`),
  and only confirms after the first start reaches the broker. A crash or no connectivity leaves it unconfirmed, so
  the next boot returns to the previous slot.
- **Partition layout:** Minimal SPIFFS: two 1.9 MB app slots. The firmware is about 1.7 MB.

## Identity and pairing

| Value | Format | Where it comes from | Secret? |
|---|---|---|---|
| Device ID | `PB-` + 6 hex, e.g. `PB-E50284` | Last 3 bytes of the Wi-Fi MAC | No |
| Pairing key | 8 chars from `abcdefghjkmnpqrstuvwxyz23456789` | Random on first boot, stored in flash | **Yes** |
| BLE name | `PlantBuddy-` + the same 6 hex | Device ID | No |
| Hotspot name | `PlantBuddy-` + the same 6 hex | Device ID | No |

The setup page shows the ID and key and a pairing link: `https://…/plant-buddy/#add=PB-XXXXXX&key=xxxxxxxx`.
The link only **fills in** the app's Add form; nothing is saved until the user taps **Add plant**, and the app
warns before replacing the key of a plant it already has.

## MQTT

Broker: EMQX Cloud Serverless. TLS only. Plant client ID = device ID.

All topics live under **`plantbuddy/<DEVICE_ID>-<PAIRING_KEY>/`**:

| Topic | Retained | QoS | Payload | When |
|---|---|---|---|---|
| `…/state` | yes | 1 | JSON, below | Wake, every touch, before sleep |
| `…/touch` | no | 0 | `{"index":2,"rgb":[255,180,0]}` | Every quick touch (colour change) |
| `…/cuddle` | no | 0 | `{"seq":3}` | The plant is held: 1.5 s into the hold, then every 6 s while held (1.4.3+). Apps make Buddy giggle; older apps ignore it |
| `…/status` | yes | 1 | `online` · `asleep` · `offline` | Connect · before sleep · last will |

`state` payload:

```json
{"on":true,"index":1,"rgb":[255,70,0],"batt_mv":3920,"fw":"1.4.2","name":"Kitchen basil",
 "ble_adv_ms":310,"ble_ms":2950,"wifi_ms":2100,"online_ms":4200}
```

| Field | Meaning |
|---|---|
| `on` | Light on (false just before sleeping) |
| `index` | Colour index 0–9 into the palette (red, orange, yellow, green, mint, sky blue, blue, purple, pink, white) |
| `rgb` | The colour actually shown |
| `batt_mv` | Battery voltage in mV (below 2500 = no divider / on USB) |
| `fw` | Firmware version |
| `name` | Plant name from setup |
| `ble_adv_ms`, `ble_ms`, `wifi_ms`, `online_ms` | Diagnostics: ms after waking until Bluetooth advertising starts, the first phone links over Bluetooth, Wi-Fi is joined, and the broker is reached. 0 = not (yet) on this wake |

Keep-alive is 30 s, so a plant that loses power shows **Offline** within about 45 s.

The app subscribes to `plantbuddy/<ID>-<KEY>/+` for each added plant and validates every field before using it
(unknown or malformed messages are ignored). Messages delivered as *retained* update the screen but are not
counted as "live".

## Bluetooth LE

Advertised name `PlantBuddy-XXXXXX`. Up to 3 phones at once; the plant keeps advertising while connected.

Service `8e7a0001-6c1d-4f3b-9a5e-706c62756479`:

| Characteristic | UUID | Properties | Value |
|---|---|---|---|
| State | `8e7a0002-6c1d-4f3b-9a5e-706c62756479` | read, notify | 9 bytes: `on, index, r, g, b, batt_mv lo, batt_mv hi, touch counter, cuddle counter` (the cuddle counter was added in 1.4.3; apps must accept 8 or more bytes) |
| ID | `8e7a0003-6c1d-4f3b-9a5e-706c62756479` | read | ASCII device ID, e.g. `PB-E50284` |

The app checks the ID characteristic matches the plant you opened, then subscribes to State. A change in the
touch counter means a touch (so a touch on the same colour is still noticed). Values are kept under 20 bytes so
they fit in one packet: ESP32 Arduino core 4.0.0 mixes up long reads between characteristics.

## Wi-Fi setup portal

Soft-AP `PlantBuddy-XXXXXX` (open), DNS answers every name with `192.168.4.1` so phones open the page as a
captive portal. Routes: `/` (form, with a network scan), `/save` (try the network for up to 20 s),
`/status` (polled by the page for the result). User input is HTML-escaped before it goes into the page.
Transmit power is lowered to 8.5 dBm because many SuperMini boards have a poorly matched antenna.

## App

Static PWA (TypeScript, Vite, `mqtt.js`, `vite-plugin-pwa`). Hash routes: `#/` list, `#/plant/<ID>` buddy screen,
`#/add`, `#/settings`. The buddy screen is mounted once and updated in place so the canvas animation keeps running
while messages arrive. Details: [app.md](app.md).

## Security model

| Threat | Mitigation |
|---|---|
| Someone controls a plant remotely | Impossible: plants never act on received messages |
| Someone fakes a plant's colour or status | App login is denied publish on `plantbuddy/#` |
| A stranger finds a plant's topics | Topics include the 8-char random pairing key; the device ID alone isn't enough |
| App password extracted from the public site | It isn't there; each phone types it in |
| Injected HTML through a plant name or Wi-Fi name | Escaped on the setup page; validated/escaped in the app |
| A malicious pairing link | Only fills in the form; adding needs a tap, replacing a key shows a warning |
| Secrets in the repo | `secrets.h` is git-ignored; only `secrets.example.h` is committed |
| Secrets in the public firmware file | OTA builds contain no password; plants keep theirs in flash |
| A tampered or broken update | HTTPS from a fixed URL prefix, image validation, and automatic rollback if the new firmware can't start and reach the cloud |

**Known limitation:** every phone shares one app login, which may subscribe to `plantbuddy/#`. Someone holding the
app password and an MQTT tool can read every plant on that broker. Share it only with trusted people. Per-device
logins would close this and are a possible future improvement.

## Possible next steps

- Per-plant broker credentials.
