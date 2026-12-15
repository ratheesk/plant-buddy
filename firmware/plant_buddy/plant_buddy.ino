/*
 * Plant Buddy - touch the plant, change the light colour, and tell the
 * phone app about it (cloud over Wi-Fi, or Bluetooth when nearby).
 *
 * Board : ESP32-C3 SuperMini  (Arduino core for ESP32 v3.x / v4.x)
 * Parts : TTP223 touch module, common-ANODE RGB LED, 18650 + TP4056
 * Wiring: docs/build-guide.md. Protocol reference: docs/architecture.md.
 *
 * Controls (touch the plant / electrode):
 *   touch (quick tap)    -> next colour (it then stays on that colour)
 *   hold (a cuddle)      -> Buddy giggles in the app (again every few seconds while held);
 *                           the colour stays the same and it never switches off while held
 *   5 quick taps (< 3 s) -> Wi-Fi setup mode (light breathes blue)
 *   no touch 2 min       -> fades out and sleeps (counted from when it is let go)
 *   any touch while asleep -> wakes up with the last colour
 *
 * Wi-Fi setup mode:
 *   Starts by itself when the power switch is turned on and no Wi-Fi is saved
 *   yet, or the saved Wi-Fi can't be reached within 30 s. Or tap 5 times quickly.
 *   The plant opens a hotspot "PlantBuddy-XXXXXX". Join it on your phone and the
 *   setup page opens (if not, browse to http://192.168.4.1).
 *   Green flashes = connected and saved. Red flashes = failed, try again.
 *   Hold the plant for 3 s to cancel setup. It also closes by itself after 5 min.
 *
 * Firmware updates (OTA): on the way to sleep (light off, Bluetooth and cloud closed so
 *   there is RAM for HTTPS) it checks OTA_MANIFEST_URL once. A newer version downloads,
 *   then the plant restarts into it, proves it can reach the cloud, and confirms it.
 *   If the new firmware crashes or can't get online, the bootloader rolls back.
 *   The cloud password lives in the plant's flash (copied from secrets.h on a USB
 *   flash), so the public update file carries no secrets.
 *
 * Cloud (EMQX over MQTT/TLS), topics under plantbuddy/<ID>-<KEY>/ :
 *   state  (retained) {"on":true,"index":1,"rgb":[255,70,0],"batt_mv":3920,"fw":"1.2.0","name":"..."}
 *   touch             {"index":2,"rgb":[...]}  - one per quick touch
 *   cuddle            {"seq":3}                  - plant held: after 1.5 s, then every 6 s (1.4.3+)
 *   status (retained) online | asleep | offline (offline = broker's last will)
 *
 * Bluetooth LE (read-only, for the PWA's "Connect via Bluetooth"), name PlantBuddy-XXXXXX:
 *   service 8e7a0001-6c1d-4f3b-9a5e-706c62756479
 *   state   8e7a0002-...  read+notify, 9 bytes: on, index, r, g, b, batt_mv lo, batt_mv hi, touch counter,
 *                         cuddle counter (byte 8, since 1.4.3)
 *   id      8e7a0003-...  read, plain text "PB-XXXXXX" (kept under 20 bytes: one packet, no
 *                         "long read" - core 4.0.0's BLE library mixes up long reads between characteristics)
 *
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Preferences.h>
#include "esp_sleep.h"
#include "esp_mac.h"
#include "esp_random.h"
#include "esp_idf_version.h"
#include "esp_system.h"
#include "mqtt_client.h"     // ESP-IDF MQTT client, built into the ESP32 core
#include "esp_crt_bundle.h"  // trusted root certificates for TLS
#include "esp_http_client.h"
#include "esp_https_ota.h"   // firmware updates over HTTPS
#include "esp_ota_ops.h"
#include <BLE.h>              // Bluetooth LE (NimBLE), built into the ESP32 core
#include "setup_page.h"

#if __has_include("secrets.h")
#include "secrets.h"
#else
#error "Copy secrets.example.h to secrets.h (and paste the EMQX device password into it for a USB flash)"
#endif

#define FW_VERSION "1.4.3"

// ---------- Pins ----------
constexpr uint8_t PIN_TOUCH = 3;   // TTP223 I/O (must be GPIO0-5 for deep-sleep wake)
constexpr uint8_t PIN_BATT  = 0;   // middle of 100k/100k divider from battery
constexpr uint8_t PIN_R     = 5;   // RGB LED red cathode (via resistor)
constexpr uint8_t PIN_G     = 6;   // green cathode
constexpr uint8_t PIN_B     = 7;   // blue cathode

// ---------- Settings ----------
constexpr bool     COMMON_ANODE     = true;
constexpr uint8_t  BRIGHTNESS       = 255;
constexpr uint32_t OFF_PRESS_MS     = 3000;    // hold to cancel Wi-Fi setup (setup mode only)
constexpr uint32_t TAP_MAX_MS       = 1500;    // longer presses are cuddles: no colour change, no setup tap
constexpr uint32_t CUDDLE_REPEAT_MS = 6000;    // while still held, send another cuddle this often
constexpr uint32_t IDLE_SLEEP_MS    = 2UL * 60UL * 1000UL;
constexpr uint32_t DEBOUNCE_MS      = 50;
constexpr uint16_t LOW_BATT_MV      = 3300;
constexpr bool     HAS_BATT_DIVIDER = true;

constexpr uint8_t  SETUP_TAPS        = 5;       // taps ...
constexpr uint32_t SETUP_TAP_WINDOW  = 3000;    // ... within this many ms
constexpr uint32_t SETUP_TIMEOUT_MS  = 5UL * 60UL * 1000UL;
constexpr uint32_t WIFI_TRY_MS       = 20000;   // per attempt from the setup page
constexpr uint32_t WIFI_BOOT_WAIT_MS = 30000;   // after power-on, before falling back to setup
constexpr uint32_t AP_LINGER_MS      = 8000;    // keep hotspot up after success so the page can show it
// Many ESP32-C3 SuperMini boards have a poorly matched antenna: at full power the
// hotspot is often invisible and connections drop. 8.5 dBm fixes it on most boards.
constexpr wifi_power_t WIFI_TX_POWER = WIFI_POWER_8_5dBm;

// Where the phone app will live (GitHub Pages). Used for the pairing link.
const char* APP_URL = "https://ratheesk.github.io/plant-buddy/";

// Firmware updates: {"version":"1.4.1","url":"https://.../plant_buddy-1.4.1.bin"}
const char* OTA_MANIFEST_URL = "https://ratheesk.github.io/plant-buddy/firmware/manifest.json";
const char* OTA_URL_PREFIX   = "https://ratheesk.github.io/plant-buddy/firmware/";  // only download from here
constexpr uint16_t OTA_MIN_BATT_MV   = 3600;     // don't start an update on a low battery
constexpr uint32_t OTA_VERIFY_MS     = 30000;    // after an update: time allowed to prove it works

constexpr uint32_t PWM_FREQ = 5000;
constexpr uint8_t  PWM_BITS = 8;

struct Color { uint8_t r, g, b; };

const Color PALETTE[] = {
  {255,   0,   0},  // red
  {255,  70,   0},  // orange
  {255, 180,   0},  // yellow
  {  0, 255,   0},  // green
  {  0, 255, 160},  // mint
  {  0, 120, 255},  // sky blue
  {  0,   0, 255},  // blue
  {150,   0, 255},  // purple
  {255,   0, 120},  // pink
  {255, 255, 255},  // white
};
constexpr uint8_t PALETTE_SIZE = sizeof(PALETTE) / sizeof(PALETTE[0]);

// Survive deep sleep
RTC_DATA_ATTR uint8_t savedIndex = 0;

uint8_t  colorIndex;
Color    current = {0, 0, 0};
uint32_t lastActivity = 0;

// ---------- Identity + saved settings ----------
Preferences prefs;          // NVS namespace "pb"
String deviceId;            // PB-XXXXXX from the Wi-Fi MAC, never changes
String hexId;               // XXXXXX part
String wifiSsid, wifiPass, plantName;

String makeKey() {
  // 8 chars, no look-alikes (0/o, 1/l/i). Call with the radio on so esp_random() is truly random.
  const char* abc = "abcdefghjkmnpqrstuvwxyz23456789";
  String k;
  for (int i = 0; i < 8; i++) k += abc[esp_random() % 31];
  return k;
}

String pairingKey() {
  String k = prefs.getString("key", "");
  if (k.length() != 8) {
    k = makeKey();
    prefs.putString("key", k);
  }
  return k;
}

void loadIdentity() {
  uint8_t m[6];
  esp_read_mac(m, ESP_MAC_WIFI_STA);
  char buf[7];
  snprintf(buf, sizeof(buf), "%02X%02X%02X", m[3], m[4], m[5]);
  hexId    = buf;
  deviceId = "PB-" + hexId;

  prefs.begin("pb", false);
  wifiSsid  = prefs.getString("ssid", "");
  wifiPass  = prefs.getString("pass", "");
  plantName = prefs.getString("name", "");
}

bool hasWifi() { return wifiSsid.length() > 0; }

// Cloud login. A USB flash with a filled-in secrets.h saves it to flash; firmware
// downloaded over the air is built without a password and uses the saved one.
String mqHost, mqUser, mqPass;

void loadCloudLogin() {
  if (strlen(MQTT_PASS) > 0 &&
      (prefs.getString("mq_pass", "") != MQTT_PASS || prefs.getString("mq_host", "") != MQTT_HOST ||
       prefs.getString("mq_user", "") != MQTT_USER)) {
    prefs.putString("mq_host", MQTT_HOST);
    prefs.putString("mq_user", MQTT_USER);
    prefs.putString("mq_pass", MQTT_PASS);
    Serial.println("[mqtt] cloud login from secrets.h saved to flash");
  }
  mqHost = prefs.getString("mq_host", MQTT_HOST);
  mqUser = prefs.getString("mq_user", MQTT_USER);
  mqPass = prefs.getString("mq_pass", "");
}

// ---------- LED helpers ----------
void writeChannel(uint8_t pin, uint8_t value) {
  uint8_t duty = (uint16_t)value * BRIGHTNESS / 255;
  ledcWrite(pin, COMMON_ANODE ? 255 - duty : duty);
}

void showColor(Color c) {
  current = c;
  writeChannel(PIN_R, c.r);
  writeChannel(PIN_G, c.g);
  writeChannel(PIN_B, c.b);
}

void fadeTo(Color target, uint16_t ms) {
  const uint8_t steps = 25;
  Color start = current;
  for (uint8_t i = 1; i <= steps; i++) {
    Color c = {
      (uint8_t)(start.r + ((int)target.r - start.r) * i / steps),
      (uint8_t)(start.g + ((int)target.g - start.g) * i / steps),
      (uint8_t)(start.b + ((int)target.b - start.b) * i / steps),
    };
    showColor(c);
    delay(ms / steps);
  }
}

void flash(Color c, uint8_t times) {
  for (uint8_t i = 0; i < times; i++) {
    showColor(c);         delay(180);
    showColor({0, 0, 0}); delay(180);
  }
}

// ---------- Power ----------
uint16_t batteryMilliVolts() {
  uint32_t sum = 0;
  for (int i = 0; i < 8; i++) sum += analogReadMilliVolts(PIN_BATT);
  return (sum / 8) * 2;  // divider halves the voltage
}

bool batteryLow() {
  if (!HAS_BATT_DIVIDER) return false;
  uint16_t mv = batteryMilliVolts();
  if (mv < 2500) return false;   // no divider fitted -> skip the check
  return mv < LOW_BATT_MV;
}

// ---------- Update state (used by goToSleep, details further down) ----------
// Survive the software restart into new firmware (not initialised on reset)
constexpr uint32_t OTA_MAGIC = 0x0B0DDA11;
RTC_NOINIT_ATTR uint32_t otaRestartMagic;
RTC_NOINIT_ATTR uint8_t  otaRestartIndex;
bool otaCheckAndDownload(String& version);   // further down

// ---------- Touch (debounced) ----------
bool     touchState    = false;
uint32_t touchChangeAt = 0;

bool touchRaw() { return digitalRead(PIN_TOUCH) == HIGH; }

bool touched() {
  bool raw = touchRaw();
  if (raw == touchState) {
    touchChangeAt = millis();
  } else if (millis() - touchChangeAt >= DEBOUNCE_MS) {
    touchState = raw;
    touchChangeAt = millis();
  }
  return touchState;
}

void waitForRelease() {
  while (touched()) delay(10);
  delay(50);
}

void goToSleep() {
  savedIndex = colorIndex;

  fadeTo({0, 0, 0}, 600);
  waitForRelease();  // otherwise the held touch wakes us instantly

  announceSleep();
  bleStop();

  // Update check now: a secure download needs ~40 KB of RAM, which is only free once
  // Bluetooth and the cloud link are closed. The light is already off.
  String newVersion;
  bool updateReady = otaCheckAndDownload(newVersion);

  WiFi.disconnect(true);
  WiFi.mode(WIFI_OFF);

  if (updateReady) {                   // restart into the new firmware; it checks itself and sleeps
    prefs.putString("ota_try", newVersion);
    otaRestartMagic = OTA_MAGIC;
    otaRestartIndex = colorIndex;
    Serial.println("[ota] restarting into the new firmware");
    Serial.flush();
    esp_restart();
  }

  for (uint8_t pin : {PIN_R, PIN_G, PIN_B}) {
    ledcDetach(pin);
    pinMode(pin, INPUT);  // high-impedance -> LED fully off
  }

#if ESP_IDF_VERSION_MAJOR >= 6   // Arduino-ESP32 core 4.x renamed this function
  esp_sleep_enable_gpio_wakeup_on_hp_periph_powerdown(1ULL << PIN_TOUCH, ESP_GPIO_WAKEUP_GPIO_HIGH);
#else                            // core 3.x
  esp_deep_sleep_enable_gpio_wakeup(1ULL << PIN_TOUCH, ESP_GPIO_WAKEUP_GPIO_HIGH);
#endif
  esp_deep_sleep_start();
}

void lowBatteryWarning() {
  flash({255, 0, 0}, 3);
  goToSleep();
}

// ---------- Cloud (MQTT) ----------
esp_mqtt_client_handle_t mqtt = nullptr;
volatile bool mqttUp = false;           // connected to the broker
volatile bool mqttFresh = false;        // just connected -> send status + state from loop()
volatile int  lastAckId = -1;           // msg id of the last QoS1 publish the broker confirmed
bool          mqttRunning = false;
String        topicBase, willTopic;

bool cloudConfigured() { return mqPass.length() > 0; }

void mqttEvent(void*, esp_event_base_t, int32_t id, void* data) {
  auto* e = (esp_mqtt_event_handle_t)data;
  switch ((esp_mqtt_event_id_t)id) {
    case MQTT_EVENT_CONNECTED:    mqttUp = true; mqttFresh = true; break;
    case MQTT_EVENT_DISCONNECTED: mqttUp = false; break;
    case MQTT_EVENT_PUBLISHED:    lastAckId = e->msg_id; break;
    case MQTT_EVENT_ERROR:
      if (e->error_handle && e->error_handle->error_type == MQTT_ERROR_TYPE_CONNECTION_REFUSED)
        Serial.printf("[mqtt] refused (code %d) - check the cloud login (secrets.h, then flash over USB)\n",
                      e->error_handle->connect_return_code);
      else
        Serial.println("[mqtt] connection error");
      break;
    default: break;
  }
}

void mqttStart() {
  if (!cloudConfigured() || mqttRunning) return;
  if (!mqtt) {
    topicBase = "plantbuddy/" + deviceId + "-" + pairingKey() + "/";
    willTopic = topicBase + "status";
    static String uri = String("mqtts://") + mqHost + ":" + MQTT_PORT;
    esp_mqtt_client_config_t cfg = {};
    cfg.broker.address.uri = uri.c_str();
    cfg.broker.verification.crt_bundle_attach = esp_crt_bundle_attach;
    cfg.credentials.username = mqUser.c_str();
    cfg.credentials.client_id = deviceId.c_str();
    cfg.credentials.authentication.password = mqPass.c_str();
    cfg.session.keepalive = 30;
    cfg.session.last_will.topic = willTopic.c_str();
    cfg.session.last_will.msg = "offline";
    cfg.session.last_will.qos = 1;
    cfg.session.last_will.retain = 1;
    cfg.network.reconnect_timeout_ms = 5000;
    mqtt = esp_mqtt_client_init(&cfg);
    esp_mqtt_client_register_event(mqtt, MQTT_EVENT_ANY, mqttEvent, nullptr);
  }
  esp_mqtt_client_start(mqtt);
  mqttRunning = true;
}

void mqttStop() {
  if (!mqttRunning) return;
  esp_mqtt_client_stop(mqtt);
  mqttRunning = false;
  mqttUp = false;
}

int publish(const char* sub, const String& msg, int qos, bool retain) {
  if (!mqttUp) return -1;
  return esp_mqtt_client_publish(mqtt, (topicBase + sub).c_str(), msg.c_str(), msg.length(), qos, retain);
}

// ms after waking (diagnostics): Bluetooth advertising, first phone linked, Wi-Fi joined, cloud reached
volatile uint32_t bleAdvAtMs = 0, bleLinkAtMs = 0;
uint8_t cuddleSeq = 0;  // goes up by one per cuddle (long hold), so the app can giggle
uint32_t wifiAtMs = 0, onlineAtMs = 0;

String stateJson(bool on) {
  Color c = PALETTE[colorIndex];
  String n = plantName; n.replace("\\", "\\\\"); n.replace("\"", "\\\"");
  char buf[352];
  snprintf(buf, sizeof(buf),
           "{\"on\":%s,\"index\":%u,\"rgb\":[%u,%u,%u],\"batt_mv\":%u,\"fw\":\"%s\",\"name\":\"%s\","
           "\"ble_adv_ms\":%lu,\"ble_ms\":%lu,\"wifi_ms\":%lu,\"online_ms\":%lu}",
           on ? "true" : "false", colorIndex, c.r, c.g, c.b, batteryMilliVolts(), FW_VERSION, n.c_str(),
           (unsigned long)bleAdvAtMs, (unsigned long)bleLinkAtMs, (unsigned long)wifiAtMs, (unsigned long)onlineAtMs);
  return buf;
}

void publishState(bool on) { publish("state", stateJson(on), 1, true); }

void publishTouch() {
  Color c = PALETTE[colorIndex];
  char buf[64];
  snprintf(buf, sizeof(buf), "{\"index\":%u,\"rgb\":[%u,%u,%u]}", colorIndex, c.r, c.g, c.b);
  publish("touch", buf, 0, false);
  publishState(true);
}

// A long hold: the app makes Buddy giggle. The colour doesn't change.
void sendCuddle() {
  cuddleSeq++;
  char buf[32];
  snprintf(buf, sizeof(buf), "{\"seq\":%u}", cuddleSeq);
  publish("cuddle", buf, 0, false);   // new topic in 1.4.3: older apps ignore it
  bleSetState(true, true);
  Serial.printf("[touch] cuddle %u\n", cuddleSeq);
}

// Before deep sleep: tell the app "asleep" (retained) and wait briefly for the broker to confirm.
void announceSleep() {
  if (!mqttUp) return;
  publishState(false);
  int id = publish("status", "asleep", 1, true);
  uint32_t t0 = millis();
  while (id > 0 && lastAckId != id && millis() - t0 < 1500) delay(10);
  esp_mqtt_client_disconnect(mqtt);     // clean disconnect -> broker does NOT send "offline"
  delay(50);
  mqttStop();
}

// ---------- Bluetooth LE (local, read-only) ----------
static const BLEUUID PB_SVC  ("8e7a0001-6c1d-4f3b-9a5e-706c62756479");
static const BLEUUID PB_STATE("8e7a0002-6c1d-4f3b-9a5e-706c62756479");
static const BLEUUID PB_INFO ("8e7a0003-6c1d-4f3b-9a5e-706c62756479");
BLECharacteristic bleState, bleInfo;
bool    bleOn = false;
uint8_t touchSeq = 0;   // goes up by one per touch, so the app can animate each touch

void bleSetInfo() {
  if (bleOn) bleInfo.setValue(deviceId);   // "PB-XXXXXX", 9 bytes
}

void bleSetState(bool on, bool notify) {
  if (!bleOn) return;
  Color c = PALETTE[colorIndex];
  uint16_t mv = batteryMilliVolts();
  // Byte 8 (cuddle counter) was added in 1.4.3; older apps read only the first 8 bytes.
  uint8_t v[9] = {(uint8_t)on, colorIndex, c.r, c.g, c.b, (uint8_t)(mv & 0xFF), (uint8_t)(mv >> 8), touchSeq, cuddleSeq};
  bleState.setValue(v, sizeof(v));
  if (notify && bleState.getSubscribedCount() > 0) bleState.notify();
}

void bleStart() {
  BTStatus st = BLE.begin("PlantBuddy-" + hexId);
  if (!st) { Serial.printf("[ble] start failed: %s\n", st.toString()); return; }
  BLEServer srv = BLE.createServer();
  srv.onConnect([](BLEServer, const BLEConnInfo& c) {
    if (!bleLinkAtMs) bleLinkAtMs = millis();
    Serial.printf("[ble] phone connected (MTU %d) %lu ms after start\n", c.getMTU(), (unsigned long)millis());
    BLE.startAdvertising();   // keep advertising: up to 3 phones/computers can watch at once
  });
  srv.onDisconnect([](BLEServer, const BLEConnInfo&, uint8_t) {
    Serial.println("[ble] phone disconnected");
    BLE.startAdvertising();
  });
  BLEService svc = srv.createService(PB_SVC);
  bleState = svc.createCharacteristic(PB_STATE, BLEProperty::Read | BLEProperty::Notify, BLEPermission::ReadOpen);
  bleInfo  = svc.createCharacteristic(PB_INFO,  BLEProperty::Read, BLEPermission::ReadOpen);
  bleOn = true;
  bleSetInfo();
  bleSetState(true, false);
  srv.start();
  BLEAdvertising adv = BLE.getAdvertising();
  adv.addServiceUUID(PB_SVC);
  adv.setScanResponse(true);     // name goes in the scan response, the 128-bit UUID in the advert
  adv.start();
  if (!bleAdvAtMs) bleAdvAtMs = millis();
  Serial.printf("[ble] advertising as PlantBuddy-%s (%lu ms after start)\n", hexId.c_str(), (unsigned long)millis());
}

void bleStop() {
  if (!bleOn) return;
  bleSetState(false, true);       // tell a connected phone "off" before we go
  delay(80);
  BLE.end();
  bleOn = false;
}

// ---------- Firmware updates over the air ----------
String otaBadVersion;   // a version that failed its first-start check: never retried

// Before restarting into an update we save its version as "ota_try". If we later run
// anything else, that update rolled back: remember it so we don't download it again.
void otaLoadHistory() {
  String tried = prefs.getString("ota_try", "");
  if (tried.length() && tried != FW_VERSION) {
    prefs.putString("ota_bad", tried);
    prefs.remove("ota_try");
    Serial.printf("[ota] update %s rolled back, it won't be retried\n", tried.c_str());
  }
  otaBadVersion = prefs.getString("ota_bad", "");
}
// The Arduino core would accept a new image as soon as it starts; we confirm it
// ourselves once it has reached the cloud (see markAppValid()).
bool verifyRollbackLater() { return true; }

bool appPendingVerify() {
  esp_ota_img_states_t st;
  return esp_ota_get_state_partition(esp_ota_get_running_partition(), &st) == ESP_OK &&
         st == ESP_OTA_IMG_PENDING_VERIFY;
}

void markAppValid() {
  if (appPendingVerify()) {
    esp_ota_mark_app_valid_cancel_rollback();
    prefs.remove("ota_try");
    Serial.printf("[ota] firmware %s confirmed\n", FW_VERSION);
  }
}

// "1.10.2" > "1.9.9"
bool versionNewer(const String& a, const char* b) {
  int x[3] = {0, 0, 0}, y[3] = {0, 0, 0};
  sscanf(a.c_str(), "%d.%d.%d", &x[0], &x[1], &x[2]);
  sscanf(b, "%d.%d.%d", &y[0], &y[1], &y[2]);
  for (int i = 0; i < 3; i++) if (x[i] != y[i]) return x[i] > y[i];
  return false;
}

String jsonString(const String& body, const char* key) {
  String k = String("\"") + key + "\"";
  int i = body.indexOf(k);
  if (i < 0) return "";
  i = body.indexOf('"', body.indexOf(':', i + k.length()) + 1);
  int j = body.indexOf('"', i + 1);
  return (i < 0 || j < 0) ? "" : body.substring(i + 1, j);
}

String httpsGetSmall(const char* url) {
  esp_http_client_config_t cfg = {};
  cfg.url = url;
  cfg.crt_bundle_attach = esp_crt_bundle_attach;
  cfg.timeout_ms = 10000;
  esp_http_client_handle_t c = esp_http_client_init(&cfg);
  String body;
  esp_err_t err = esp_http_client_open(c, 0);
  int64_t len = err == ESP_OK ? esp_http_client_fetch_headers(c) : -1;
  int status = err == ESP_OK ? esp_http_client_get_status_code(c) : 0;
  if (err == ESP_OK && len >= 0 && status == 200) {
    char buf[257];
    int n;
    while (body.length() < 1024 && (n = esp_http_client_read(c, buf, 256)) > 0) {
      buf[n] = 0;
      body += buf;
    }
  }
  Serial.printf("[ota] GET %s: %s, HTTP %d, length %lld, read %u bytes, free heap %u\n", url,
                esp_err_to_name(err), status, (long long)len, body.length(), ESP.getFreeHeap());
  esp_http_client_close(c);
  esp_http_client_cleanup(c);
  return body;
}

// Once per wake, on the way to sleep. Returns true when a newer version has been
// downloaded and set to boot (it still has to prove itself after the restart).
bool otaCheckAndDownload(String& version) {
  if (WiFi.status() != WL_CONNECTED) return false;
  uint16_t mv = batteryMilliVolts();
  if (HAS_BATT_DIVIDER && mv >= 2500 && mv < OTA_MIN_BATT_MV) {
    Serial.printf("[ota] battery %u mV - skipping the update check\n", mv);
    return false;
  }
  String manifest = httpsGetSmall(OTA_MANIFEST_URL);
  String ver = jsonString(manifest, "version");
  String url = jsonString(manifest, "url");
  if (ver.isEmpty() || !url.startsWith(OTA_URL_PREFIX)) {
    Serial.println("[ota] no valid manifest");
    return false;
  }
  if (ver == otaBadVersion) {
    Serial.printf("[ota] %s failed before, skipping\n", ver.c_str());
    return false;
  }
  if (!versionNewer(ver, FW_VERSION)) {
    Serial.printf("[ota] up to date (%s, latest %s)\n", FW_VERSION, ver.c_str());
    return false;
  }
  Serial.printf("[ota] downloading %s -> %s\n", FW_VERSION, ver.c_str());
  esp_http_client_config_t http = {};
  http.url = url.c_str();
  http.crt_bundle_attach = esp_crt_bundle_attach;
  http.timeout_ms = 15000;
  http.keep_alive_enable = true;
  esp_https_ota_config_t cfg = {};
  cfg.http_config = &http;
  uint32_t t0 = millis();
  esp_err_t err = esp_https_ota(&cfg);       // writes the other slot, checks the image, sets it to boot
  if (err != ESP_OK) {
    Serial.printf("[ota] update failed: %s\n", esp_err_to_name(err));
    return false;
  }
  Serial.printf("[ota] %s downloaded in %lu s\n", ver.c_str(), (unsigned long)((millis() - t0) / 1000));
  version = ver;
  return true;
}

// ---------- Normal Wi-Fi (background, never blocks the light) ----------
bool     wakePressHeld  = false;   // the touch that woke us is still down: not a colour change
bool     poweredOn      = false;   // true = switch just turned on (not a wake from sleep)
uint32_t wifiStartedAt  = 0;
bool     wifiReported   = false;
bool     bootFallbackDone = false;

void startWifiBackground() {
  if (!hasWifi()) return;
  WiFi.persistent(false);          // we keep credentials in our own NVS namespace
  WiFi.mode(WIFI_STA);
  WiFi.setHostname(("plantbuddy-" + hexId).c_str());
  WiFi.setTxPower(WIFI_TX_POWER);
  WiFi.begin(wifiSsid.c_str(), wifiPass.c_str());
  wifiStartedAt = millis();
  wifiReported  = false;
}

// ---------- Setup portal ----------
enum class Mode { Normal, Setup };
enum class Try  { Idle, Trying, Ok, Fail };

Mode      mode = Mode::Normal;
Try       tryState = Try::Idle;
String    tryReason;
String    pendSsid, pendPass;
uint32_t  setupStartedAt = 0, tryStartedAt = 0, tryDoneAt = 0;
uint8_t   setupReturnIndex = 0;
String    scanOptions;

WebServer server(80);
DNSServer dns;

String htmlEscape(const String& s) {
  String o;
  for (char c : s) {
    switch (c) {
      case '&': o += F("&amp;");  break;
      case '<': o += F("&lt;");   break;
      case '>': o += F("&gt;");   break;
      case '"': o += F("&quot;"); break;
      case '\'': o += F("&#39;"); break;
      case '%': o += F("&#37;");  break;   // so user text can never look like a %PLACEHOLDER%
      default:  o += c;
    }
  }
  return o;
}

String pairingLink() {
  return String(APP_URL) + "#add=" + deviceId + "&key=" + pairingKey();
}

void scanNetworks() {
  int n = WiFi.scanNetworks(false, false);   // blocking, ~2-3 s, hotspot stays up
  scanOptions = "";
  String seen = "\n";
  // strongest first: the scan result is already sorted by RSSI
  for (int i = 0; i < n; i++) {
    String s = WiFi.SSID(i);
    if (s.length() == 0 || seen.indexOf("\n" + s + "\n") >= 0) continue;
    seen += s + "\n";
    int bars = WiFi.RSSI(i) > -60 ? 3 : WiFi.RSSI(i) > -75 ? 2 : 1;
    String e = htmlEscape(s);
    scanOptions += "<option value=\"" + e + "\"" + (s == wifiSsid ? " selected" : "") + ">" +
                   e + "  " + String("▂▄▆").substring(0, bars * 3) +
                   (WiFi.encryptionType(i) == WIFI_AUTH_OPEN ? "  (open)" : "") + "</option>";
  }
  if (n <= 0) scanOptions = "<option value=\"\" disabled selected>No networks found. Tap Scan again.</option>";
  WiFi.scanDelete();
}

String fill(const char* tpl) {
  String s = FPSTR(tpl);
  s.replace("%ID%",   deviceId);
  s.replace("%KEY%",  pairingKey());
  s.replace("%NAME%", htmlEscape(plantName));
  s.replace("%SSID%", htmlEscape(pendSsid));
  s.replace("%LINK%", htmlEscape(pairingLink()));
  s.replace("%OPTIONS%", scanOptions);
  return s;
}

void sendPage(const char* body) {
  String page = FPSTR(PAGE_HEAD);
  page += fill(body);
  page += FPSTR(PAGE_FOOT);
  server.sendHeader("Cache-Control", "no-store");
  server.send(200, "text/html; charset=utf-8", page);
}

void handleRoot() {
  if (server.hasArg("scan")) scanNetworks();
  sendPage(PAGE_FORM);
}

void handleSave() {
  String ssid = server.arg("ssid");
  if (ssid == "__other__") ssid = server.arg("ssid2");
  ssid.trim();
  if (ssid.length() == 0 || ssid.length() > 32) {
    server.sendHeader("Location", "/");
    server.send(303);
    return;
  }
  pendSsid = ssid;
  pendPass = server.arg("pass");

  String name = server.arg("name");
  name.trim();
  if (name.length() > 32) name = name.substring(0, 32);
  plantName = name;
  prefs.putString("name", plantName);

  sendPage(PAGE_CONNECTING);

  // start the attempt after the page has gone out
  delay(100);
  WiFi.disconnect(false);
  WiFi.begin(pendSsid.c_str(), pendPass.c_str());
  tryState = Try::Trying;
  tryStartedAt = millis();
  Serial.printf("[setup] trying \"%s\"\n", pendSsid.c_str());
}

void handleStatus() {
  const char* st = tryState == Try::Ok ? "ok" : tryState == Try::Fail ? "fail" :
                   tryState == Try::Trying ? "trying" : "idle";
  String j = String("{\"state\":\"") + st + "\",\"reason\":\"" + tryReason + "\",\"id\":\"" + deviceId + "\"}";
  server.sendHeader("Cache-Control", "no-store");
  server.send(200, "application/json", j);
}

void handleCaptive() {
  // Any unknown URL (phone captive-portal checks included) -> setup page
  server.sendHeader("Location", "http://192.168.4.1/", true);
  server.send(302, "text/plain", "");
}

void enterSetup(uint8_t returnIndex) {
  Serial.println("[setup] starting Wi-Fi setup");
  setupReturnIndex = returnIndex;
  mode = Mode::Setup;
  tryState = Try::Idle;
  tryReason = "";
  setupStartedAt = millis();

  mqttStop();
  WiFi.disconnect(false);
  WiFi.persistent(false);
  WiFi.mode(WIFI_AP_STA);
  String ap = "PlantBuddy-" + hexId;
  WiFi.softAP(ap.c_str(), nullptr, 1);          // open hotspot on channel 1, only up for 5 min
  WiFi.setTxPower(WIFI_TX_POWER);
  delay(100);
  dns.setErrorReplyCode(DNSReplyCode::NoError);
  dns.start(53, "*", WiFi.softAPIP());

  pairingKey();                                  // radio is on now -> good randomness
  scanNetworks();

  static bool routesAdded = false;
  if (!routesAdded) {
    server.on("/", HTTP_GET, handleRoot);
    server.on("/save", HTTP_POST, handleSave);
    server.on("/status", HTTP_GET, handleStatus);
    server.onNotFound(handleCaptive);
    routesAdded = true;
  }
  server.begin();
  Serial.printf("[setup] hotspot \"%s\" at %s  id=%s\n",
                ap.c_str(), WiFi.softAPIP().toString().c_str(), deviceId.c_str());
}

void leaveSetup(const char* why) {
  Serial.printf("[setup] closing: %s\n", why);
  server.stop();
  dns.stop();
  WiFi.softAPdisconnect(true);
  mode = Mode::Normal;
  Serial.println("[setup] closed");

  if (WiFi.status() == WL_CONNECTED) {
    WiFi.mode(WIFI_STA);
    wifiReported = false;
  } else {
    WiFi.disconnect(true);
    startWifiBackground();
  }
  colorIndex = setupReturnIndex;
  fadeTo(PALETTE[colorIndex], 400);
  bleSetInfo();                         // plant name may have changed
  bleSetState(true, true);
  lastActivity = millis();
}

void setupLoop() {
  dns.processNextRequest();
  server.handleClient();

  // Connection attempt started from the page
  if (tryState == Try::Trying) {
    if (WiFi.status() == WL_CONNECTED) {
      wifiSsid = pendSsid; wifiPass = pendPass;
      prefs.putString("ssid", wifiSsid);
      prefs.putString("pass", wifiPass);
      tryState = Try::Ok;
      tryDoneAt = millis();
      Serial.printf("[setup] connected, IP %s - saved\n", WiFi.localIP().toString().c_str());
      flash({0, 255, 0}, 3);
      showColor({0, 120, 0});                    // steady green until the hotspot closes
    } else if (millis() - tryStartedAt > WIFI_TRY_MS) {
      wl_status_t s = WiFi.status();
      tryReason = s == WL_NO_SSID_AVAIL ? "Network not found. Is it 2.4 GHz and in range?"
                                        : "Wrong password, or the router refused the connection.";
      WiFi.disconnect(false);                    // stop retrying, keep the hotspot
      tryState = Try::Fail;
      Serial.printf("[setup] failed (status %d)\n", (int)s);
      flash({255, 0, 0}, 3);
    }
  }

  if (tryState == Try::Ok && millis() - tryDoneAt > AP_LINGER_MS) {
    leaveSetup("connected");
    return;
  }

  // Holding the plant for 3 s cancels setup (a short touch or wire glitch doesn't)
  static uint32_t holdStart = 0;
  if (touched()) {
    if (holdStart == 0) holdStart = millis();
    if (millis() - holdStart >= OFF_PRESS_MS) {
      holdStart = 0;
      waitForRelease();
      leaveSetup("cancelled by 3 s hold");
      return;
    }
  } else {
    holdStart = 0;
  }

  if (millis() - setupStartedAt > SETUP_TIMEOUT_MS) {
    Serial.println("[setup] timed out");
    server.stop(); dns.stop(); WiFi.softAPdisconnect(true);
    colorIndex = setupReturnIndex;
    goToSleep();
  }

  static uint32_t lastLog = 0;
  if (millis() - lastLog > 10000) {
    lastLog = millis();
    Serial.printf("[setup] waiting... phones on hotspot: %d, %lus left\n", WiFi.softAPgetStationNum(),
                  (unsigned long)((SETUP_TIMEOUT_MS - (millis() - setupStartedAt)) / 1000));
  }

  // Slow blue "breathing" so you can see it's in setup mode
  if (tryState != Try::Ok) {
    float ph = (millis() % 3000) / 3000.0f * 2 * PI;
    uint8_t v = 20 + (uint8_t)(200 * (1 - cosf(ph)) / 2);
    showColor({0, 0, v});
  }
  delay(2);
}

// ---------- First start after an update ----------
// Light off, no Bluetooth: join Wi-Fi, reach the cloud, report the new version, then
// confirm the image and go back to sleep. If it can't, the image stays unconfirmed
// and the bootloader rolls back to the previous firmware at the next wake.
void verifyNewFirmware() {
  Serial.printf("\n[ota] started firmware %s, checking it\n", FW_VERSION);
  bool ok = false;
  if (hasWifi()) {
    startWifiBackground();
    uint32_t t0 = millis();
    while (millis() - t0 < OTA_VERIFY_MS) {
      if (WiFi.status() == WL_CONNECTED) {
        if (!cloudConfigured()) { ok = true; break; }
        mqttStart();
        if (mqttUp) { ok = true; break; }
      }
      delay(50);
    }
  }
  if (ok) {
    markAppValid();
    delay(300);                         // let the connect settle before publishing
  } else {
    Serial.println("[ota] new firmware could not get online - it will roll back");
  }
  savedIndex = colorIndex;
  goToSleep();                          // publishes state (new "fw") + asleep, then sleeps
}

// ---------- Main ----------
uint8_t  tapCount = 0;
uint32_t firstTapAt = 0;
uint8_t  burstStartIndex = 0;

void setup() {
  Serial.begin(115200);
  setCpuFrequencyMhz(80);               // lowest speed that still allows Wi-Fi
  pinMode(PIN_TOUCH, INPUT_PULLDOWN);
  touchState = touchRaw();
  analogReadResolution(12);

  for (uint8_t pin : {PIN_R, PIN_G, PIN_B}) ledcAttach(pin, PWM_FREQ, PWM_BITS);
  showColor({0, 0, 0});

  loadIdentity();
  loadCloudLogin();
  otaLoadHistory();

  if (otaRestartMagic == OTA_MAGIC && esp_reset_reason() == ESP_RST_SW) {
    otaRestartMagic = 0;
    colorIndex = otaRestartIndex % PALETTE_SIZE;
    verifyNewFirmware();                // never returns: confirms (or not) and sleeps
  }
  otaRestartMagic = 0;

  colorIndex = savedIndex % PALETTE_SIZE;
  poweredOn = esp_reset_reason() != ESP_RST_DEEPSLEEP;   // switch on / reset, not a wake from sleep
  if (poweredOn) colorIndex = 0;        // fresh power-on: start on red

  if (batteryLow()) lowBatteryWarning();

  Serial.printf("\nPlant Buddy %s  id=%s  name=\"%s\"  wifi=\"%s\"\n",
                FW_VERSION, deviceId.c_str(), plantName.c_str(), wifiSsid.c_str());

  if (poweredOn && !hasWifi()) {        // first time: go straight to setup
    waitForRelease();
    enterSetup(colorIndex);
    bleStart();
    return;
  }

  // Radios first, so the app hears about the wake as soon as possible, even while the
  // plant is still being held. The waking touch is ignored when it is let go (loop()).
  startWifiBackground();
  bleStart();
  Serial.printf("[wake] radios started %lu ms after start\n", (unsigned long)millis());
  wakePressHeld = touched();
  fadeTo(PALETTE[colorIndex], 400);
  lastActivity = millis();
}

// Wi-Fi and cloud housekeeping. Also runs while the plant is being held, so a long
// cuddle never delays the "online" message. Returns true if it opened the setup portal.
bool serviceNetwork(bool allowSetup) {
  if (mqttFresh) {
    mqttFresh = false;
    if (!onlineAtMs) onlineAtMs = millis();
    publish("status", "online", 1, true);
    publishState(true);
    markAppValid();
    Serial.printf("[mqtt] connected, publishing to %s* (%lu ms after start)\n", topicBase.c_str(), (unsigned long)millis());
  }

  if (hasWifi() && !wifiReported) {
    if (WiFi.status() == WL_CONNECTED) {
      wifiReported = true;
      if (!wifiAtMs) wifiAtMs = millis();
      Serial.printf("[wifi] connected to \"%s\", IP %s, RSSI %d (%lu ms after start)\n",
                    wifiSsid.c_str(), WiFi.localIP().toString().c_str(), WiFi.RSSI(), (unsigned long)millis());
      if (cloudConfigured()) mqttStart();
      else Serial.println("[mqtt] no cloud login saved (flash once over USB with secrets.h) - cloud disabled");
    } else if (allowSetup && poweredOn && !bootFallbackDone && millis() - wifiStartedAt > WIFI_BOOT_WAIT_MS) {
      bootFallbackDone = true;          // only once, right after the switch is turned on
      Serial.println("[wifi] saved network not reachable -> setup");
      enterSetup(colorIndex);
      return true;
    }
  }
  return false;
}

void loop() {
  if (mode == Mode::Setup) { setupLoop(); return; }

  if (touched()) {
    // A quick tap changes the colour when it is let go. Holding longer is a cuddle:
    // Buddy giggles (again every few seconds while held) and the colour stays.
    uint32_t pressStart = millis();
    uint32_t nextCuddle = pressStart + TAP_MAX_MS;
    while (touched()) {
      lastActivity = millis();
      if (millis() >= nextCuddle) {
        sendCuddle();
        nextCuddle = millis() + CUDDLE_REPEAT_MS;
      }
      serviceNetwork(false);
      delay(10);
    }
    if (wakePressHeld) {                // the touch that woke it only turns the light on
      wakePressHeld = false;
      return;
    }
    uint32_t now = millis();
    if (now - pressStart > TAP_MAX_MS) {
      tapCount = 0;                     // a cuddle: not a setup tap, and no colour change
      return;
    } else {
      // count quick taps for the setup gesture
      if (tapCount == 0 || now - firstTapAt > SETUP_TAP_WINDOW) {
        tapCount = 0;
        firstTapAt = now;
        burstStartIndex = colorIndex;
      }
      tapCount++;
      if (tapCount >= SETUP_TAPS) {
        tapCount = 0;
        flash({0, 0, 255}, 2);
        enterSetup(burstStartIndex);    // come back to the colour from before the taps
        return;
      }
    }

    colorIndex = (colorIndex + 1) % PALETTE_SIZE;
    fadeTo(PALETTE[colorIndex], 150);
    touchSeq++;
    bleSetState(true, true);
    publishTouch();
    lastActivity = millis();
  } else {
    wakePressHeld = false;              // the waking touch was already let go
  }

  if (serviceNetwork(true)) return;     // switched to the setup portal

  if (millis() - lastActivity >= IDLE_SLEEP_MS) {
    if (batteryLow()) lowBatteryWarning();
    goToSleep();
  }

  delay(5);
}
