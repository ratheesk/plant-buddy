/*
 * Plant Buddy - wiring test.
 *
 * 1. Lights each pin ON ITS OWN for 1.5 s: GPIO5 -> GPIO6 -> GPIO7, then repeats.
 *    Write down which colour you see for each pin.
 * 2. Prints the TTP223 output (GPIO3) to Serial Monitor (115200).
 *    It should print "touch: 0" normally and "touch: 1" while you touch.
 *
 * Arduino IDE: Tools -> USB CDC On Boot -> Enabled (or Serial Monitor stays empty).
 */

const uint8_t PIN_TOUCH = 3;
const uint8_t PINS[3] = {5, 6, 7};

void allOff() {
  for (uint8_t p : PINS) digitalWrite(p, HIGH);   // common anode: HIGH = off
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_TOUCH, INPUT);
  for (uint8_t p : PINS) pinMode(p, OUTPUT);
  allOff();
}

void loop() {
  for (uint8_t i = 0; i < 3; i++) {
    allOff();
    digitalWrite(PINS[i], LOW);                     // LOW = this colour on
    Serial.print("GPIO"); Serial.print(PINS[i]); Serial.println(" is ON now - what colour?");
    unsigned long t = millis();
    while (millis() - t < 1500) {
      Serial.print("  touch: "); Serial.println(digitalRead(PIN_TOUCH));
      delay(250);
    }
  }
  allOff();
  Serial.println("all OFF - LED should be dark");
  delay(1500);
}
