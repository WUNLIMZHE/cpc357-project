#!/usr/bin/env python3
"""
FloodSense - Zone 2 node (Raspberry Pi 4)

 - Ultrasonic B  -> water level of downstream Container B
 - Camera A      -> image-based blockage detection at Container A's outlet
 - Gemini        -> optional "second opinion" on the outlet photo (Vertex AI or AI Studio key)

Publishes (same topics/fields the VM subscriber and the dashboard already use):
  floodsense/zone2/telemetry  every 5 s   {"levelB_cm", "levelB_pct", "image_blocked", "image_score", ...}
  floodsense/zone2/snapshot   every 30 s and when "blocked" changes  {"image_b64", "blocked", "score"}
  floodsense/zone2/status     online / offline (retained, LWT)
Listens:
  floodsense/zone2/cmd        {"capture":1} -> send a snapshot now

Blockage detection:
  1. Each cycle the whole camera frame goes to the MobileNetV2 model (blockage_mobilenet.tflite,
     run by blockage_predict.py; both sit next to this script).
  2. image_score = the model's probability that the drain is blocked (0..1).
  3. score >= BLOCK_PROB for CONSECUTIVE frames  -> locally "blocked".
  4. If Gemini is configured, it checks the outlet crop (ROI) when the local result is "blocked"
     or borderline (score >= BORDERLINE_PROB). Gemini "clear" overrules a local "blocked"
     (e.g. a shadow), Gemini "blocked" confirms it. If Gemini fails, can't tell or isn't
     configured, the local result is used. A "clear" given before the local result became
     "blocked" is dropped (the object may have arrived after that photo).
  5. score >= CONFIDENT_PROB for CONSECUTIVE frames -> "blocked" whatever Gemini says,
     until the score falls below BLOCK_PROB.

Configuration comes from environment variables, normally the file pi.env next to this
script (systemd loads it with EnvironmentFile=, and this script also reads it when run by hand).
See pi.env.example.

Usage:
  python3 zone2_node.py --calibrate   # save roi_preview.jpg to check the Gemini crop (ROI)
  python3 zone2_node.py --example clear     # save an example photo for Gemini (empty container)
  python3 zone2_node.py --example blocked   # same, with an object in the container
  python3 zone2_node.py --once        # one reading printed, no MQTT (bench test)
  python3 zone2_node.py               # run (what the systemd service does)
  python3 zone2_node.py --no-ai       # run without Gemini
"""
import argparse, base64, glob, json, os, sys, threading, time

import cv2
import paho.mqtt.client as mqtt
from gpiozero import DigitalInputDevice, DigitalOutputDevice
from libcamera import Transform
from picamera2 import Picamera2
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
# blockage_predict.py sits next to this script on the Pi, or in ../ml in the repo
sys.path[:0] = [HERE, os.path.join(HERE, "..", "ml")]
from blockage_predict import BlockageModel  # noqa: E402


# ---------------- Configuration ----------------
def load_env_file(path):
    """Minimal KEY=VALUE reader so `python3 zone2_node.py` works without systemd.
    Variables already set in the environment (e.g. by systemd) win."""
    if not os.path.exists(path):
        return
    with open(path) as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


load_env_file(os.path.join(HERE, "pi.env"))
env = os.environ.get

MQTT_SERVER = env("MQTT_SERVER", "")             # terraform output -raw broker_ip
MQTT_PORT = int(env("MQTT_PORT", "8883"))         # MQTT over TLS
MQTT_USER = env("MQTT_USER", "rpi-zone2")
MQTT_PASSWORD = env("MQTT_PASSWORD", "")          # generated on the VM, see pi.env.example
MQTT_CA_CERT = env("MQTT_CA_CERT", os.path.join(HERE, "mqtt-ca.crt"))  # broker's CA certificate
CLIENT_ID = "FloodSense-RPi-Zone2-GroupL"
T_TELEMETRY = "floodsense/zone2/telemetry"
T_SNAPSHOT = "floodsense/zone2/snapshot"
T_STATUS = "floodsense/zone2/status"
T_CMD = "floodsense/zone2/cmd"

