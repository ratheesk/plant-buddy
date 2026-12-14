# Troubleshooting

## Touch and light

| Problem | Fix |
|---|---|
| Changes colour by itself, or doesn't react | The touch sensor calibrates when switched on: switch off, keep hands away, switch on. Try a shorter touch wire, or move it from the stem to the soil (or the other way round). |
| Wakes up straight after sleeping | The touch output is stuck high. Check both TTP223 jumpers (A, B) are open. |
| One colour missing or wrong | Check that LED leg's wiring and resistor. Leg order differs between LEDs. |
| Colours are inverted / LED always on | Wrong LED type: set `COMMON_ANODE` in the firmware to match your LED. |
| Blinks red 3 times and goes off | Battery below 3.3 V. Charge it through the **CHARGE** port. |
| Doesn't switch on at all | Charge it. Check the slide switch, the cell's direction, and the TP4056 OUT+ / OUT− wiring. |

## Wi-Fi setup

| Problem | Fix |
|---|---|
| Can't see `PlantBuddy-XXXXXX` | Is the light breathing blue? If not, tap the plant 5 times quickly. Stand within a few metres; refresh the phone's Wi-Fi list. |
| Setup page doesn't open | Open **http://192.168.4.1** in a browser while joined to the hotspot. Turn off mobile data if the phone keeps leaving the hotspot. |
| "Connected without internet" warning | Expected on the plant's hotspot. Choose to stay connected. |
| Red flashes after Save & connect | Wrong password, or a 5 GHz-only network. The plant only supports **2.4 GHz** Wi-Fi. Try again from the same page. |
| Page stopped updating | The phone left the hotspot. The light still tells you: green flashes = saved. |
| Plant keeps opening setup on power-on | It can't reach the saved Wi-Fi within 30 s. Check the router is on and in range, or set it up again. |

## Cloud and app

| Problem | Fix |
|---|---|
| "Cloud login needed" | Enter the app password in **Settings**. If it was changed on the broker, ask for the new one. |
| "No connection — retrying…" | The phone is offline, or the broker is paused/stopped. Check the deployment is **Running** in the EMQX console. |
| Plant shows **Offline** | It's switched off, flat, or out of Wi-Fi range. Touch it: it reconnects within a few seconds. |
| Plant shows **Waiting…** forever | Wrong ID or pairing key, or the plant has never been online. Re-add it from the setup page's link. |
| Plant stays **Asleep** | Normal: it sleeps after 2 minutes. Touch the real plant to wake it. Tapping the buddy can't wake it. |
| Battery shows "on USB" | No battery reading: the divider isn't fitted, or it's running from the ESP32's USB. |
| Old version after a deploy | Wait for "New version available" and tap **Update**, or **Settings → Check for updates**. |

## Bluetooth

| Problem | Fix |
|---|---|
| No Bluetooth button | iPhone browsers don't support Web Bluetooth. Use Chrome on Android or a computer. |
| Plant not in the list | It must be awake: touch it first. Make sure Bluetooth and Location are on (Android needs both to scan). |
| "GATT Server is disconnected" | The plant went to sleep or out of range. The app retries every 5 s while the screen is open. |
| Connected on a computer before, now not found | Another device may still hold a connection; turn its Bluetooth off, or switch the plant off and on. |

## Firmware updates (over the air)

| Problem | Fix |
|---|---|
| Plant info still shows the old version | Updates are checked when the plant goes to sleep on Wi-Fi. Touch it, wait about 3 minutes (2 to fall asleep, up to a minute to download and restart), then touch it again. |
| Never updates | Battery must be above 3.6 V (charge it); the plant needs internet through Wi-Fi. A version that failed once is skipped until a newer one is published. |
| Lost its cloud connection after an update | It never had a saved cloud login: flash it once over USB with `secrets.h` filled in (see [firmware.md](firmware.md#3-secrets)). |

## Firmware upload

| Problem | Fix |
|---|---|
| No serial port | The chip is in deep sleep: touch the plant to wake it, or hold **BOOT**, plug in USB, release, then upload. |
| "Sketch too big" | Set **Partition Scheme: Minimal SPIFFS**. |
| `secrets.h` error | Copy `secrets.example.h` to `secrets.h` in `firmware/plant_buddy/`. |
| `BLE.h` not found | Update **esp32 by Espressif** to 4.0.0 or newer. |
| Upload works but nothing on serial | Set **USB CDC On Boot: Enabled**, 115200 baud. Opening the monitor resets the chip. |
