"""FloodSense Admin API (FastAPI on Cloud Run). Same as FloodSense_Setup_Guide.md section 10.2.

Every admin endpoint requires a Firebase ID token. Public sign-up is disabled
by Terraform, so only accounts created in the Firebase console can sign in.
"""
import os
from datetime import datetime, timedelta, timezone

import firebase_admin
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from firebase_admin import auth as fb_auth
from google.cloud import firestore
from google.cloud.firestore_v1.base_query import FieldFilter
from pydantic import BaseModel, ConfigDict, Field, model_validator

PROJECT_ID = os.environ["PROJECT_ID"]
firebase_admin.initialize_app(options={"projectId": PROJECT_ID})
db = firestore.Client(project=PROJECT_ID)

app = FastAPI(title="FloodSense Admin API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("ALLOWED_ORIGINS", "*").split(","),
    allow_methods=["*"], allow_headers=["*"],
)

def require_user(authorization: str = Header(default="")):
    if not authorization.startswith("Bearer "):
        raise HTTPException(401, "Missing bearer token")
    try:
        return fb_auth.verify_id_token(authorization.split(" ", 1)[1])
    except Exception:
        raise HTTPException(401, "Invalid or expired token")

def ec_from_tds(tds_ppm):
    """EC in mS/cm for data saved before the switch from TDS (TDS ppm = EC uS/cm x 0.5)."""
    return None if tds_ppm is None else round(tds_ppm * 2 / 1000, 3)

class Thresholds(BaseModel):
    # Refuse unknown fields: an old cached dashboard still sends tds_ppm, and ignoring it
    # would silently reset the EC limit to the default.
    model_config = ConfigDict(extra="forbid")

    flood_level_pct: float = Field(70, ge=0, le=100)
    blockage_diff_cm: float = Field(5, ge=0)
    turbidity_ntu: float = Field(1000, ge=0)
    ph_min: float = Field(6.0, ge=0, le=14)
    ph_max: float = Field(8.5, ge=0, le=14)
    ec_mscm: float = Field(1.0, ge=0)
    mud_score_high: float = Field(60, ge=0, le=100)

    @model_validator(mode="after")
    def ph_range(self):
        if self.ph_min >= self.ph_max:
            raise ValueError("ph_min must be lower than ph_max")
        return self

@app.get("/health")
def health():
    return {"status": "ok"}

@app.get("/thresholds")
def get_thresholds(user=Depends(require_user)):
    doc = db.collection("config").document("thresholds").get()
    t = doc.to_dict() or Thresholds().model_dump()
    if "ec_mscm" not in t and "tds_ppm" in t:
        t["ec_mscm"] = ec_from_tds(t.pop("tds_ppm"))
    return t

@app.put("/thresholds")
def put_thresholds(body: Thresholds, user=Depends(require_user)):
    data = body.model_dump() | {"updated_by": user.get("email"),
                                "updated_at": firestore.SERVER_TIMESTAMP}
    db.collection("config").document("thresholds").set(data)
    return {"ok": True}

@app.post("/alerts/{alert_id}/cancel")
def cancel_alert(alert_id: str, user=Depends(require_user)):
    ref = db.collection("alerts").document(alert_id)
    snap = ref.get()
    if not snap.exists:
        raise HTTPException(404, "Alert not found")
    if snap.get("status") != "active":
        raise HTTPException(409, "Alert is not active")
    ref.update({"status": "cancelled", "cancelled_by": user.get("email"),
                "cancelled_at": firestore.SERVER_TIMESTAMP})
    return {"ok": True}

# ---------------- Manual override of the Zone 1 alarm / road barrier ----------------
# Stored in control/override. The VM subscriber applies it on top of the automatic
# command until `until`, then automatic control resumes by itself.
class Control(BaseModel):
    alarm: int | None = Field(None, ge=0, le=1)
    barrier: int | None = Field(None, ge=0, le=1)
    mute: int | None = Field(None, ge=0, le=1)
    hold_min: int = Field(10, ge=1, le=60)
    forever: bool = False       # no expiry: lasts until DELETE /control ("Return to automatic")
    test: bool = False          # "Test alarm": alarm on for 5 seconds

