# Firmware

The main firmware is the Arduino sketch [`firmware/plant_buddy/`](../firmware/plant_buddy/):

| File | What |
|---|---|
| `plant_buddy.ino` | Touch, colours, sleep, Wi-Fi setup portal, MQTT cloud client, Bluetooth LE |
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

If `MQTT_PASS` is empty the plant still works as a lamp, with the setup portal and Bluetooth, but stays off the cloud.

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
| `OFF_PRESS_MS` | 3000 | Hold time to switch off |
| `IDLE_SLEEP_MS` | 2 min | Sleep after no touch |
| `LOW_BATT_MV` | 3300 | Low-battery cut-off |
| `SETUP_TAPS`, `SETUP_TAP_WINDOW` | 5, 3 s | Taps that open Wi-Fi setup |
| `SETUP_TIMEOUT_MS` | 5 min | Setup closes by itself |
| `WIFI_TX_POWER` | 8.5 dBm | Lowered on purpose: many SuperMini boards have a poorly matched antenna, and at full power the hotspot is often invisible |
| `APP_URL` | GitHub Pages URL | Used for the pairing link on the setup page. Change it if you host your own app. |
| `PALETTE` | 10 colours | Colour order. Keep `COLOR_NAMES` in `app/src/config.ts` in the same order. |
| `FW_VERSION` | `1.3.0` | Reported to the app |

## 6. What is stored on the plant

In flash (NVS namespace `pb`): Wi-Fi name and password, plant name, and the pairing key.
The pairing key is 8 random characters created the first time and kept forever.
The **device ID** (`PB-` + last 3 bytes of the Wi-Fi MAC) never changes.

## 7. Watching it work

`firmware/tools/mqtt_watch.py` subscribes to every plant on the broker using the login from `secrets.h`
(the password is never printed):

```sh
pip install paho-mqtt
python firmware/tools/mqtt_watch.py        # watch until Ctrl+C
python firmware/tools/mqtt_watch.py 60     # stop after 60 s
```

Topic and payload formats are in [architecture.md](architecture.md).