TRIG_PIN, ECHO_PIN = 23, 24                       # BCM (physical 16 / 18), ECHO via 1k/2k divider
SENSOR_HEIGHT_B_CM = float(env("SENSOR_HEIGHT_B_CM", "20.0"))  # sensor face -> bottom of EMPTY container B
MAX_LEVEL_B_CM = float(env("MAX_LEVEL_B_CM", "15.0"))          # water depth that counts as 100 %
TELEMETRY_EVERY_S = 5
SNAPSHOT_EVERY_S = 30

CAMERA_ROTATE_180 = env("CAMERA_ROTATE_180", "1") == "1"  # camera mounted upside down -> flip frames
ROI = tuple(int(v) for v in env("ROI", "200,180,240,200").split(","))  # x,y,w,h in the 640x480 frame (Gemini crop)

MODEL_PATH = env("BLOCKAGE_MODEL", os.path.join(HERE, "blockage_mobilenet.tflite"))
BLOCK_PROB = float(env("BLOCK_PROB", "0.5"))            # model probability => blocked
BORDERLINE_PROB = float(env("BORDERLINE_PROB", "0.3"))  # at or above => "unsure" -> ask Gemini
CONFIDENT_PROB = float(env("CONFIDENT_PROB", "0.7"))    # at or above => Gemini can't overrule
CONSECUTIVE = 2

GEMINI_MODEL = env("GEMINI_MODEL", "gemini-3.5-flash-lite")
GEMINI_MIN_INTERVAL_S = int(env("GEMINI_MIN_INTERVAL_S", "60"))  # at most one call per minute
EXAMPLES_DIR = os.path.join(HERE, "examples")  # clear_*.jpg / blocked_*.jpg, sent to Gemini with each photo
MAX_EXAMPLES = 3                               # per class (the newest ones)
GEMINI_PROMPT = (
    "This photo looks down into a small plain white or grey plastic container of water. It is a "
    "scale model of a storm drain, so do not expect to see a real drain, outlet or pipe. "
    "When clear, only the plain container and water are visible. "
    "blocked = true if any foreign object is in the container, floating, partly or fully under "
    "water, e.g. a plastic bag or packet (often transparent, with creases, shiny edges, printing "
    "or symbols), leaves or rubbish, even if it fills the whole photo. "
    "blocked = false if there is only the empty container or water. "
    "Ignore water colour, reflections, small light spots, shadows, the container's own walls and "
    "edges, and cables at the edge of the photo. Use null if you cannot tell. "
    'Answer with JSON only: {"blocked": true|false|null, "reason": "<max 12 words>"}'
)


# ---------------- Ultrasonic B ----------------
class Ultrasonic:
    """Raw HC-SR04 timing (same as pi_hw_test.py). read() returns cm or None."""

    def __init__(self):
        self.trig = DigitalOutputDevice(TRIG_PIN, initial_value=False)
        self.echo = DigitalInputDevice(ECHO_PIN, pull_up=None, active_state=True)
        time.sleep(0.1)

    def read_once(self, timeout=0.03):
        if self.echo.value:
            return None
        self.trig.on(); time.sleep(0.00001); self.trig.off()
        t0 = time.perf_counter()
        while not self.echo.value:
            if time.perf_counter() - t0 > timeout:
                return None
        start = time.perf_counter()
        while self.echo.value:
            if time.perf_counter() - start > timeout:
                return None
        d = (time.perf_counter() - start) * 34300 / 2
        return d if 2 <= d <= 400 else None

    def read(self, n=5):
        good = []
        for _ in range(n):
            d = self.read_once()
            if d is not None:
                good.append(d)
            time.sleep(0.06)            # let the previous ping die out
        if not good:
            return None
        good.sort()
        return good[len(good) // 2]     # median

    def close(self):
        self.trig.close(); self.echo.close()


def level_b(us):
    """(level_cm, level_pct, dist_cm). -1 values when the sensor fails, which the
    subscriber treats as 'no reading' (it checks levelB_cm >= 0)."""
    dist = us.read()
    if dist is None:
        return -1, -1, -1
    level = max(0.0, min(SENSOR_HEIGHT_B_CM - dist, MAX_LEVEL_B_CM))
    return round(level, 1), round(level / MAX_LEVEL_B_CM * 100), round(dist, 1)


# ---------------- Camera A ----------------
picam2 = None


def start_camera():
    global picam2
    picam2 = Picamera2()
    transform = Transform(hflip=1, vflip=1) if CAMERA_ROTATE_180 else Transform()  # 180° in the ISP, no CPU cost
    picam2.configure(picam2.create_still_configuration(
        main={"size": (640, 480), "format": "RGB888"}, transform=transform))
    picam2.start()
    time.sleep(2)                       # auto-exposure settle


def capture():
    return picam2.capture_array()       # "RGB888" in picamera2 = BGR order, OpenCV-ready


def calibrate():
    """Save a frame with the ROI drawn on it, to check the crop that Gemini gets."""
    frame = capture()
    x, y, w, h = ROI
    cv2.rectangle(frame, (x, y), (x + w, y + h), (0, 0, 255), 2)
    preview_path = os.path.join(HERE, "roi_preview.jpg")
    cv2.imwrite(preview_path, frame)
    print(f"Check {preview_path}: the red box must cover Container A's outlet.\n"
          f"If not, set ROI=x,y,w,h in pi.env and run --calibrate again.")


def jpeg(img, quality):
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, quality])
    return buf.tobytes() if ok else b""


