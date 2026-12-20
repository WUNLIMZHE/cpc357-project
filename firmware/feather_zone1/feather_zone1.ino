/*
 * FloodSense - Zone 1 node (Maker Feather AIoT S3)
 * Containers A (upstream, dirty) and C (flood zone, clean)
 * Based on CPC357 Lab Sheet 5 (PubSubClient + WiFi template)
 */
#include <PubSubClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#define THINGNAME "FloodSense-Feather-Zone1-GroupL"

// ---------------- Pin configuration (Maker Feather AIoT S3, see Section 3.3) ----------------
const int VP_EN_PIN     = 11;  // [FloodSense] onboard: enables Vperipheral rail (RGB status LED)
const int BUZZER_PIN    = 39;  // right row 13 (j13) -> bb3 f2, EXTERNAL buzzer on breadboard 3 (onboard GPIO12 not used)
const int LED_PIN       = 47;  // right row 10 (j10) -> j23 -> 220R -> LED, road-block indicator
// RGB_BUILTIN (GPIO46, onboard RGB LED) is predefined by the board package
const int EC_PIN        = 6;   // A2  (left row 7)  ADC1, Gravity EC Meter K=1 V2 (3.3V powered, no divider)
const int IR_PIN        = 5;   // A3  (left row 8)  IR obstacle OUT
const int rainPin       = 4;   // A4  (left row 9)  Rain sensor D0 (same as lab)
const int TURBIDITY_PIN = 7;   // A5  (left row 10) ADC1, via 10k/20k divider
const int PH_PIN        = 8;   // MO  (left row 12) ADC1, Gravity pH V2 signal DIRECT (0-3.0 V, no divider)
const int TRIG_A = 14, ECHO_A = 48;  // right rows 8 / 11 (ECHO via 1k/2k divider)
const int TRIG_C = 21, ECHO_C = 38;  // right rows 9 / 12, wired through breadboard 3 (ECHO via 1k/2k divider)

// ---------------- Calibration (see Section 13) ----------------
const float SENSOR_HEIGHT_A_CM = 20.0;  // sensor face -> bottom of EMPTY container A
const float SENSOR_HEIGHT_C_CM = 20.0;  // sensor face -> bottom of EMPTY container C
const float MAX_LEVEL_A_CM     = 15.0;  // water height considered "100% / overflow" in A
const float MAX_LEVEL_C_CM     = 15.0;
const float DIV_RATIO          = 1.5;   // (R1+R2)/R2 for 10k/20k divider (turbidity)
const float PH_DIV_RATIO       = 1.0;   // pH wired direct (Gravity pH V2 output max 3.0 V)
const float TURB_CLEAN_V       = 3.30;  // turbidity sensor voltage (5V scale) in CLEAN water (measured 3.30 V on this rig)
const float TURB_FAULT_V       = 0.20;  // below this (5V scale) = wire off / no power -> no reading (check: unplug signal, read turbidity_v)
const float PH_NEUTRAL_V       = 1.50;  // pH board output at pH 7 (Gravity pH V2: ~1.50 V; calibrate with pH 7 buffer)
const float PH_SLOPE_V         = 0.1775; // volts per pH unit (Gravity pH V2 default: pH4 ~2.03 V, pH7 ~1.50 V)
const float PH_FAULT_V         = 0.20;  // below this = pH board unpowered -> no reading (pH 14 = ~0.26 V; check: unplug board VCC, read ph_v)
const float EC_K               = 1.0;   // EC cell constant (1413 uS/cm buffer: EC_K = 1.413 / reported mS/cm)
const float WATER_TEMP_C       = 25.0;  // water temperature used for EC compensation (no temperature probe)
const float LOCAL_FLOOD_PCT    = 70.0;  // [FloodSense] local fallback threshold

// [FloodSense] Buzzer type: false = passive piezo (needs tone), true = active buzzer (just HIGH).
// tone() also works on most active buzzers, so leave false if unsure.
const bool BUZZER_ACTIVE     = false;
const bool BUZZER_ACTIVE_LOW = false;   // true for 3-pin modules that sound when I/O = LOW

// WiFi configuration
const char* WIFI_SSID = "cslab";
const char* WIFI_PWD  = "aksesg31";

