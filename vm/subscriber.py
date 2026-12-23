#!/usr/bin/env python3
"""
FloodSense - Paho subscriber on GCE (process & evaluate).
Based on CPC357 Lab Sheet 5 Data_Ingest_Script.py, with Firestore instead of MongoDB.
Same code as FloodSense_Setup_Guide.md section 9.6; only the configuration now
comes from environment variables, which Terraform sets in the systemd service.
"""
import json, math, os, threading, time
from datetime import datetime, timezone

import paho.mqtt.client as mqtt
from google.cloud import firestore
from google.cloud.firestore_v1.base_query import FieldFilter

# ---------------- Configuration ----------------
PROJECT_ID = os.environ.get("PROJECT_ID", "floodsense-groupl")   # your GCP project id
mqtt_broker_address = os.environ.get("MQTT_HOST", "localhost")    # broker runs on this same VM
MQTT_USER = os.environ.get("MQTT_USER", "")
MQTT_PASSWORD = os.environ.get("MQTT_PASSWORD", "")               # empty = anonymous (as in lab)
mqtt_topic = "floodsense/+/+"        # telemetry, snapshot, status of all zones
LIVE_WRITE_EVERY_S = 5
HISTORY_EVERY_S = 30
STALE_S = 30                          # ignore a zone's data older than this
# EMA smoothing: each numeric sensor field gets a smoothed copy "<field>_s" next to the raw
# value. Alerts and the mud score use the smoothed values; the raw ones are kept for charts.
SMOOTH_ALPHA = float(os.environ.get("SMOOTH_ALPHA", "0.2"))   # weight of the newest reading
SMOOTH_FIELDS = {
    "zone1": ["levelA_cm", "levelA_pct", "levelC_cm", "levelC_pct", "turbidity_ntu", "ph", "ec_mscm"],
    "zone2": ["levelB_cm", "levelB_pct"],
}
SMOOTH_DIGITS = {"ec_mscm": 3}        # decimals kept in "<field>_s"; the others keep 2

DEFAULT_THRESHOLDS = {
    "flood_level_pct": 70, "blockage_diff_cm": 1.5,
    "turbidity_ntu": 100, "ph_min": 6.0, "ph_max": 8.5, "ec_mscm": 1.0,
    "mud_score_high": 60,
}
# Mud risk score points (sum 100). Turbidity measures suspended sediment directly, so it
# leads; EC and pH only support it (runoff usually dilutes EC, and pH is not mud-specific).
# Without high turbidity the score stays at most 35. Rain is not scored: it sets the
# severity of the alert instead (raining = high, dry = medium).
MUD_WEIGHTS = {"turbidity": 65, "ec": 20, "ph": 15}

db = firestore.Client(project=PROJECT_ID)
LIVE_STATE = db.collection("live").document("state")   # latest values, shown on the dashboard
ALERTS = db.collection("alerts")
lock = threading.Lock()
thresholds = dict(DEFAULT_THRESHOLDS)
state = {"zone1": {}, "zone2": {}, "status": {}}
seen = {"zone1": 0.0, "zone2": 0.0}
active = {}          # alert type -> Firestore doc id
suppressed = {}      # alert type -> id of the alert an admin cancelled (silenced until the
                     # condition clears; then the doc gets cleared_at, see close_alert)
severities = {}      # alert type -> "medium" / "high", for active and suppressed alerts
last_cmd = None
override = None      # control/override doc from FastAPI /control: {"values", "until", "by"}; until=None = forever
cmd_lock = threading.Lock()
last_live = last_hist = 0.0

def now():
    return datetime.now(timezone.utc)

# ---------------- Firestore listeners ----------------
def on_thresholds(doc_snapshot, changes, read_time):
    # config/thresholds is written by the dashboard (FastAPI PUT /thresholds). Take only the
    # known threshold keys (the doc also holds updated_by / updated_at); missing keys keep
    # their DEFAULT_THRESHOLDS value. Applied from the next telemetry reading.
    for doc in doc_snapshot:
        data = doc.to_dict() or {}
        # Saved before the switch from TDS to EC: TDS ppm = EC uS/cm x 0.5
        if "ec_mscm" not in data and isinstance(data.get("tds_ppm"), (int, float)):
            data["ec_mscm"] = data["tds_ppm"] * 2 / 1000
        new = {k: float(data[k]) for k in DEFAULT_THRESHOLDS
               if isinstance(data.get(k), (int, float))}
        with lock:
            thresholds.update(new)
        print("Thresholds updated:", thresholds)