def thumbnail_b64(frame):
    return base64.b64encode(jpeg(cv2.resize(frame, (320, 240)), 60)).decode()


def outlet_crop(frame, pad=40):
    """ROI plus some margin, so Gemini sees the context around the outlet."""
    x, y, w, h = ROI
    H, W = frame.shape[:2]
    return frame[max(0, y - pad):min(H, y + h + pad), max(0, x - pad):min(W, x + w + pad)]


# ---------------- Example photos for Gemini ----------------
def save_example(label):
    """Save the current outlet crop as examples/<label>_<time>.jpg."""
    os.makedirs(EXAMPLES_DIR, exist_ok=True)
    path = os.path.join(EXAMPLES_DIR, f"{label}_{time.strftime('%Y%m%d_%H%M%S')}.jpg")
    with open(path, "wb") as f:
        f.write(jpeg(outlet_crop(capture()), 85))
    print(f"Saved {path}")


def load_examples():
    """[(label, jpeg bytes)] from EXAMPLES_DIR; empty when there are none."""
    examples = []
    for label in ("clear", "blocked"):
        for path in sorted(glob.glob(os.path.join(EXAMPLES_DIR, f"{label}_*.jpg")))[-MAX_EXAMPLES:]:
            with open(path, "rb") as f:
                examples.append((label, f.read()))
    return examples


# ---------------- Gemini second opinion ----------------
class GeminiChecker:
    """Wraps google-genai. Disabled (returns None) when the SDK or credentials are missing.
    Credentials: Vertex AI via GOOGLE_GENAI_USE_VERTEXAI + GOOGLE_APPLICATION_CREDENTIALS
    (terraform output pi_env), or an AI Studio key in GOOGLE_API_KEY."""

    def __init__(self, enabled):
        self.client = None
        self.examples = []
        self.last_call = 0.0
        self.last = {"blocked": None, "reason": None}
        if not enabled:
            print("Gemini: disabled (--no-ai)")
            return
        if not (env("GOOGLE_API_KEY") or env("GOOGLE_GENAI_USE_VERTEXAI", "").lower() == "true"):
            print("Gemini: not configured (no GOOGLE_API_KEY / GOOGLE_GENAI_USE_VERTEXAI) -> local detection only")
            return
        try:
            from google import genai
            from google.genai import types
            self.types = types
            self.client = genai.Client(http_options=types.HttpOptions(timeout=15000))
            self.examples = load_examples()
            print(f"Gemini: enabled, model {GEMINI_MODEL}, {len(self.examples)} example photos")
        except Exception as e:  # noqa: BLE001 - any SDK/credential problem -> run without AI
            print(f"Gemini: unavailable ({e}) -> local detection only")

    def contents(self, frame):
        """Prompt, then the labelled example photos (if any), then the photo to judge."""
        def image(data):
            return self.types.Part.from_bytes(data=data, mime_type="image/jpeg")

        parts = [GEMINI_PROMPT]
        for label, data in self.examples:
            parts += [f"Example photo, blocked = {'true' if label == 'blocked' else 'false'}:", image(data)]
        return parts + ["Photo to judge (answer for this one only):", image(jpeg(outlet_crop(frame), 85))]

    def check(self, frame):
        """Returns True/False, "unsure" if Gemini can't tell, or None when skipped (rate limit) or failed."""
        if self.client is None or time.time() - self.last_call < GEMINI_MIN_INTERVAL_S:
            return None
        self.last_call = time.time()
        try:
            resp = self.client.models.generate_content(
                model=GEMINI_MODEL,
                contents=self.contents(frame),
                config=self.types.GenerateContentConfig(response_mime_type="application/json", temperature=0),
            )
            data = json.loads(resp.text)
            answer = data.get("blocked")
            if not isinstance(answer, bool):
                answer = None                   # null or unexpected value -> can't tell
            self.last = {"blocked": answer, "reason": str(data.get("reason", ""))[:100]}
            print(f"Gemini: {self.last}")
            return "unsure" if answer is None else answer
        except Exception as e:  # noqa: BLE001 - network, quota, bad JSON...
            print(f"Gemini error: {e}")
            return None


