# Firmware

| Folder | What |
|---|---|
| [`plant_buddy/`](plant_buddy/) | **Main firmware** for the ESP32-C3 SuperMini: touch, colours, sleep, Wi-Fi setup portal, cloud (MQTT/TLS), Bluetooth LE |
| [`extras/plant_buddy_offline/`](extras/plant_buddy_offline/) | The original touch lamp without Wi-Fi or Bluetooth (same wiring) |
| [`extras/led_touch_test/`](extras/led_touch_test/) | Bench test for the LED colours and the touch input |
| [`tools/mqtt_watch.py`](tools/mqtt_watch.py) | Watch the plants' cloud messages from a computer |

Before building `plant_buddy/`, copy `plant_buddy/secrets.example.h` to `plant_buddy/secrets.h` and fill it in
(it is git-ignored).

Board settings, flashing and configuration: [docs/firmware.md](../docs/firmware.md).