def on_cancelled(col_snapshot, changes, read_time):
    for change in changes:
        doc = change.document
        data = doc.to_dict()
        with lock:
            if active.get(data.get("type")) == doc.id:
                print(f"Alert {data['type']} cancelled by admin")
                active.pop(data["type"], None)
                suppressed[data["type"]] = doc.id
                severities[data["type"]] = data.get("severity", "high")
    publish_commands()

def on_override(doc_snapshot, changes, read_time):
    # When the doc is deleted ("Return to automatic"), the Python client calls us with an
    # EMPTY doc_snapshot list, so we must clear the override when no existing doc is passed.
    global override
    docs = [d for d in doc_snapshot if d.exists]
    with lock:
        override = docs[0].to_dict() if docs else None
    print("Manual override:", override)
    publish_commands()

# ---------------- Alert helpers ----------------
def open_alert(a_type, severity, details):
    if a_type in active or a_type in suppressed:
        # Already open or cancelled: only medium -> high matters. It is never lowered while
        # the condition lasts (mud can keep moving after the rain stops).
        if severity != "high" or severities.get(a_type) != "medium":
            return
        severities[a_type] = "high"
        if a_type in active:
            ALERTS.document(active[a_type]).update(
                {"severity": "high", "details": details,
                 "escalated_at": firestore.SERVER_TIMESTAMP})
            print(f"ALERT ESCALATED {a_type} (high): {details}")
            return
        # The admin cancelled the medium alert, not this one: open a new high alert
        ALERTS.document(suppressed.pop(a_type)).update(
            {"cleared_at": firestore.SERVER_TIMESTAMP})
    ref = ALERTS.document()
    ref.set({"type": a_type, "severity": severity, "status": "active", "details": details,
             "created_at": firestore.SERVER_TIMESTAMP})
    active[a_type] = ref.id
    severities[a_type] = severity
    print(f"ALERT OPEN {a_type} ({severity}): {details}")

def close_alert(a_type):
    severities.pop(a_type, None)
    cancelled_id = suppressed.pop(a_type, None)   # condition cleared -> allow future alerts
    if cancelled_id:
        # Record it, so a restart knows this cancellation is over (see restore_alerts)
        ALERTS.document(cancelled_id).update({"cleared_at": firestore.SERVER_TIMESTAMP})
    doc_id = active.pop(a_type, None)
    if doc_id:
        ALERTS.document(doc_id).update(
            {"status": "resolved", "resolved_at": firestore.SERVER_TIMESTAMP})
        print(f"ALERT RESOLVED {a_type}")

def restore_alerts():
    """Pick up alerts left open by the previous run (the VM restarts on every deploy).
    Without this, a restart forgets them: they stay 'active' forever and a duplicate is
    opened. Keep the newest per type; resolve older duplicates from past restarts."""
    docs = ALERTS.where(filter=FieldFilter("status", "==", "active")).get()
    newest_first = sorted(docs, key=lambda d: (d.to_dict() or {}).get("created_at") or now(),
                          reverse=True)
    for doc in newest_first:
        a_type = (doc.to_dict() or {}).get("type")
        if a_type and a_type not in active:
            active[a_type] = doc.id
            severities[a_type] = doc.to_dict().get("severity", "high")
            print(f"Restored active alert {a_type} ({doc.id})")
        else:
            doc.reference.update({"status": "resolved", "resolved_at": firestore.SERVER_TIMESTAMP,
                                  "resolved_reason": "duplicate after restart"})
            print(f"Resolved duplicate alert {a_type} ({doc.id})")

    # Alerts an admin cancelled whose condition hasn't cleared yet (no cleared_at): keep
    # them silenced, or the restart would open a new alert and sound the alarm again.
    cancelled = ALERTS.where(filter=FieldFilter("status", "==", "cancelled")).get()
    for doc in cancelled:
        data = doc.to_dict() or {}
        a_type = data.get("type")
        if a_type and "cleared_at" not in data and a_type not in active:
            suppressed[a_type] = doc.id
            severities[a_type] = data.get("severity", "high")
            print(f"Restored cancelled alert {a_type} ({doc.id}): stays silenced until it clears")