# ---------------- MQTT ----------------
flags_lock = threading.Lock()
cmd_flags = {"capture": False}


def on_connect(client, userdata, flags, reason_code, properties=None):
    print("MQTT connected, rc =", reason_code)
    client.publish(T_STATUS, "online", qos=1, retain=True)
    client.subscribe(T_CMD, qos=1)


def on_disconnect(client, userdata, *args):
    print("MQTT disconnected, paho will reconnect...")


def on_message(client, userdata, msg):
    try:
        cmd = json.loads(msg.payload.decode())
    except ValueError:
        return
    with flags_lock:
        cmd_flags["capture"] |= bool(cmd.get("capture"))


def make_client():
    try:  # paho-mqtt 2.x (Raspberry Pi OS Trixie)
        client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=CLIENT_ID)
    except AttributeError:  # paho-mqtt 1.x
        client = mqtt.Client(client_id=CLIENT_ID)
    if MQTT_PASSWORD:
        client.username_pw_set(MQTT_USER, MQTT_PASSWORD)
    # TLS: encrypt the traffic and only accept a broker certificate signed by our CA,
    # issued for MQTT_SERVER (paho checks the hostname/IP by default).
    if not os.path.exists(MQTT_CA_CERT):
        sys.exit(f"No MQTT CA certificate at {MQTT_CA_CERT} - copy the broker's ca.crt there "
                 f"(see pi.env.example) or set MQTT_CA_CERT in pi.env.")
    client.tls_set(ca_certs=MQTT_CA_CERT)
    client.on_connect = on_connect
    client.on_disconnect = on_disconnect
    client.on_message = on_message
    client.will_set(T_STATUS, "offline", qos=1, retain=True)
    client.reconnect_delay_set(min_delay=1, max_delay=30)
    return client


# ---------------- Main loop ----------------
class BlockageDetector:
    def __init__(self, gemini):
        self.gemini = gemini
        self.model = self.load_model()
        self.hits = 0                   # frames in a row >= BLOCK_PROB
        self.confident_hits = 0         # frames in a row >= CONFIDENT_PROB
        self.confident = False          # model is sure -> Gemini can't overrule
        self.was_local = False
        self.ai = None                  # last Gemini verdict for the current event

    @staticmethod
    def load_model():
        if not os.path.exists(MODEL_PATH):
            sys.exit(f"No model at {MODEL_PATH} - copy ml/blockage_mobilenet.tflite next to this script "
                     f"(or set BLOCKAGE_MODEL in pi.env).")
        try:
            return BlockageModel(MODEL_PATH)
        except ImportError:
            sys.exit("ai-edge-litert is missing - run: ./venv/bin/pip install ai-edge-litert")

    def update(self, frame):
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)        # camera gives BGR, the model was trained on RGB
        _, score = self.model.predict_image(Image.fromarray(rgb))   # probability of "blocked"
        self.hits = self.hits + 1 if score >= BLOCK_PROB else 0
        local = self.hits >= CONSECUTIVE
        unsure = not local and score >= BORDERLINE_PROB

        self.confident_hits = self.confident_hits + 1 if score >= CONFIDENT_PROB else 0
        if self.confident_hits >= CONSECUTIVE:
            self.confident = True
        elif score < BLOCK_PROB:
            self.confident = False

        if local and not self.was_local and self.ai is False:
            self.ai = None                          # "clear" was about an earlier scene -> forget it
        self.was_local = local

        if local or unsure:
            verdict = self.gemini.check(frame)      # rate-limited, None = no new answer
            if verdict is not None:
                self.ai = None if verdict == "unsure" else verdict
        else:
            self.ai = None                          # scene back to normal -> forget old verdict

        if self.confident:
            blocked = True                          # model is sure -> AI can't overrule
        elif self.ai is None:
            blocked = local                         # no AI opinion -> trust local detection
        else:
            blocked = self.ai                       # AI confirms, overrules, or catches borderline
        return {"image_blocked": blocked, "image_score": round(score, 3), "local_blocked": local,
                "ai_blocked": self.ai, "ai_reason": self.gemini.last["reason"] if self.ai is not None else None}