// MQTT configuration
const char* MQTT_SERVER       = "34.121.216.97";            // VM static external IP
// MQTT login (MQTT_USER / MQTT_PASSWORD) and the broker's CA certificate (MQTT_CA_CERT)
// come from secrets.h next to this sketch (git-ignored; copy secrets.h.example). The VM
// generates all three; print them with: terraform output -raw mqtt_device_setup_command
#if __has_include("secrets.h")
#include "secrets.h"
#else
#error "secrets.h not found: copy secrets.h.example to secrets.h and fill it in (see the comments there)"
#endif

const int   MQTT_PORT         = 8883;                        // MQTT over TLS (plain 1883 is closed)
const char* MQTT_TOPIC        = "floodsense/zone1/telemetry";
const char* MQTT_CMD_TOPIC    = "floodsense/zone1/cmd";      // [FloodSense]
const char* MQTT_STATUS_TOPIC = "floodsense/zone1/status";   // [FloodSense] LWT
const unsigned long PUBLISH_INTERVAL_MS = 5000;

char buffer[512] = "";   // Message buffer (bigger than lab: JSON payload)
WiFiClientSecure espClient;   // TLS: encrypts the traffic and checks the broker's certificate
PubSubClient client(espClient);

// [FloodSense] runtime state
bool cloudAlarm = false, cloudBarrier = false, muted = false;
bool localFlood = false;
unsigned long lastPublish = 0, lastReconnectAttempt = 0, lastBlink = 0;
bool blinkState = false;

// ---------------- WiFi (same as lab) ----------------
void setup_wifi() {
  delay(100);
  Serial.print("\nConnecting to ");
  Serial.print(WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PWD);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\nWiFi connected");
  Serial.print("IP address: ");
  Serial.println(WiFi.localIP());
}

// ---------------- [FloodSense] MQTT command callback ----------------
// VM publishes compact JSON e.g. {"alarm":1,"barrier":1,"mute":0,"reason":"FLOOD"}
void callback(char* topic, byte* payload, unsigned int length) {
  String msg;
  for (unsigned int i = 0; i < length; i++) msg += (char)payload[i];
  Serial.printf("Command on %s: %s\n", topic, msg.c_str());
  cloudAlarm   = msg.indexOf("\"alarm\":1")   >= 0;
  cloudBarrier = msg.indexOf("\"barrier\":1") >= 0;
  muted        = msg.indexOf("\"mute\":1")    >= 0;
}

// ---------------- Connect / reconnect to MQTT (non-blocking version of lab) ----------------
bool reconnect() {
  Serial.print("Attempting MQTT connection: ");
  // connect(id, user, pass, willTopic, willQos, willRetain, willMessage)
  if (client.connect(THINGNAME, MQTT_USER, MQTT_PASSWORD, MQTT_STATUS_TOPIC, 1, true, "offline")) {
    Serial.println("Connected to GCP MQTT");
    client.publish(MQTT_STATUS_TOPIC, "online", true);
    client.subscribe(MQTT_CMD_TOPIC);
  } else {
    Serial.print("Failed, rc = ");
    Serial.print(client.state());
    if (client.state() == 5) Serial.print(" (not authorised: check MQTT_USER / MQTT_PASSWORD in secrets.h)");
    if (client.state() == -2) {                       // TCP/TLS failed: say why (e.g. wrong CA certificate)
      char err[100];
      espClient.lastError(err, sizeof(err));
      Serial.printf(" (connection/TLS failed: %s)", err);
    }
    Serial.println(". Retrying in 5 seconds...");
  }
  return client.connected();
}

// ---------------- [FloodSense] Sensor helpers ----------------
float readDistanceCm(int trig, int echo) {          // median of 5 pings
  float s[5]; int n = 0;
  for (int i = 0; i < 5; i++) {
    digitalWrite(trig, LOW);  delayMicroseconds(2);
    digitalWrite(trig, HIGH); delayMicroseconds(10);
    digitalWrite(trig, LOW);
    unsigned long d = pulseIn(echo, HIGH, 30000UL);
    if (d > 0) s[n++] = d * 0.0343f / 2.0f;
    delay(10);
  }
  if (n == 0) return -1;
  for (int i = 1; i < n; i++) {                       // insertion sort
    float k = s[i]; int j = i - 1;
    while (j >= 0 && s[j] > k) { s[j + 1] = s[j]; j--; }
    s[j + 1] = k;
  }
  return s[n / 2];
}

float levelCm(float dist, float sensorHeight, float maxLevel) {
  if (dist < 0) return -1;                            // no echo
  return constrain(sensorHeight - dist, 0, maxLevel);
}

