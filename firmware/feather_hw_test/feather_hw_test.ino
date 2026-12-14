// FloodSense - Zone 1 HARDWARE CHECK (no WiFi). Board: "Cytron Maker Feather AIoT S3", USB CDC On Boot: Enabled.
// Open Serial Monitor at 115200 baud. Every second it prints every sensor plus a hint if something looks mis-wired.
// Type a letter + Enter in the Serial Monitor:
//   l = toggle road-block LED (GPIO47)      b = buzzer tone 2 kHz for 1 s (works for passive AND most active buzzers)
//   d = buzzer pin plain HIGH for 3 s (beeps only if the buzzer is ACTIVE -> set BUZZER_ACTIVE = true in the main sketch)
//   p = pause / resume printing             h = help

const int VP_EN_PIN  = 11;   // onboard: powers the RGB LED
const int BUZZER_PIN = 39;   // bb1 j13 -> bb3 f2 -> buzzer + (g2)
const int LED_PIN    = 47;   // bb1 j10 -> j23 -> 220R -> LED (g25 / g28)
const int EC_PIN = 6, IR_PIN = 5, RAIN_PIN = 4, TURBIDITY_PIN = 7, PH_PIN = 8;   // A2, A3, A4, A5, MO
const int TRIG_A = 14, ECHO_A = 48;   // bb1 j8 / divider -> j11
const int TRIG_C = 21, ECHO_C = 38;   // via bb3: a15 -> j9 / divider a6 -> j12

bool ledOn = false, paused = false;

float distanceCm(int trig, int echo) {
  digitalWrite(trig, LOW);  delayMicroseconds(2);
  digitalWrite(trig, HIGH); delayMicroseconds(10);
  digitalWrite(trig, LOW);
  unsigned long d = pulseIn(echo, HIGH, 30000UL);
  return d == 0 ? -1 : d * 0.0343f / 2.0f;
}

int mv(int pin) {                       // averaged pin voltage in mV (what the GPIO actually sees)
  uint32_t s = 0;
  for (int i = 0; i < 8; i++) s += analogReadMilliVolts(pin);
  return s / 8;
}

const char* distHint(float d) {
  if (d < 0)  return "NO ECHO -> check VCC/GND, TRIG wire, ECHO divider + jumper to GPIO";
  if (d < 3)  return "too close (<3 cm blind zone)";
  if (d > 400) return "out of range";
  return "OK";
}

const char* dividerHint(int m) {        // pH / turbidity: 5 V signal through 10k/20k divider
  if (m < 50)   return "~0 V -> board unpowered (5 V rail?) or Po/A wire not in divider input row";
  if (m > 3050) return "AT ADC MAX -> GND missing? (or divider missing / sensor not grounded)";
  return "OK";
}

void help() {
  Serial.println(F("\nCommands: l = LED toggle | b = buzzer tone 1 s | d = buzzer pin HIGH 3 s | p = pause | h = help\n"));
}

void setup() {
  Serial.begin(115200);
  delay(1500);                          // give USB serial time to connect
  pinMode(VP_EN_PIN, OUTPUT); digitalWrite(VP_EN_PIN, HIGH);
  pinMode(TRIG_A, OUTPUT); pinMode(ECHO_A, INPUT);
  pinMode(TRIG_C, OUTPUT); pinMode(ECHO_C, INPUT);
  pinMode(RAIN_PIN, INPUT); pinMode(IR_PIN, INPUT);
  pinMode(LED_PIN, OUTPUT);
  analogReadResolution(12);

  Serial.println(F("\n=== FloodSense Zone 1 hardware check ==="));
  Serial.println(F("Boot test: RGB blue, road-block LED ON 1 s, buzzer beep..."));
  rgbLedWrite(RGB_BUILTIN, 0, 0, 80);
  digitalWrite(LED_PIN, HIGH);
  tone(BUZZER_PIN, 2000, 300);
  delay(1000);
  digitalWrite(LED_PIN, LOW);
  rgbLedWrite(RGB_BUILTIN, 0, 30, 0);
  help();
}