@app.post("/control")
def set_control(body: Control, user=Depends(require_user)):
    now = datetime.now(timezone.utc)
    if body.test:
        values, until = {"alarm": 1}, now + timedelta(seconds=5)
    else:
        values = body.model_dump(include={"alarm", "barrier", "mute"}, exclude_none=True)
        if not values:
            raise HTTPException(422, "Set at least one of alarm, barrier, mute")
        until = None if body.forever else now + timedelta(minutes=body.hold_min)
    db.collection("control").document("override").set(
        {"values": values, "until": until, "by": user.get("email"), "created_at": firestore.SERVER_TIMESTAMP})
    return {"ok": True, "until": until.isoformat() if until else None}

@app.delete("/control")
def clear_control(user=Depends(require_user)):
    db.collection("control").document("override").delete()
    return {"ok": True}

def history_row(r: dict) -> dict:
    """One readings doc -> the flat row the History charts use (same shape as
    toRow() in web/src/pages/ConsolePage.jsx). eval holds the subscriber's
    computed values; -1 (no echo) is passed through and becomes a chart gap."""
    z1, z2, ev = r.get("zone1") or {}, r.get("zone2") or {}, r.get("eval") or {}
    q = ev.get("quality_pct") or {}
    # Older docs lack the EC fields: work them out from the TDS ones
    ec, ec_s = (z1[k] if k in z1 else ec_from_tds(z1.get(old))
                for k, old in (("ec_mscm", "tds_ppm"), ("ec_mscm_s", "tds_ppm_s")))
    return {
        "ts": r["ts"].isoformat(),
        "levelA_cm": z1.get("levelA_cm"), "levelB_cm": z2.get("levelB_cm"), "levelC_cm": z1.get("levelC_cm"),
        "levelA_pct": z1.get("levelA_pct"), "levelB_pct": z2.get("levelB_pct"), "levelC_pct": z1.get("levelC_pct"),
        "level_diff_cm": ev.get("level_diff_cm"),
        "turbidity_ntu": z1.get("turbidity_ntu"), "ph": z1.get("ph"), "ec_mscm": ec,
        "turbidity_pct": q.get("turbidity"), "ph_pct": q.get("ph"), "ec_pct": q.get("ec", q.get("tds")),
        "rain": z1.get("rain"), "mud_score": ev.get("mud_score"),
        # EMA-smoothed copies from the subscriber (missing in docs written before smoothing)
        "ec_mscm_s": ec_s,
        **{f"{k}_s": z.get(f"{k}_s") for z, keys in (
            (z1, ("levelA_cm", "levelC_cm", "levelA_pct", "levelC_pct", "turbidity_ntu", "ph")),
            (z2, ("levelB_cm", "levelB_pct"))) for k in keys},
    }

MAX_HISTORY_HOURS = 24 * 7   # longest range on the History page; one reading per 30 s
                             # = ~20k docs for 7 days, so this also bounds Firestore reads

def thin(rows: list, n: int) -> list:
    """At most n rows spread evenly over the whole list, always keeping the first and last."""
    if len(rows) <= n:
        return rows
    if n == 1:
        return rows[-1:]
    return [rows[round(i * (len(rows) - 1) / (n - 1))] for i in range(n)]

@app.get("/history")
def history(hours: int = 24, limit: int = 500, user=Depends(require_user)):
    # The whole range is read and then thinned. Taking only the first `limit` rows would
    # cut the chart short: 24 h is ~2,880 readings, so a 2,000-row cut dropped the newest 7 h.
    hours = max(1, min(hours, MAX_HISTORY_HOURS))
    limit = max(1, min(limit, 2000))
    since = datetime.now(timezone.utc) - timedelta(hours=hours)
    q = db.collection("readings").where(filter=FieldFilter("ts", ">=", since)).order_by("ts")
    return thin([history_row(d.to_dict()) for d in q.stream()], limit)

@app.get("/alerts/history")
def alert_history(limit: int = 100, user=Depends(require_user)):
    limit = max(1, min(limit, 500))
    q = db.collection("alerts").order_by("created_at", direction=firestore.Query.DESCENDING).limit(limit)
    return [{"id": d.id, **{k: (v.isoformat() if hasattr(v, "isoformat") else v)
                            for k, v in d.to_dict().items()}} for d in q.stream()]
