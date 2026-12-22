# Connecting the dashboard to Firebase and the backend

The dashboard runs on offline demo data until you switch it to `live`. This guide assumes the backend from `FloodSense_Setup_Guide.md` is running:
- §6 VM and Mosquitto
- §9 Firestore and `subscriber.py`
- §10 FastAPI on Cloud Run

## 1. Fill in `.env`

1. Go to Firebase console → **Project settings** → **Your apps** → **Web app (</>)**. Register an app if there isn't one, then copy its config.
2. Copy `.env.example` to `.env` and fill it in:

```
VITE_DATA_SOURCE=live
VITE_FIREBASE_API_KEY=...            # apiKey
VITE_FIREBASE_AUTH_DOMAIN=...        # authDomain, e.g. floodsense-groupl.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=...         # projectId, e.g. floodsense-groupl
VITE_FIREBASE_APP_ID=...             # appId
VITE_API_URL=https://floodsense-api-xxxx.run.app
```

3. Run `npm run dev`. If a value is missing, the app shows a "Firebase not configured" screen that names it.
4. Sign in with the operator account you created in Firebase Authentication (guide §9.1).

`.env` is ignored by git (see `.gitignore`). Never commit real keys. The Firebase web `apiKey` isn't a secret, but keep the file out of the repo anyway.

## 2. Backend additions the dashboard expects

The guide's backend already provides most of what the dashboard reads. The dashboard only displays values; it never calculates them. These additions are **required**:

### 2.1 `subscriber.py`: write the final command and the public status

**The final command.** In `publish_commands()`, after building `cmd`, also store it in `live/state`:

```python
db.collection("live").document("state").set({"cmd": cmd}, merge=True)
```

**The public status.** Write `live/state.public` from the active alerts. The dashboard's public page shows exactly this.

- Zone 1:
  - `"evacuate"` if FLOOD or MUD is active with severity `"high"`
  - otherwise `"warning"` if BLOCKAGE or MUD is active
  - otherwise `"safe"`
- Zone 2:
  - `"warning"` if BLOCKAGE is active (medium or high)
  - otherwise `"safe"`
- `road_closed`: `cmd["barrier"] == 1`

```python
def public_status(cmd):
    types = set(active)                         # active alert types
    danger = any(active_severity.get(t) == "high" for t in types & {"FLOOD", "MUD"})
    zone1 = "evacuate" if danger else "warning" if types & {"BLOCKAGE", "MUD"} else "safe"
    zone2 = "warning" if "BLOCKAGE" in types else "safe"
    return {"zone1": zone1, "zone2": zone2, "road_closed": cmd["barrier"] == 1}
```

(Keep an `active_severity` dict next to `active` in `open_alert()` / `close_alert()`.)

### 2.2 Manual override ("operator always wins")

**FastAPI** (add to `api/main.py`):

```python
class Control(BaseModel):
    alarm: int | None = Field(None, ge=0, le=1)
    barrier: int | None = Field(None, ge=0, le=1)
    mute: int | None = Field(None, ge=0, le=1)
    test: bool = False
    hold_min: int = Field(10, ge=1, le=60)

@app.post("/control")
def set_control(body: Control, user=Depends(require_user)):
    now = datetime.now(timezone.utc)
    if body.test:
        values, until = {"alarm": 1}, now + timedelta(seconds=5)
    else:
        values = {k: v for k, v in body.model_dump(include={"alarm", "barrier", "mute"}).items() if v is not None}
        until = now + timedelta(minutes=body.hold_min)
    db.collection("control").document("override").set(
        {"values": values, "until": until, "by": user.get("email")})
    return {"ok": True}

@app.delete("/control")
def clear_control(user=Depends(require_user)):
    db.collection("control").document("override").delete()
    return {"ok": True}
```

**subscriber.py**:
- Listen to `control/override`.
- In `publish_commands()`, while `now < until`, merge the override's `values` into `cmd` and set `reason = "MANUAL"`.
- Because the override expires on its own, call `publish_commands()` about once a second (for example from a timer thread). This lets the devices return to automatic control on time.
- Log each override in the console output for the report.

The dashboard reads `control/override` (`values`, `until`, `by`) to show the countdown. It hides the countdown itself once `until` has passed, even if the document still exists.

### 2.3 History size

The dashboard asks for `GET /history?hours=<1|24|168>&limit=2000`. With readings every 30 s:
- **1 hour** is about 120 rows, which is fine.
- **24 hours** is about 2,880 rows.
- **7 days** is about 20,000 rows.

The guide's endpoint orders oldest-first and returns at most 2,000 rows. For both the 24-hour and 7-day views it therefore drops the **newest** readings. Change the endpoint to do one of these:
- skip rows on the server (e.g. every 2nd reading for 24 h, every 10th for 7 days), or
- order newest-first and reverse before returning.

