# Firmware

The main firmware is the Arduino sketch [`firmware/plant_buddy/`](../firmware/plant_buddy/):

| File | What |
|---|---|
| `plant_buddy.ino` | Touch, colours, sleep, Wi-Fi setup portal, MQTT cloud client, Bluetooth LE, over-the-air updates |
| `setup_page.h` | HTML of the Wi-Fi setup page served from the plant's hotspot |
| `secrets.example.h` | Template for the broker address and device login |
| `secrets.h` | **Your copy, not in git.** Holds the device password. |

Other sketches in [`firmware/extras/`](../firmware/extras/):
- `plant_buddy_offline`: the original touch lamp without Wi-Fi or Bluetooth (same wiring).
- `led_touch_test`: checks the LED colours and the touch input.

## 1. Toolchain

- **Arduino IDE 2.x** (or `arduino-cli`).
- Boards Manager → **esp32 by Espressif Systems**, version **4.0.0 or newer** (the sketch uses the `BLE.h`
  library that arrived in core 4). No extra libraries: MQTT, TLS certificates, the web server and BLE are all in the core.

## 2. Board settings

| Setting | Value |
|---|---|
| Board | **ESP32C3 Dev Module** |
| USB CDC On Boot | **Enabled** (serial over the USB-C port) |
| Partition Scheme | **Minimal SPIFFS (1.9MB APP with OTA / 190KB SPIFFS)** |

The firmware is about 1.6 MB, too big for the default 1.2 MB app partition. Minimal SPIFFS gives two
1.9 MB app slots, which also leaves room for over-the-air updates later. The partition table can only be
changed over USB.

Command line equivalent:

```sh
arduino-cli compile --fqbn "esp32:esp32:esp32c3:CDCOnBoot=cdc,PartitionScheme=min_spiffs" firmware/plant_buddy
arduino-cli upload  --fqbn "esp32:esp32:esp32c3:CDCOnBoot=cdc,PartitionScheme=min_spiffs" -p COM7 firmware/plant_buddy
```

(Replace `COM7` with your port, e.g. `/dev/ttyACM0` on Linux.)

## 3. Secrets

```sh
cp firmware/plant_buddy/secrets.example.h firmware/plant_buddy/secrets.h
```

Edit `secrets.h`:

```c
#define MQTT_HOST "your-deployment.emqxsl.com"   // EMQX: Deployment → Overview
#define MQTT_PORT 8883                           // MQTT over TLS
#define MQTT_USER "plantbuddy-device"
#define MQTT_PASS "…"                            // the device password
```

`secrets.h` is in `.gitignore`. Never commit it. How to create the broker and these logins:
[cloud-setup.md](cloud-setup.md).

**The login is saved on the plant.** On start-up, a firmware built with a password in `secrets.h` copies the host,
user and password into the plant's flash (NVS). Firmware that arrives over the air is built *without* a password and
uses the saved one. So every plant needs **one USB flash with `secrets.h` filled in**; after that it updates itself.
To change the password later, flash once more over USB with the new one.

If no password was ever saved, the plant still works as a lamp, with the setup portal and Bluetooth, but stays off the cloud.

## 4. Upload

1. **Turn the plant's power switch OFF**, then plug USB-C into the ESP32.
2. Upload.
3. The USB port disappears while the chip is in deep sleep. If the port is missing, touch the plant to wake it,
   or hold **BOOT**, plug in USB, release, then upload.

Opening the serial monitor resets the chip. Logs are at 115200 baud.

## 5. Configuration

Constants at the top of `plant_buddy.ino`:

