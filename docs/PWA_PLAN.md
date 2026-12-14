# Plant Buddy PWA: plan

Goal: a phone app (PWA) that pairs with a Plant Buddy by its device ID and shows the light colour live. When someone touches the plant, the colour in the app changes at the same moment. It works from anywhere over the internet, on Android and iPhone. The ESP32 gets its Wi-Fi details from a setup page, and its firmware can be updated over Wi-Fi (OTA).

No hardware changes. Everything below is firmware and software only.

## How it fits together

```
 Plant Buddy (ESP32-C3)              cloud                         phone
 ┌───────────────────────┐   MQTT over TLS   ┌──────────────┐  MQTT over WSS  ┌──────────────┐
 │ touch → next colour   │ ────────────────► │ MQTT broker  │ ──────────────► │ PWA          │
 │ publishes state       │ ◄──────────────── │ (EMQX        │ ◄────────────── │ (GitHub      │
 │ Wi-Fi setup portal    │   commands / OTA  │  Serverless) │                 │  Pages)      │
 └───────────────────────┘                   └──────────────┘                 └──────────────┘
          ▲ firmware .bin over HTTPS (OTA) from GitHub Releases
```

* The **broker** passes messages between the device and the app, so neither needs to know the other's IP. It runs on **EMQX Cloud Serverless** (deployment `qc1ec631`, Asia-Pacific): free quota of 1 million session-minutes and 1 GB a month, spend limit $0, TLS on 8883 and secure WebSockets on 8084. Address: `qc1ec631.ala.asia-southeast1.emqxsl.com`.
* The **PWA** is a static site served over HTTPS (GitHub Pages or Netlify), which iPhone and Android both need before they can install it. It uses `mqtt.js` over secure WebSockets.

## 1. Device identity

* **Device ID** comes from the ESP32's MAC, for example `PB-61A2F3`. It never changes.
* **Pairing key**: 8 random characters made once on first boot and stored in flash (NVS). Anyone who knows the ID but not the key can't watch the plant.
* MQTT topics use both: `plantbuddy/PB-61A2F3-k7x9q2mw/...`.
* At the end of Wi-Fi setup, the setup page shows a link and QR code such as `https://<app>/#add=PB-61A2F3&key=k7x9q2mw`. Opening it on a phone adds the plant to the app. The ID and key can also be typed in by hand.

## 2. Wi-Fi setup interface (captive portal)

There are no spare buttons, so setup works like a smart plug:

1. **Setup mode starts when:**
   * there is no saved Wi-Fi yet (first power-on), or
   * the saved network can't be reached for 30 s after the power switch is turned on, or
   * you **tap the plant 5 times quickly** (within 3 s). This is new: today a tap only changes colour, and a 3 s hold turns it off. Both of those stay the same.