### 2.4 Chart and Zone 1 bar fields

The charts have an **Exact values / % view** switch. In % view, the water levels show % full with the `flood_level_pct` line, and water quality shows each reading as **% of its limit** (100 % = at the alarm limit). In exact view, the water levels show cm with each container's flood level in cm. The A − B chart always plots the backend's `eval.level_diff_cm`. The Zone 1 bar shows how many Zone 1 containers are above the flood level. The backend computes every one of these numbers; the dashboard only draws them.

In `subscriber.py` `evaluate()`, inside the `if z1:` flood block, add:

```python
        levels = [p for p in (a, c) if p >= 0]          # -1 = no echo, not counted
        over = sum(1 for p in levels if p >= t["flood_level_pct"])
        result["zone1_over"] = {"count": over, "total": 2,
                                "pct": round(100 * over / 2)}
```

Still in `evaluate()`, inside the `if z1:` mud block, add water quality as % of its limit. pH has two limits, so its % is the distance from the middle of the safe band, where 100 % means it has reached `ph_min` or `ph_max`:

```python
        mid, half = (t["ph_min"] + t["ph_max"]) / 2, (t["ph_max"] - t["ph_min"]) / 2
        result["quality_pct"] = {
            "turbidity": round(100 * z1.get("turbidity_ntu", 0) / t["turbidity_ntu"]),
            "ph": round(100 * abs(ph - mid) / half),
            "ec": round(100 * z1.get("ec_mscm", 0) / t["ec_mscm"]),
        }
```

Each `readings` document already stores `eval`, so the live charts pick up `level_diff_cm` and `quality_pct` with no further change.

In FastAPI `GET /thresholds`, add the flood level in cm for containers A and C, for the exact-value chart. Use the same `MAX_LEVEL_*_CM` (the 100 % height) as the firmware, 15 cm in the guide:

```python
MAX_LEVEL_CM = {"A": 15.0, "C": 15.0}   # keep in step with the Feather sketch

@app.get("/thresholds")
def get_thresholds(user=Depends(require_user)):
    doc = db.collection("config").document("thresholds").get()
    t = doc.to_dict() or Thresholds().model_dump()
    t["flood_cm"] = {k: round(h * t["flood_level_pct"] / 100, 1) for k, h in MAX_LEVEL_CM.items()}
    return t
```

The Settings page saves only the seven threshold fields, so `flood_cm` is never written back.

In FastAPI `GET /history`, return the extra fields:

```python
        ev = r.get("eval", {})
        out.append({"ts": r["ts"].isoformat(),
                    "levelA_pct": z1.get("levelA_pct"), "levelB_pct": z2.get("levelB_pct"),
                    "levelC_pct": z1.get("levelC_pct"), "level_diff_cm": ev.get("level_diff_cm"),
                    "turbidity_pct": ev.get("quality_pct", {}).get("turbidity"),
                    "ph_pct": ev.get("quality_pct", {}).get("ph"),
                    "ec_pct": ev.get("quality_pct", {}).get("ec"),
                    "levelA_cm": z1.get("levelA_cm"), "levelB_cm": z2.get("levelB_cm"),
                    "levelC_cm": z1.get("levelC_cm"),
                    "turbidity_ntu": z1.get("turbidity_ntu"), "ph": z1.get("ph"),
                    "ec_mscm": z1.get("ec_mscm"), "rain": z1.get("rain")})
```

## 3. Firestore security rules

Replace the rules from guide §9.8 with [`firestore.rules`](../firestore.rules). The change adds signed-in read access to `control/{doc}`:

```bash
firebase deploy --only firestore:rules
```

## 4. Host on Firebase Hosting

In `firebase.json` at the repo root:

```json
{
  "firestore": { "rules": "Dashboard/firestore.rules" },
  "hosting": {
    "public": "Dashboard/dist",
    "ignore": ["firebase.json", "**/.*", "**/node_modules/**"],
    "rewrites": [{ "source": "**", "destination": "/index.html" }]
  }
}
```

Then:

```bash
cd Dashboard && npm run build && cd ..
firebase deploy --only hosting,firestore:rules
```

Finally, set FastAPI's `ALLOWED_ORIGINS` to your hosting URL (e.g. `https://floodsense-groupl.web.app`). Otherwise the browser blocks its requests (CORS).

## 5. Check it works

- **Console:** `/` shows live values that change within ~5 s as you move water.
- **Alerts:** covering ultrasonic A and C and spraying the rain sensor turns the Flash flood card red. An alert appears, and `/public` shows Zone 1 **Evacuate** and Road closed.
- **Cancel:** signed in, **Cancel** silences the buzzer.
- **Override:** **Open road** shows the countdown. **Return to automatic** ends it.
- **Thresholds:** saving thresholds in Settings updates `config/thresholds`, and the subscriber logs "Thresholds updated".