| Constant | Default | Meaning |
|---|---|---|
| `PIN_TOUCH`, `PIN_BATT`, `PIN_R/G/B` | 3, 0, 5/6/7 | Pins (touch must be GPIO0–5 for wake-up) |
| `COMMON_ANODE` | `true` | Set `false` for a common-cathode LED (common leg to GND, resistors ~100/33/33 Ω) |
| `BRIGHTNESS` | 255 | Overall LED brightness |
| `OFF_PRESS_MS` | 3000 | Hold time that cancels Wi-Fi setup (setup mode only; holding never switches the lamp off) |
| `TAP_MAX_MS` | 1500 | Presses longer than this are cuddles: Buddy giggles, no colour change, not a setup tap |
| `CUDDLE_REPEAT_MS` | 6000 | While still held, another giggle this often |
| `IDLE_SLEEP_MS` | 2 min | Sleep after the last touch is released |
| `LOW_BATT_MV` | 3300 | Low-battery cut-off |
| `SETUP_TAPS`, `SETUP_TAP_WINDOW` | 5, 3 s | Taps that open Wi-Fi setup |
| `SETUP_TIMEOUT_MS` | 5 min | Setup closes by itself |
| `WIFI_TX_POWER` | 8.5 dBm | Lowered on purpose: many SuperMini boards have a poorly matched antenna, and at full power the hotspot is often invisible |
| `APP_URL` | GitHub Pages URL | Used for the pairing link on the setup page. Change it if you host your own app. |
| `PALETTE` | 10 colours | Colour order. Keep `COLOR_NAMES` in `app/src/config.ts` in the same order. |
| `FW_VERSION` | `1.4.1` | Reported to the app; plants only install a newer version over the air |
| `OTA_MANIFEST_URL`, `OTA_URL_PREFIX` | GitHub Pages | Where plants look for updates, and the only place they download from |
| `OTA_MIN_BATT_MV` | 3600 | No update check below this battery voltage |

## 6. Releasing an update (over the air)

1. Make the change and test it on a plant over USB.
2. Bump `FW_VERSION` in `plant_buddy.ino` (e.g. `1.4.1` → `1.4.2`) and add the notes to [CHANGELOG.md](../CHANGELOG.md).
3. Push to `main`. The Pages workflow compiles the firmware (core esp32 4.0.0, Minimal SPIFFS) and publishes
   `firmware/plant_buddy-<version>.bin` and `firmware/manifest.json` next to the app.
4. Each plant checks for it the next time it goes to sleep after a touch (light off, Bluetooth and cloud closed so
   there is memory for HTTPS), downloads it in about 45 s and restarts into it. The new version then shows in **Plant info** and in `mqtt_watch.py`.
5. Tag the commit `v<version>` and create a GitHub release with the changelog notes and the published `.bin`
   (see [CONTRIBUTING.md](../CONTRIBUTING.md#releasing-firmware-maintainers)).

Safety nets:
- The plant restarts into the new firmware with the light off and must reach the cloud within 30 s. Only then is the
  update confirmed. Otherwise the bootloader returns to the previous firmware at the next wake, and that version is
  never downloaded again (publish a higher version with the fix).
- No update check below 3.6 V battery. A download cut off half-way never touches the running firmware.
- Plants only download from `OTA_URL_PREFIX` over HTTPS.

If you host your own copy, change `OTA_MANIFEST_URL`, `OTA_URL_PREFIX` and `APP_URL`, and the URL in the
workflow's manifest step. Details: [architecture.md](architecture.md#firmware-updates-ota).

## 7. What is stored on the plant

In flash (NVS namespace `pb`): Wi-Fi name and password, plant name, the pairing key, the cloud login
(`mq_host`, `mq_user`, `mq_pass`) and update history (`ota_try`, `ota_bad`).
The pairing key is 8 random characters created the first time and kept forever.
The **device ID** (`PB-` + last 3 bytes of the Wi-Fi MAC) never changes.

## 8. Watching it work

`firmware/tools/mqtt_watch.py` subscribes to every plant on the broker using the login from `secrets.h`
(the password is never printed):

```sh
pip install paho-mqtt
python firmware/tools/mqtt_watch.py        # watch until Ctrl+C
python firmware/tools/mqtt_watch.py 60     # stop after 60 s
```

Topic and payload formats are in [architecture.md](architecture.md).