def active_override():
    """The manual override while it is still running, else None.
    until=None is a 'forever' override that runs until the doc is deleted."""
    if override and (override.get("until") is None or override["until"] > now()):
        return override
    return None

def danger_types(types):
    """The given alert types that need the siren and road block: FLOOD or MUD at high
    severity. At medium (no rain) they are a warning on the dashboard only."""
    return sorted(t for t in types if t in ("FLOOD", "MUD") and severities.get(t) == "high")

def public_status(cmd):
    """Plain-language status for the residents' page (live/state.public)."""
    zone1 = "evacuate" if danger_types(active) else \
            "warning" if active else "safe"
    zone2 = "warning" if "BLOCKAGE" in active else "safe"
    return {"zone1": zone1, "zone2": zone2, "road_closed": bool(cmd["barrier"])}

def publish_commands():
    """Send actuator state to the Feather (retained, compact JSON for simple parsing).
    A manual override from the dashboard replaces the automatic values until it expires."""
    global last_cmd
    with lock:
        danger = danger_types(active)
        reason = ",".join(danger) or "NONE"
        muted = bool(danger_types(suppressed)) and not danger
        cmd = {"alarm": int(bool(danger)), "barrier": int(bool(danger)), "mute": int(muted), "reason": reason}
        manual = active_override()
        if manual:
            cmd.update({k: int(v) for k, v in manual.get("values", {}).items()
                        if k in ("alarm", "barrier", "mute")})
            cmd["reason"] = "MANUAL"
        public = public_status(cmd)
    with cmd_lock:
        if cmd == last_cmd:
            return
        last_cmd = cmd
    client.publish("floodsense/zone1/cmd", json.dumps(cmd, separators=(",", ":")),
                   qos=1, retain=True)
    # Show the change on the dashboard right away, not only at the next telemetry write
    LIVE_STATE.set({"cmd": cmd, "public": public}, merge=True)
    print("Command ->", cmd)

def override_ticker():
    """Re-check every second so an override ends on time even if no telemetry arrives."""
    while True:
        time.sleep(1)
        try:
            publish_commands()
        except Exception as e:  # noqa: BLE001 - keep the ticker alive
            print("ticker error:", e)

# ---------------- Evaluation ----------------
# Values outside these ranges can't come from a working sensor -> treated as "no reading".
# turbidity: the firmware caps real mud at 3000 and sends -1 for a fault; pH scale is 0-14.
VALID_RANGE = {"turbidity_ntu": (0, 3000), "ph": (0, 14), "ec_mscm": (0, 20)}

def reading(z, key, lo, hi):
    """z[key] as a float, or None when it is missing, not a number, or outside lo..hi."""
    v = z.get(key)
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not lo <= v <= hi:
        return None
    return float(v)

# ---------------- Smoothing (EMA) ----------------
previous_ema = {"zone1": {}, "zone2": {}}   # last EMA per zone and field

def smooth_readings(zone, record, alpha=SMOOTH_ALPHA):
    # Apply EMA smoothing and add a "<field>_s" copy next to each raw numeric field.
    # MQTT delivers one reading at a time, so the previous EMA is kept per zone/field.
    prev = previous_ema[zone]
    for field in SMOOTH_FIELDS[zone]:
        if field not in record:
            continue
        # Get the original reading; -1 (no echo) or an impossible value is passed
        # through as-is and does not move the EMA
        value = reading(record, field, *VALID_RANGE.get(field, (0, math.inf)))
        if value is None:
            record[f"{field}_s"] = record[field]
            continue

        # Exponential Moving Average
        if field not in prev:
            prev[field] = value
        else:
            prev[field] = alpha * value + (1 - alpha) * prev[field]

        record[f"{field}_s"] = round(prev[field], SMOOTH_DIGITS.get(field, 2))
    return record

