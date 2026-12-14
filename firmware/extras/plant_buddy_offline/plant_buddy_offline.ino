/*
 * Plant Buddy - touch the plant, change the light colour.
 *
 * Board : ESP32-C3 SuperMini  (Arduino core for ESP32 v3.x)
 * Parts : TTP223 touch module, common-ANODE RGB LED, 18650 + TP4056
 *
 * Controls (touch the plant / electrode):
 *   touch          -> next colour (it then stays on that colour)
 *   hold 3 s       -> turn off (deep sleep)
 *   no touch 2 min -> fades out and sleeps
 *   any touch while asleep -> wakes up with the last colour
 */

#include <Arduino.h>
#include "esp_sleep.h"
#include "esp_idf_version.h"

// ---------- Pins ----------
constexpr uint8_t PIN_TOUCH = 3;   // TTP223 I/O (must be GPIO0-5 for deep-sleep wake)
constexpr uint8_t PIN_BATT  = 0;   // middle of 100k/100k divider from battery
constexpr uint8_t PIN_R     = 5;   // RGB LED red cathode (via resistor)
constexpr uint8_t PIN_G     = 6;   // green cathode
constexpr uint8_t PIN_B     = 7;   // blue cathode

// ---------- Settings ----------
constexpr bool     COMMON_ANODE    = true;    // false if you use a common-cathode LED
constexpr uint8_t  BRIGHTNESS      = 255;     // 0-255 overall brightness limit
constexpr uint32_t OFF_PRESS_MS    = 3000;
constexpr uint32_t IDLE_SLEEP_MS   = 2UL * 60UL * 1000UL;
constexpr uint32_t DEBOUNCE_MS    = 50;      // touch must last this long to count
constexpr uint16_t LOW_BATT_MV     = 3300;    // below this: blink red and sleep
constexpr bool     HAS_BATT_DIVIDER = true;   // false if you skipped the 100k/100k divider on GPIO0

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

// ---------- Power ----------
uint16_t batteryMilliVolts() {
  uint32_t sum = 0;
  for (int i = 0; i < 8; i++) sum += analogReadMilliVolts(PIN_BATT);
  return (sum / 8) * 2;  // divider halves the voltage
}

// The 100k/100k divider is optional. Without it GPIO0 reads near 0 V, which
// would look like a flat battery and send the board straight back to sleep.
bool batteryLow() {
  if (!HAS_BATT_DIVIDER) return false;
  uint16_t mv = batteryMilliVolts();
  if (mv < 2500) return false;   // no divider fitted -> skip the check
  return mv < LOW_BATT_MV;
}

// Debounced touch: the pin must stay at a new level for DEBOUNCE_MS before we
// believe it. This ignores short glitches/noise on the wire to the plant, which
// otherwise look like taps and make the colour change by itself.
bool     touchState    = false;
uint32_t touchChangeAt = 0;

bool touchRaw() { return digitalRead(PIN_TOUCH) == HIGH; }

bool touched() {
  bool raw = touchRaw();
  if (raw == touchState) {
    touchChangeAt = millis();                     // nothing new
  } else if (millis() - touchChangeAt >= DEBOUNCE_MS) {
    touchState = raw;                             // stable long enough -> accept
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
  for (int i = 0; i < 3; i++) {
    showColor({255, 0, 0}); delay(200);
    showColor({0, 0, 0});   delay(200);
  }
  goToSleep();
}

// ---------- Main ----------
void setup() {
  setCpuFrequencyMhz(80);  // plenty for this, saves battery
  pinMode(PIN_TOUCH, INPUT_PULLDOWN);   // reads "not touched" if the wire is loose
  touchState = touchRaw();              // a touch that woke us counts as held right away
  analogReadResolution(12);

  for (uint8_t pin : {PIN_R, PIN_G, PIN_B}) ledcAttach(pin, PWM_FREQ, PWM_BITS);
  showColor({0, 0, 0});

  colorIndex = savedIndex % PALETTE_SIZE;
  if (esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_UNDEFINED) {
    colorIndex = 0;                     // fresh power-on: start on red
  }

  if (batteryLow()) lowBatteryWarning();

  // The touch that woke us only turns the light on - it shouldn't also change colour.
  waitForRelease();

  fadeTo(PALETTE[colorIndex], 400);
  lastActivity = millis();
}

void loop() {
  if (touched()) {
    uint32_t pressStart = millis();
    while (touched()) {                          // wait for release
      if (millis() - pressStart >= OFF_PRESS_MS) goToSleep();
      delay(10);
    }
    // Any touch shorter than 3 s = one step to the next colour, then it stays.
    colorIndex = (colorIndex + 1) % PALETTE_SIZE;
    fadeTo(PALETTE[colorIndex], 150);
    lastActivity = millis();
  }

  if (millis() - lastActivity >= IDLE_SLEEP_MS) {
    if (batteryLow()) lowBatteryWarning();
    goToSleep();
  }

  delay(5);
}
