# Architecture

## Overview

```
 ┌───────────────── Plant Buddy (ESP32-C3) ─────────────────┐
 │ TTP223 touch ─► touch logic ─► RGB LED (PWM)             │
 │                    │                                     │
 │       ┌────────────┼──────────────┐                      │
 │       ▼            ▼              ▼                      │
 │  Setup portal   MQTT client     BLE peripheral           │
 │  (hotspot,      (TLS 8883)      (NimBLE, read/notify)    │
 │   192.168.4.1)                                           │
 └───────┬────────────┬──────────────┬──────────────────────┘
         │            │              │ Bluetooth LE (nearby)
   phone browser      ▼              ▼
   (first setup)  EMQX Cloud    ┌──────────────────────────┐
                  Serverless ──►│ Plant Buddy app (PWA)    │
                  (WSS 8084)    │ GitHub Pages, offline-   │
                                │ capable, installable     │
                                └──────────────────────────┘
```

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
4. **Sleep** (hold 3 s or 2 min idle): publish `status = asleep` and `state.on = false`, stop BLE, fade out,
   deep sleep with wake-on-touch on GPIO3.
5. **Lost power / out of range:** the broker publishes the last will, `status = offline`.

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
| `…/touch` | no | 0 | `{"index":2,"rgb":[255,180,0]}` | Every touch |
| `…/status` | yes | 1 | `online` · `asleep` · `offline` | Connect · before sleep · last will |

`state` payload:

```json
{"on":true,"index":1,"rgb":[255,70,0],"batt_mv":3920,"fw":"1.3.0","name":"Kitchen basil"}
```

| Field | Meaning |
|---|---|
| `on` | Light on (false just before sleeping) |
| `index` | Colour index 0–9 into the palette (red, orange, yellow, green, mint, sky blue, blue, purple, pink, white) |
| `rgb` | The colour actually shown |
| `batt_mv` | Battery voltage in mV (below 2500 = no divider / on USB) |
| `fw` | Firmware version |
| `name` | Plant name from setup |

Keep-alive is 30 s, so a plant that loses power shows **Offline** within about 45 s.

The app subscribes to `plantbuddy/<ID>-<KEY>/+` for each added plant and validates every field before using it
(unknown or malformed messages are ignored). Messages delivered as *retained* update the screen but are not
counted as "live".

## Bluetooth LE

Advertised name `PlantBuddy-XXXXXX`. Up to 3 phones at once; the plant keeps advertising while connected.

Service `8e7a0001-6c1d-4f3b-9a5e-706c62756479`:

| Characteristic | UUID | Properties | Value |
|---|---|---|---|
| State | `8e7a0002-6c1d-4f3b-9a5e-706c62756479` | read, notify | 8 bytes: `on, index, r, g, b, batt_mv lo, batt_mv hi, touch counter` |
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

**Known limitation:** every phone shares one app login, which may subscribe to `plantbuddy/#`. Someone holding the
app password and an MQTT tool can read every plant on that broker. Share it only with trusted people. Per-device
logins would close this and are a possible future improvement.

## Possible next steps

- Firmware updates over Wi-Fi (the Minimal SPIFFS partition layout already has two app slots for it).
- Per-plant broker credentials.