def evaluate():
    t = thresholds
    z1 = state["zone1"] if time.time() - seen["zone1"] < STALE_S else {}
    z2 = state["zone2"] if time.time() - seen["zone2"] < STALE_S else {}
    # Alerts and scores use the smoothed values (<field>_s) in place of the raw ones
    z1 = {**z1, **{k[:-2]: v for k, v in z1.items() if k.endswith("_s")}}
    z2 = {**z2, **{k[:-2]: v for k, v in z2.items() if k.endswith("_s")}}
    rain = bool(z1.get("rain"))
    result = {}

    # 1) Flood risk: both containers high; rain -> severity (dry = medium, raining = high)
    if z1:
        a, c = z1.get("levelA_pct", -1), z1.get("levelC_pct", -1)
        flood = a >= t["flood_level_pct"] and c >= t["flood_level_pct"]
        result["flood"] = flood
        if flood:
            open_alert("FLOOD", "high" if rain else "medium",
                       {"levelA_pct": a, "levelC_pct": c, "rain": rain})
        else:
            close_alert("FLOOD")

    # 2) Drainage blockage: level difference A-B, or image detection
    if z1 or z2:
        diff = None
        if z1 and z2 and z1.get("levelA_cm", -1) >= 0 and z2.get("levelB_cm", -1) >= 0:
            diff = round(z1["levelA_cm"] - z2["levelB_cm"], 1)
        image = bool(z2.get("image_blocked"))
        blockage = (diff is not None and diff >= t["blockage_diff_cm"]) or image
        result.update({"level_diff_cm": diff, "blockage": blockage})
        if blockage:
            open_alert("BLOCKAGE", "high" if rain else "medium",
                       {"level_diff_cm": diff, "image_blocked": z2.get("image_blocked"),
                        "rain": rain})
        else:
            close_alert("BLOCKAGE")

    # 3) Mud flood: turbidity / pH / EC -> risk score; rain -> severity
    if z1:
        # A missing, non-numeric or impossible value (e.g. turbidity -1 = wire off) is None:
        # it adds no points and is not "exceeded", instead of counting as perfect water.
        turb = reading(z1, "turbidity_ntu", *VALID_RANGE["turbidity_ntu"])
        ph = reading(z1, "ph", *VALID_RANGE["ph"])
        ec = reading(z1, "ec_mscm", *VALID_RANGE["ec_mscm"])
        turb_high = turb is not None and turb > t["turbidity_ntu"]
        ph_bad = ph is not None and (ph < t["ph_min"] or ph > t["ph_max"])
        ec_high = ec is not None and ec > t["ec_mscm"]
        w = MUD_WEIGHTS
        score = w["turbidity"] * turb_high + w["ph"] * ph_bad + w["ec"] * ec_high
        exceeded = turb_high or ph_bad or ec_high
        result.update({"mud_score": score,
                       "missing": [k for k, v in (("turbidity", turb), ("ph", ph), ("ec", ec))
                                   if v is None]})

        # For the console: how many Zone 1 containers are over the flood level, and each
        # water-quality value as % of its threshold (100 % = at the limit).
        over = [p for p in (z1.get("levelA_pct", -1), z1.get("levelC_pct", -1)) if p >= 0]
        n_over = sum(p >= t["flood_level_pct"] for p in over)
        result["zone1_over"] = {"count": n_over, "total": len(over),
                                "pct": round(100 * n_over / len(over)) if over else 0}
        mid, half = (t["ph_min"] + t["ph_max"]) / 2, (t["ph_max"] - t["ph_min"]) / 2 or 1
        result["quality_pct"] = {
            "turbidity": None if turb is None else round(100 * turb / (t["turbidity_ntu"] or 1)),
            "ph": None if ph is None else round(100 * abs(ph - mid) / half),
            "ec": None if ec is None else round(100 * ec / (t["ec_mscm"] or 1)),
        }
        if exceeded and score >= t["mud_score_high"]:
            open_alert("MUD", "high" if rain else "medium",
                       {"score": score, "turbidity_ntu": turb,
                        "ph": ph, "ec_mscm": ec, "rain": rain})
        else:
            close_alert("MUD")
    return result

# ---------------- MQTT callbacks (same structure as lab) ----------------
def on_connect(client, userdata, flags, reason_code, properties):
    if reason_code == 0:
        print("Successfully connected")
        client.subscribe(mqtt_topic)

# ---------------- Message checks ----------------
# Fields evaluate() reads and the type each must have. A field with the wrong type is
# dropped, which evaluate() already treats as "missing" (e.g. "rain": "false" as text
# would otherwise count as raining, since bool("false") is True). Other fields are kept.
NUM, FLAG = "number", "bool"
EXPECTED = {
    "levelA_cm": NUM, "levelA_pct": NUM, "levelC_cm": NUM, "levelC_pct": NUM,
    "levelB_cm": NUM, "turbidity_ntu": NUM, "ph": NUM, "ec_mscm": NUM,
    "rain": FLAG, "image_blocked": FLAG,
}
ZONES = ("zone1", "zone2")