def main():
    ap = argparse.ArgumentParser(description="FloodSense Zone 2 node")
    ap.add_argument("--calibrate", action="store_true", help="save roi_preview.jpg to check the Gemini crop")
    ap.add_argument("--example", choices=["clear", "blocked"], help="save an example photo for Gemini")
    ap.add_argument("--once", action="store_true", help="print one reading, no MQTT")
    ap.add_argument("--no-ai", action="store_true", help="never call Gemini")
    args = ap.parse_args()

    start_camera()
    if args.calibrate:
        calibrate(); picam2.stop()
        return

    if args.example:
        save_example(args.example); picam2.stop()
        return

    us = Ultrasonic()
    detector = BlockageDetector(GeminiChecker(enabled=not args.no_ai))

    if args.once:
        lvl_cm, lvl_pct, dist = level_b(us)
        print({"levelB_cm": lvl_cm, "levelB_pct": lvl_pct, "distB_cm": dist, **detector.update(capture())})
        us.close(); picam2.stop()
        return

    if not MQTT_SERVER:
        sys.exit("MQTT_SERVER is not set - put MQTT_SERVER=<terraform output broker_ip> in pi.env")

    client = make_client()
    client.connect_async(MQTT_SERVER, MQTT_PORT, 60)   # doesn't crash if Wi-Fi/VM isn't up yet
    client.loop_start()
    print(f"Zone 2 node running -> {MQTT_SERVER}:{MQTT_PORT}")

    last_snap, last_blocked = 0.0, None
    try:
        while True:
            t0 = time.time()
            with flags_lock:
                force_snap, cmd_flags["capture"] = cmd_flags["capture"], False

            frame = capture()
            img = detector.update(frame)
            lvl_cm, lvl_pct, dist = level_b(us)

            payload = {"device": "rpi-zone2", "levelB_cm": lvl_cm, "levelB_pct": lvl_pct,
                       "distB_cm": dist, **img}
            client.publish(T_TELEMETRY, json.dumps(payload))
            print(payload)

            # also send when the decision flips, so the dashboard photo never shows an outdated result
            changed = img["image_blocked"] != last_blocked
            if force_snap or changed or time.time() - last_snap >= SNAPSHOT_EVERY_S:
                client.publish(T_SNAPSHOT, json.dumps(
                    {"device": "rpi-zone2", "blocked": img["image_blocked"], "score": img["image_score"],
                     "image_b64": thumbnail_b64(frame)}))
                last_snap, last_blocked = time.time(), img["image_blocked"]

            time.sleep(max(0.0, TELEMETRY_EVERY_S - (time.time() - t0)))
    except KeyboardInterrupt:
        print("\nStopped by user.")
    finally:
        try:
            client.publish(T_STATUS, "offline", qos=1, retain=True).wait_for_publish(2)
        except (RuntimeError, ValueError):
            pass                        # not connected: the broker sends the LWT "offline" instead
        client.loop_stop(); client.disconnect()
        us.close(); picam2.stop()


if __name__ == "__main__":
    main()