2. **The light shows setup mode** with a slow blue breathing pulse.
3. **The ESP32 opens its own Wi-Fi hotspot** called `PlantBuddy-61A2F3`, without a password or with one printed on a sticker.
4. **Connect your phone to it.** The setup page pops up by itself (captive portal, same as hotel Wi-Fi). It shows:
   * the list of nearby Wi-Fi networks (2.4 GHz only, the ESP32-C3 can't use 5 GHz), with a password box,
   * a name for the plant (for example "Kitchen basil"),
   * a **Save & connect** button.
5. **The ESP32 tries the network.**
   * On success the page shows the pairing link/QR from step 1, the light flashes green, and the hotspot closes.
   * On failure the page says "wrong password or network out of range" and stays open. The light flashes red.
6. **Setup times out after 5 minutes** and the device goes back to sleep to save the battery.

Library: **WiFiManager** (tzapu, supports the ESP32-C3) gives the hotspot, network scan, captive portal and custom fields (plant name). The success page with the pairing QR is a custom page added to it.

Later option, Android/desktop Chrome only: Wi-Fi setup straight from the PWA over Bluetooth (Improv Wi-Fi protocol). This doesn't work on iPhone, so the captive portal stays the main method.

## 3. Firmware changes (`firmware/plant_buddy_wifi/`, new sketch)

The current `plant_buddy.ino` stays as a working fallback.

* **The touch still changes the colour straight away**, even with no Wi-Fi. The network never delays the light.
* **On wake:** the light turns on, Wi-Fi connects in the background (about 1–3 s), then the device publishes its state.
* **MQTT messages:**

  | Topic (under `plantbuddy/<id>-<key>/`) | Retained | Content |
  |---|---|---|
  | `state` | yes | `{"on":true,"index":1,"rgb":[255,70,0],"batt_mv":3920,"fw":"1.1.0","name":"Kitchen basil"}` |
  | `touch` | no | `{"t":<ms>,"index":2}` for each touch, so the app can animate it |
  | `status` | yes | `online` / `asleep` / `offline` (the last one is set by the broker if the device drops out, via MQTT last will) |
  | `cmd` | no | from the app: `{"ota":"<url>"}` now; `{"index":3}` / `{"rgb":[…]}` later |

* **Before deep sleep** it publishes `"on":false` and `status = asleep`, then sleeps. Because these messages are retained, the app shows "asleep, last colour: orange" while the plant is off.
* **Libraries:** WiFiManager, PubSubClient (MQTT) with `WiFiClientSecure` (TLS), and ArduinoJson.
* **Partition scheme:** "Minimal SPIFFS (1.9 MB APP with OTA)". Wi-Fi + TLS + MQTT is about 1.1–1.3 MB, which is too close to the default 1.2 MB slots.

## 4. OTA firmware updates

Two methods:

1. **ArduinoOTA (for development):** while the plant is awake on your Wi-Fi, it shows up in the Arduino IDE as a network port (`plantbuddy-61a2f3`), password protected. Upload without the cable.
2. **From the app (for everyday use):**
   * A new firmware `.bin` is published as a GitHub Release, with a small `latest.json` (`{"version":"1.2.0","url":"…bin","sha256":"…"}`).
   * The PWA compares this with the `fw` value in the device state and shows **Update available**.
   * Tap update: the app sends `cmd {"ota":url}`, and the ESP32 downloads it over HTTPS, checks it, flashes it and restarts. Progress is published to `state`.
   * **Safety:** the update only runs if the battery is above 3.7 V. The light stays on, and touch is ignored while it updates. If the new firmware fails to connect after 3 boots, it rolls back to the previous one (ESP-IDF app rollback).

## 5. The PWA (`app/`)

* **Stack:** Vite + TypeScript, no framework (it's small), `mqtt.js`, plus a manifest and service worker so it installs to the home screen and opens offline (it shows the last known state).
* **Screens:**
  1. **My plants:** a list of paired plants, each with a live colour dot and online/asleep status.
  2. **Plant:** a large glowing circle in the current colour, which pulses on each touch event. Also shows battery %, last seen time, firmware version and the update button.
  3. **Add plant:** open the pairing link, scan the QR code, or type the ID and key.
* **Storage:** paired plants are saved in the phone's localStorage. No accounts in version 1.

## 6. Security (version 1 is good enough for a home project)

* The broker requires TLS. The device and app log in with credentials that can only use `plantbuddy/#`.
* The pairing key in the topic name stops anyone who only knows the device ID from reading it.
* Limitation: the app's broker login is inside the public PWA code, so a determined person could see other topics if they also guessed a key. If you share it beyond family, add a small backend (Cloudflare Worker) that hands out per-device broker logins.

## 7. Battery impact

* With the light on, Wi-Fi raises the current from about 30–60 mA to about 80–120 mA. The idle timeout (2 min) still puts it to sleep, so expect around half the current light-on time per charge.
* Asleep, it is the same as today: Wi-Fi is fully off in deep sleep, and the app shows the retained "asleep" state.

## Build order

| Phase | What | Done when |
|---|---|---|
| 1 | Device ID + key, WiFiManager setup portal, 5-tap setup gesture | the phone joins `PlantBuddy-xxxx`, saves Wi-Fi, and the page shows the pairing link |
| 2 | MQTT publish (`state`, `touch`, `status`) | touching the plant shows the new colour in MQTT Explorer on the PC |
| 3 | PWA: add plant + live colour screen, deployed to GitHub Pages | touch the plant → the phone's colour circle changes within about 1 s |
| 4 | ArduinoOTA, then OTA from the app via GitHub Releases | firmware updated with no cable, and rollback tested |
| 5 | Later: set the colour from the app, plant names, Bluetooth setup for Android | |

## Needed from you

* An MQTT username/password, added by you in the EMQX console (Access Control → Authentication). It goes in `secrets.h`, which git ignores.
* A GitHub repo for the PWA hosting and firmware releases. The project isn't a git repo yet.
