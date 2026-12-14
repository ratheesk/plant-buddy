"""Watch Plant Buddy messages on the EMQX broker (test tool for phase 2).

Reads the broker address and login from firmware/plant_buddy_wifi/secrets.h,
so the password never has to be typed or printed.

    python firmware/tools/mqtt_watch.py            # watch every plant
    python firmware/tools/mqtt_watch.py 60         # stop after 60 s
"""
import pathlib
import re
import ssl
import sys
import time

import paho.mqtt.client as mqtt

SECRETS = pathlib.Path(__file__).resolve().parents[1] / "plant_buddy_wifi" / "secrets.h"


def define(name: str, text: str) -> str:
    m = re.search(rf'#define\s+{name}\s+"?([^"\n]*?)"?\s*(//.*)?$', text, re.M)
    if not m:
        sys.exit(f"{name} not found in {SECRETS}")
    return m.group(1).strip()


def main() -> None:
    text = SECRETS.read_text(encoding="utf-8")
    host, port = define("MQTT_HOST", text), int(define("MQTT_PORT", text))
    user, password = define("MQTT_USER", text), define("MQTT_PASS", text)
    if not password:
        sys.exit("MQTT_PASS is empty in secrets.h")
    seconds = float(sys.argv[1]) if len(sys.argv) > 1 else None

    c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"pb-watch-{int(time.time())}")
    c.username_pw_set(user, password)
    c.tls_set(cert_reqs=ssl.CERT_REQUIRED)

    def on_connect(client, _u, _f, rc, _p):
        print(f"connected to {host}: {rc}", flush=True)
        client.subscribe("plantbuddy/#", qos=1)

    def on_message(_c, _u, msg):
        flag = " (retained)" if msg.retain else ""
        print(f"{time.strftime('%H:%M:%S')}  {msg.topic}{flag}\n           {msg.payload.decode(errors='replace')}", flush=True)

    c.on_connect, c.on_message = on_connect, on_message
    c.connect(host, port, keepalive=30)
    c.loop_start()
    try:
        end = time.time() + seconds if seconds else None
        while end is None or time.time() < end:
            time.sleep(0.2)
    except KeyboardInterrupt:
        pass
    c.loop_stop()
    c.disconnect()


if __name__ == "__main__":
    main()