def type_ok(value, kind):
    if kind == FLAG:
        return isinstance(value, bool)
    # bool counts as int in Python, so exclude it; NaN/Infinity are valid JSON to Python
    return (isinstance(value, (int, float)) and not isinstance(value, bool)
            and math.isfinite(value))

def drop_bad_fields(data):
    for key, kind in EXPECTED.items():
        if key in data and not type_ok(data[key], kind):
            print(f"Dropped {key}={data[key]!r} (expected {kind})")
            del data[key]
    return data

def on_message(client, userdata, message):
    try:
        handle_message(message)
    except Exception as e:  # noqa: BLE001 - one bad message must not stop the subscriber
        print(f"Skipped message on {message.topic}: {e!r}")

def handle_message(message):
    global last_live, last_hist
    parts = message.topic.split("/")
    if len(parts) != 3 or parts[1] not in ZONES:
        return                                   # e.g. floodsense/zone3/... - not ours
    _, zone, kind = parts
    payload = message.payload.decode("utf-8")

    if kind == "status":
        if payload not in ("online", "offline"):
            print(f"Bad status on {message.topic}: {payload[:80]!r}")
            return
        with lock:
            state["status"][zone] = payload
        LIVE_STATE.set({"status": state["status"]}, merge=True)
        return
    if kind not in ("telemetry", "snapshot"):
        return                                   # cmd (our own output) or unknown kinds
    try:
        data = json.loads(payload)
    except ValueError:
        print("Bad JSON:", payload[:200])
        return
    if not isinstance(data, dict):
        print(f"Not a JSON object on {message.topic}: {payload[:80]}")
        return

    if kind == "snapshot":
        db.collection("live").document("camera").set(
            {"image_b64": data.get("image_b64"), "blocked": data.get("blocked"),
             "score": data.get("score"), "ts": firestore.SERVER_TIMESTAMP})
        return

    # telemetry
    print(f"Received message: {zone} {payload}")
    data = drop_bad_fields(data)
    with lock:
        if time.time() - seen[zone] >= STALE_S:
            previous_ema[zone].clear()           # zone was offline: start the EMA afresh
        data = smooth_readings(zone, data)
        state[zone] = data
        seen[zone] = time.time()
        result = evaluate()
    publish_commands()

    t = time.time()
    with cmd_lock:
        cmd = last_cmd                           # always set: publish_commands() just ran
    doc = {"zone1": state["zone1"], "zone2": state["zone2"], "eval": result,
           "active_alerts": list(active.keys()), "updated_at": firestore.SERVER_TIMESTAMP,
           "cmd": cmd, "public": public_status(cmd)}
    if t - last_live >= LIVE_WRITE_EVERY_S:
        LIVE_STATE.set(doc, merge=True)
        last_live = t
    if t - last_hist >= HISTORY_EVERY_S:
        hist = {**doc, "ts": now()}
        hist.pop("updated_at")
        # A zone that has gone quiet still has its last message in state[]; storing it again
        # every 30 s would fill the history with frozen copies. Store {} (= no data) instead.
        for z in ZONES:
            if t - seen[z] >= STALE_S:
                hist[z] = {}
        db.collection("readings").add(hist)
        last_hist = t
        print("Data ingested into Firestore")

# Create a MQTT client instance (Callback API v2 -> no deprecation warning seen in lab)
client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="floodsense-subscriber")
if MQTT_PASSWORD:                      # only when Terraform's mqtt_password is set
    client.username_pw_set(MQTT_USER, MQTT_PASSWORD)
client.on_connect = on_connect
client.on_message = on_message
client.connect(mqtt_broker_address, 1883, 60)

restore_alerts()     # before any telemetry is evaluated

# Firestore live listeners (registered after the MQTT client exists, since they publish commands)
db.collection("config").document("thresholds").on_snapshot(on_thresholds)
ALERTS.where(filter=FieldFilter("status", "==", "cancelled")).on_snapshot(on_cancelled)
db.collection("control").document("override").on_snapshot(on_override)
threading.Thread(target=override_ticker, daemon=True).start()

try:
    client.loop_forever()
except KeyboardInterrupt:
    print("\nScript interrupted by user. Exiting...")
    client.disconnect()
