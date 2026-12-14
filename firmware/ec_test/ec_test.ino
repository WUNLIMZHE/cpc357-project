// FloodSense - Gravity EC Meter (K=1) V2 TEST. Board: "Cytron Maker Feather AIoT S3", USB CDC On Boot: Enabled.
// Wiring (same as main sketch): EC board A -> GPIO6 (A2), + -> 3V3 rail, - -> GND rail. No divider (3.3 V powered).
// Serial Monitor 115200 baud, line ending "Newline". Uses the SAME formula as feather_zone1.ino (DFRobot_EC library).
//
// TEST CASES (rinse + shake the probe dry between each one):
//   T1 Probe in AIR             -> ~0-20 mV,  EC ~0.00 mS/cm        (higher = board/wiring noise or wet probe)
//   T2 Distilled / RO water     -> < ~10 mV,  EC < 0.05 mS/cm
//   T3 Tap water (Malaysia)     -> ~15-80 mV, EC ~0.1-0.5 mS/cm, TDS ~50-250 ppm
//   T4 1413 uS/cm buffer        -> ~230 mV,   EC ~1.41 mS/cm       -> type 'c' here to calibrate K
//      OR 12.88 mS/cm buffer    -> ~2110 mV,  EC ~12.9 mS/cm       -> type 'c' here (auto-detects which buffer)
//   T5 Tap water + pinch of salt-> rises clearly (several hundred mV) and keeps rising as you add salt
//   T6 Muddy water (soil)       -> higher than plain tap water (dissolved minerals) -> TDS > 500 ppm triggers MUD alert
//   T7 Stability                -> probe still in one liquid: "spread" should stay < ~10 mV
//   T8 Unplug A wire            -> reading should jump/drift (proves you are actually reading the EC board)
//
// Commands: c = calibrate (1413 or 12.88 buffer)  k = reset K to 1.0   t25.5 = set water temp (C)
//           m = reset min/max                   p = pause/resume     h = help

const int EC_PIN = 6;          // A2
const int VP_EN_PIN = 11;      // onboard RGB power

float kValue = 1.0f;           // copy the calibrated value into EC_K in feather_zone1.ino
float tempC  = 25.0f;          // no temp probe -> set it manually with t<value>
bool  paused = false;

const int HIST = 10;
float hist[HIST]; int histN = 0, histI = 0;
float minMv = 1e9, maxMv = -1;

float readMv() {                                   // 32-sample average, calibrated ADC
  uint32_t s = 0;
  for (int i = 0; i < 32; i++) { s += analogReadMilliVolts(EC_PIN); delay(2); }
  return s / 32.0f;
}

float rawEc(float mv) { return 1000.0f * mv / 820.0f / 200.0f; }          // mS/cm before K & temp (= mV / 164)
float ecMsCm(float mv) { return rawEc(mv) * kValue / (1.0f + 0.0185f * (tempC - 25.0f)); }

void help() {
  Serial.println(F("\nCommands: c = calibrate (probe in 1413 or 12.88 buffer) | k = K back to 1.0 | t25.5 = set temp C"));
  Serial.println(F("          m = reset min/max | p = pause | h = help\n"));
}

void calibrate() {
  float mv = readMv();
  float raw = rawEc(mv);
  float buf;                                       // auto-detect which standard the probe is in (K~1)
  if (mv >= 100 && mv <= 400)        buf = 1.413f; // 1413 uS/cm  -> ~230 mV
  else if (mv >= 1500 && mv <= 2900) buf = 12.88f; // 12.88 mS/cm -> ~2110 mV
  else {
    Serial.printf(">> CAL REJECTED: %.0f mV. Expected ~230 mV (1413 uS/cm) or ~2110 mV (12.88 mS/cm). Probe fully in buffer?\n", mv);
    return;
  }
  kValue = buf * (1.0f + 0.0185f * (tempC - 25.0f)) / raw;
  Serial.printf(">> CAL OK (%.3f mS/cm buffer): %.0f mV -> K = %.3f   (put  const float EC_K = %.3f;  in feather_zone1.ino)\n",
                buf, mv, kValue, kValue);
  if (kValue < 0.7f || kValue > 1.3f) Serial.println(F(">> WARNING: K far from 1.0 -> old/contaminated buffer, dirty probe or wrong board?"));
}

void handleSerial() {
  if (!Serial.available()) return;
  String line = Serial.readStringUntil('\n'); line.trim();
  if (line.length() == 0) return;
  char c = tolower(line[0]);
  if (c == 'c') calibrate();
  else if (c == 'k') { kValue = 1.0f; Serial.println(F(">> K reset to 1.000")); }
  else if (c == 't') {
    float t = line.substring(1).toFloat();
    if (t > 0 && t < 60) { tempC = t; Serial.printf(">> water temp = %.1f C\n", tempC); }
    else Serial.println(F(">> usage: t25.5"));
  }
  else if (c == 'm') { minMv = 1e9; maxMv = -1; histN = histI = 0; Serial.println(F(">> min/max reset")); }
  else if (c == 'p') { paused = !paused; Serial.println(paused ? F(">> paused") : F(">> resumed")); }
  else if (c == 'h') help();
}

const char* hint(float mv, float ecMs) {
  if (mv > 3050)   return "AT ADC MAX -> A wire on wrong pin, or board powered from 5 V?";
  if (mv < 20)     return "~0: AIR / distilled water (if probe IS in tap water: BNC loose, A wire, or board unpowered)";
  if (ecMs < 0.6f) return "tap-water range";
  if (ecMs < 2.0f) return "~buffer / mineral water range";
  return "salty / muddy (high EC)";
}

void setup() {
  Serial.begin(115200);
  delay(1500);
  pinMode(VP_EN_PIN, OUTPUT); digitalWrite(VP_EN_PIN, HIGH);
  analogReadResolution(12);
  analogSetPinAttenuation(EC_PIN, ADC_11db);       // full 0-3.1 V range
  rgbLedWrite(RGB_BUILTIN, 0, 30, 0);
  Serial.println(F("\n=== FloodSense Gravity EC (K=1) test ==="));
  help();
}

void loop() {
  handleSerial();
  static unsigned long last = 0;
  if (paused || millis() - last < 1000) return;
  last = millis();

  float mv = readMv();
  float ec = ecMsCm(mv);
  hist[histI] = mv; histI = (histI + 1) % HIST; if (histN < HIST) histN++;
  float lo = 1e9, hi = -1;
  for (int i = 0; i < histN; i++) { lo = min(lo, hist[i]); hi = max(hi, hist[i]); }
  minMv = min(minMv, mv); maxMv = max(maxMv, mv);

  Serial.printf("EC %6.1f mV | %6.3f mS/cm = %6.0f uS/cm | TDS %5.0f ppm | spread(10s) %4.0f mV | min %4.0f max %4.0f | K %.3f T %.1fC | %s\n",
                mv, ec, ec * 1000, ec * 500, hi - lo, minMv, maxMv, kValue, tempC, hint(mv, ec));
}
