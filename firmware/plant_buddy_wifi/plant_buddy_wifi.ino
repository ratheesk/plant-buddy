/*
 * Plant Buddy (Wi-Fi) - touch the plant, change the light colour,
 * and (from phase 2) tell the phone app about it.
 *
 * Board : ESP32-C3 SuperMini  (Arduino core for ESP32 v3.x / v4.x)
 * Parts : TTP223 touch module, common-ANODE RGB LED, 18650 + TP4056
 * Same wiring as firmware/plant_buddy - no hardware changes.
 *
 * Controls (touch the plant / electrode):
 *   touch                -> next colour (it then stays on that colour)
 *   hold 3 s             -> turn off (deep sleep)
 *   5 quick taps (< 3 s) -> Wi-Fi setup mode (light breathes blue)
 *   no touch 2 min       -> fades out and sleeps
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
 * Phase 1 of docs/PWA_PLAN.md: device ID + pairing key, Wi-Fi setup.
 * MQTT (phase 2) and OTA (phase 4) come next.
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
#include "setup_page.h"

#define FW_VERSION "1.1.0-wifi"

// ---------- Pins ----------
constexpr uint8_t PIN_TOUCH = 3;   // TTP223 I/O (must be GPIO0-5 for deep-sleep wake)
constexpr uint8_t PIN_BATT  = 0;   // middle of 100k/100k divider from battery
constexpr uint8_t PIN_R     = 5;   // RGB LED red cathode (via resistor)
constexpr uint8_t PIN_G     = 6;   // green cathode
constexpr uint8_t PIN_B     = 7;   // blue cathode

// ---------- Settings ----------
constexpr bool     COMMON_ANODE     = true;
constexpr uint8_t  BRIGHTNESS       = 255;
constexpr uint32_t OFF_PRESS_MS     = 3000;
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

  WiFi.disconnect(true);
  WiFi.mode(WIFI_OFF);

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

// ---------- Normal Wi-Fi (background, never blocks the light) ----------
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

  colorIndex = savedIndex % PALETTE_SIZE;
  poweredOn = esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_UNDEFINED;
  if (poweredOn) colorIndex = 0;        // fresh power-on: start on red

  if (batteryLow()) lowBatteryWarning();

  waitForRelease();                     // the waking touch only turns the light on
  Serial.printf("\nPlant Buddy %s  id=%s  name=\"%s\"  wifi=\"%s\"\n",
                FW_VERSION, deviceId.c_str(), plantName.c_str(), wifiSsid.c_str());

  if (poweredOn && !hasWifi()) {        // first time: go straight to setup
    enterSetup(colorIndex);
    return;
  }

  fadeTo(PALETTE[colorIndex], 400);
  startWifiBackground();
  lastActivity = millis();
}

void loop() {
  if (mode == Mode::Setup) { setupLoop(); return; }

  if (touched()) {
    uint32_t pressStart = millis();
    while (touched()) {
      if (millis() - pressStart >= OFF_PRESS_MS) goToSleep();
      delay(10);
    }
    // count quick taps for the setup gesture
    uint32_t now = millis();
    if (tapCount == 0 || now - firstTapAt > SETUP_TAP_WINDOW) {
      tapCount = 0;
      firstTapAt = now;
      burstStartIndex = colorIndex;
    }
    tapCount++;
    if (tapCount >= SETUP_TAPS) {
      tapCount = 0;
      flash({0, 0, 255}, 2);
      enterSetup(burstStartIndex);      // come back to the colour from before the taps
      return;
    }

    colorIndex = (colorIndex + 1) % PALETTE_SIZE;
    fadeTo(PALETTE[colorIndex], 150);
    lastActivity = millis();
  }

  // Background Wi-Fi status (phase 2 will publish to MQTT here)
  if (hasWifi() && !wifiReported) {
    if (WiFi.status() == WL_CONNECTED) {
      wifiReported = true;
      Serial.printf("[wifi] connected to \"%s\", IP %s, RSSI %d\n",
                    wifiSsid.c_str(), WiFi.localIP().toString().c_str(), WiFi.RSSI());
    } else if (poweredOn && !bootFallbackDone && millis() - wifiStartedAt > WIFI_BOOT_WAIT_MS) {
      bootFallbackDone = true;          // only once, right after the switch is turned on
      Serial.println("[wifi] saved network not reachable -> setup");
      enterSetup(colorIndex);
      return;
    }
  }

  if (millis() - lastActivity >= IDLE_SLEEP_MS) {
    if (batteryLow()) lowBatteryWarning();
    goToSleep();
  }

  delay(5);
}