float readVolts(int pin) {                            // averaged, calibrated ADC (V)
  uint32_t mv = 0;
  for (int i = 0; i < 16; i++) { mv += analogReadMilliVolts(pin); delay(2); }
  return (mv / 16.0f) / 1000.0f;
}

float turbidityNTU(float v5) {                        // DFRobot SEN0189 curve
  // ~0 V = signal wire off or sensor unpowered (the divider's 20k pulls the pin to GND).
  // Report -1 = "no reading" (like the ultrasonics) instead of 3000 NTU, so a loose wire
  // can't raise a false MUD alarm. Real mud stays well above this.
  if (v5 < TURB_FAULT_V) return -1;
  v5 += (4.20f - TURB_CLEAN_V);                       // shift so clean water = 4.2V
  if (v5 < 2.5f) return 3000;                         // real but off-scale: ">= 3000 NTU" (curve = 3000 at 2.5V)
  float ntu = -1120.4f * v5 * v5 + 5742.3f * v5 - 4352.9f;
  return ntu < 0 ? 0 : ntu;
}

float phValue(float v5) {
  // ~0 V = pH board unpowered (VCC/GND wire off). pH 14 is ~0.26 V, so below PH_FAULT_V
  // can't be real water: report -1 = "no reading" instead of pH ~15.5 (same idea as turbidity).
  if (v5 < PH_FAULT_V) return -1;
  return 7.0f + (PH_NEUTRAL_V - v5) / PH_SLOPE_V;
}

float ecMsCm(float v, float tempC = WATER_TEMP_C) {   // DFRobot Gravity EC (K=1) V2 formula (DFRobot_EC library)
  float rawEC = 1000.0f * (v * 1000.0f) / 820.0f / 200.0f;   // 1000 x mV / RES2 (820) / ECREF (200) = mS/cm (= mV / 164)
  return rawEC * EC_K / (1.0f + 0.0185f * (tempC - 25.0f));
}

float tdsFromEc(float ecMs) { return ecMs * 1000.0f * 0.5f; }   // TDS ppm ~ EC uS/cm x 0.5

// ---------------- [FloodSense] Actuators ----------------
int buzzerState = -1;                                // -1 = unknown, forces the first write
void buzzer(bool on) {
  if (buzzerState == (int)on) return;                 // only touch the pin when the state changes
  buzzerState = on;
  if (BUZZER_ACTIVE) digitalWrite(BUZZER_PIN, on != BUZZER_ACTIVE_LOW ? HIGH : LOW);
  else if (on)       tone(BUZZER_PIN, 2500);
  else               noTone(BUZZER_PIN);
}

uint32_t rgbState = 0xFFFFFFFF;
void rgb(uint8_t r, uint8_t g, uint8_t b) {           // onboard RGB, written only on change
  uint32_t c = ((uint32_t)r << 16) | ((uint32_t)g << 8) | b;
  if (c == rgbState) return;
  rgbState = c;
  rgbLedWrite(RGB_BUILTIN, r, g, b);
}

void updateActuators() {
  bool alarmOn   = (localFlood || cloudAlarm) && !muted;
  bool barrierOn = localFlood || cloudBarrier;          // mute silences the buzzer only, road stays closed

  if (alarmOn) {
    if (millis() - lastBlink > 300) {               // beep + blink pattern
      lastBlink = millis();
      blinkState = !blinkState;
      if (blinkState) { buzzer(true);  rgb(255, 0, 0); }  // red ON
      else            { buzzer(false); rgb(0, 0, 0); }    // off
    }
  } else {
    buzzer(false);
    if (barrierOn) rgb(255, 80, 0);   // amber = road blocked, alarm silenced
    else           rgb(0, 60, 0);     // green = normal
  }
  digitalWrite(LED_PIN, barrierOn ? HIGH : LOW);          // [FloodSense] road-block LED (was servo)
}

void setup() {
  Serial.begin(115200);                          // Initiate serial communication

  // Set the sensor and pin mode
  pinMode(VP_EN_PIN, OUTPUT); digitalWrite(VP_EN_PIN, HIGH);
  pinMode(rainPin, INPUT);
  pinMode(IR_PIN, INPUT);
  pinMode(TRIG_A, OUTPUT); pinMode(ECHO_A, INPUT);
  pinMode(TRIG_C, OUTPUT); pinMode(ECHO_C, INPUT);
  analogReadResolution(12);

  // [FloodSense] Actuators: road-block LED + external buzzer (replace the lab servo)
  pinMode(LED_PIN, OUTPUT);    digitalWrite(LED_PIN, LOW);
  pinMode(BUZZER_PIN, OUTPUT); buzzer(false);

  setup_wifi();                                  // Connect to the WiFi network
  espClient.setCACert(MQTT_CA_CERT);             // trust only our broker's CA (no setInsecure)
  espClient.setHandshakeTimeout(10);             // seconds; don't block the local alarm for long
  client.setServer(MQTT_SERVER, MQTT_PORT);      // Set up the MQTT client
  client.setBufferSize(512);                     // [FloodSense] larger JSON
  client.setCallback(callback);                  // [FloodSense] receive commands
  reconnect();                                   // Connect to MQTT
}