void handleSerial() {
  while (Serial.available()) {
    char c = tolower(Serial.read());
    if (c == 'l') {
      ledOn = !ledOn; digitalWrite(LED_PIN, ledOn ? HIGH : LOW);
      Serial.printf(">> LED %s (if it stays dark: LED reversed? 220R in h23-h25? jumper j10->j23?)\n", ledOn ? "ON" : "OFF");
    } else if (c == 'b') {
      Serial.println(F(">> buzzer tone 2 kHz, 1 s"));
      tone(BUZZER_PIN, 2000, 1000); delay(1100);
    } else if (c == 'd') {
      Serial.println(F(">> buzzer pin HIGH for 3 s (pin-39 indicator must light; beep = ACTIVE buzzer, click/silence = PASSIVE)"));
      noTone(BUZZER_PIN);
      delay(50);                         // let the tone task finish detaching the pin before we take it over
      pinMode(BUZZER_PIN, OUTPUT);
      digitalWrite(BUZZER_PIN, HIGH);
      delay(3000);
      digitalWrite(BUZZER_PIN, LOW);
      Serial.println(F(">> buzzer pin LOW"));
    } else if (c == 'p') {
      paused = !paused; Serial.println(paused ? F(">> paused") : F(">> resumed"));
    } else if (c == 'h') {
      help();
    }
  }
}

void loop() {
  handleSerial();
  static unsigned long last = 0;
  if (paused || millis() - last < 1000) return;
  last = millis();

  float dA = distanceCm(TRIG_A, ECHO_A); delay(60);
  float dC = distanceCm(TRIG_C, ECHO_C);
  int turb = mv(TURBIDITY_PIN), ph = mv(PH_PIN), ec = mv(EC_PIN);
  bool wet = digitalRead(RAIN_PIN) == LOW, obj = digitalRead(IR_PIN) == LOW;

  Serial.println(F("------------------------------------------------------------"));
  Serial.printf("Ultrasonic A : %6.1f cm   %s\n", dA, distHint(dA));
  Serial.printf("Ultrasonic C : %6.1f cm   %s\n", dC, distHint(dC));
  Serial.printf("Turbidity    : %4d mV at GPIO7 (x1.5 = %4.2f V)  %s\n", turb, turb * 1.5f / 1000, dividerHint(turb));
  Serial.printf("pH           : %4d mV at GPIO8 (direct, ~pH %.1f uncalibrated; pH7 ~1500 mV)  %s\n", ph, 7.0f + (1500 - ph) / 177.5f,
                ph < 50 ? "~0 V -> blue wire not in GPIO8 row / board unpowered" : ph > 3050 ? "AT ADC MAX -> check wiring" : "OK");
  Serial.printf("EC (K=1)     : %4d mV at GPIO6 (~%.2f mS/cm, TDS ~%.0f ppm)  %s\n", ec, ec / 164.0f, ec / 164.0f * 500,
                ec < 20     ? "(~0 is normal in AIR; dip probe in water -> should rise)"
                : ec > 3050 ? "AT ADC MAX -> is the EC board on a7? (a DS18B20 temp probe here reads ~3.1 V)" : "OK");
  Serial.printf("Rain         : %s   (spray plate -> WET; never changes? turn the blue pot)\n", wet ? "WET" : "dry");
  Serial.printf("IR           : %s   (hand 3 cm in front -> OBJECT; turn the pot if stuck)\n", obj ? "OBJECT" : "clear");
  if (turb > 3050 && ph > 3050 && ec > 3050 && dA < 0 && dC < 0) {
    Serial.println(F("!! ALL analog pins at max + no ultrasonic echo -> sensors have NO GROUND."));
    Serial.println(F("!! Check: a4 (GND) -> left - rail jumper, Feather seated with GND on row 4,"));
    Serial.println(F("!! GND bridge left - <-> right -, and split rails (break in the middle of the rail lines)."));
  }
}