void loop() {
  // [FloodSense] keep WiFi + MQTT alive without blocking the local alarm
  if (WiFi.status() != WL_CONNECTED) WiFi.reconnect();
  if (!client.connected()) {
    if (millis() - lastReconnectAttempt > 5000) {
      lastReconnectAttempt = millis();
      reconnect();
    }
  } else {
    client.loop();
  }

  updateActuators();

  if (millis() - lastPublish < PUBLISH_INTERVAL_MS) return;
  lastPublish = millis();

  // ---- Read sensors ----
  float dA = readDistanceCm(TRIG_A, ECHO_A);
  delay(30);                                     // avoid cross-talk between ultrasonics
  float dC = readDistanceCm(TRIG_C, ECHO_C);
  float levelA = levelCm(dA, SENSOR_HEIGHT_A_CM, MAX_LEVEL_A_CM);
  float levelC = levelCm(dC, SENSOR_HEIGHT_C_CM, MAX_LEVEL_C_CM);
  float pctA = levelA < 0 ? -1 : levelA / MAX_LEVEL_A_CM * 100.0f;
  float pctC = levelC < 0 ? -1 : levelC / MAX_LEVEL_C_CM * 100.0f;

  int rainState  = !digitalRead(rainPin);        // inverse LOW/HIGH for clarity (same as lab)
  int irBlocked  = !digitalRead(IR_PIN);         // LOW = object detected

  float turbV = readVolts(TURBIDITY_PIN) * DIV_RATIO;
  float phV   = readVolts(PH_PIN) * PH_DIV_RATIO;
  float ecV   = readVolts(EC_PIN);
  float ntu   = turbidityNTU(turbV);
  float ph    = phValue(phV);
  float ec    = ecMsCm(ecV);
  float tds   = tdsFromEc(ec);                  // [FloodSense] cloud still uses tds_ppm

  // [FloodSense] Local fallback rule (flowchart: "Both water levels exceed threshold AND is raining?")
  localFlood = rainState == HIGH && pctA >= LOCAL_FLOOD_PCT && pctC >= LOCAL_FLOOD_PCT;

  // ---- Publish the data to MQTT (JSON) ----
  snprintf(buffer, sizeof(buffer),
    "{\"device\":\"feather-zone1\",\"levelA_cm\":%.1f,\"levelA_pct\":%.0f,"
    "\"levelC_cm\":%.1f,\"levelC_pct\":%.0f,\"rain\":%s,\"ir_blocked\":%s,"
    "\"turbidity_v\":%.2f,\"turbidity_ntu\":%.0f,\"ph_v\":%.2f,\"ph\":%.2f,"
    "\"ec_mscm\":%.3f,\"tds_ppm\":%.0f,\"local_alarm\":%s,\"uptime_s\":%lu}",
    levelA, pctA, levelC, pctC,
    rainState ? "true" : "false", irBlocked ? "true" : "false",
    turbV, ntu, phV, ph, ec, tds, localFlood ? "true" : "false", millis() / 1000);

  // Human-readable line for the Serial Monitor only (not published). The raw
  // distances show why a level reads 0 or -1 (no echo, or sensor too close/far).
  Serial.printf("[A] dist %.1f cm -> level %.1f cm (%.0f%%) | [C] dist %.1f cm -> level %.1f cm (%.0f%%) | "
                "rain %s | IR %s | turb %.2f V = %.0f NTU | pH %.2f V = %.2f | EC %.2f V = %.3f mS/cm (%.0f ppm)\n",
                dA, levelA, pctA, dC, levelC, pctC,
                rainState ? "WET" : "dry", irBlocked ? "BLOCKED" : "clear",
                turbV, ntu, phV, ph, ecV, ec, tds);
  Serial.println(buffer);
  if (client.connected()) {
    if (!client.publish(MQTT_TOPIC, buffer)) {
      Serial.println("MQTT publish failed!");
    }
  }
}
