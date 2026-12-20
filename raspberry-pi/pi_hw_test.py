#!/usr/bin/env python3
"""
FloodSense - Zone 2 HARDWARE CHECK (Raspberry Pi, no MQTT / no Wi-Fi needed).

Checks, in order:
  1. Python packages  (gpiozero, lgpio, picamera2, opencv)
  2. Ultrasonic B     TRIG = pin 16 (GPIO23), ECHO = pin 18 (GPIO24) via 1k/2k divider
  3. Camera A         detects the CSI camera, saves test_frame.jpg + test_roi_preview.jpg

Usage (on the Pi):
  python3 pi_hw_test.py              # run all checks once
  python3 pi_hw_test.py --watch      # ultrasonic only, print distance every 0.5 s (Ctrl+C to stop)
  python3 pi_hw_test.py --no-camera  # skip the camera check
"""
import argparse, os, sys, time

TRIG_PIN, ECHO_PIN = 23, 24            # BCM numbers (physical pins 16 / 18)
ROI = (200, 180, 240, 200)             # same ROI as zone2_node.py (x, y, w, h in a 640x480 frame)
OUT_DIR = os.path.dirname(os.path.abspath(__file__))

OK, BAD, WARN = "\033[92mOK\033[0m", "\033[91mFAIL\033[0m", "\033[93mWARN\033[0m"


# ---------------- 1. packages ----------------
def check_imports(want_camera):
    print("\n[1] Python packages")
    mods = ["gpiozero", "lgpio"] + (["picamera2", "cv2"] if want_camera else [])
    missing = []
    for m in mods:
        try:
            __import__(m)
            print(f"  {m:10s} {OK}")
        except Exception as e:  # noqa: BLE001 - show any import problem
            print(f"  {m:10s} {BAD}  ({e})")
            missing.append(m)
    if missing:
        print("  -> sudo apt install -y python3-picamera2 python3-opencv python3-gpiozero python3-lgpio")
    return not missing


# ---------------- 2. ultrasonic ----------------
class Ultrasonic:
    """Raw HC-SR04 timing so each wiring fault gives a distinct message
    (gpiozero.DistanceSensor just reports max_distance for every failure)."""

    def __init__(self):
        from gpiozero import DigitalInputDevice, DigitalOutputDevice
        self.trig = DigitalOutputDevice(TRIG_PIN, initial_value=False)
        self.echo = DigitalInputDevice(ECHO_PIN, pull_up=None, active_state=True)  # no pull: divider sets the level
        time.sleep(0.1)

    def read(self, timeout=0.03):
        """Returns (distance_cm, error_string)."""
        if self.echo.value:
            return None, "ECHO already HIGH before trigger -> TRIG/ECHO swapped, or ECHO node shorted to 3.3/5 V"
        self.trig.on(); time.sleep(0.00001); self.trig.off()

        t0 = time.perf_counter()
        while not self.echo.value:                       # wait for echo to start
            if time.perf_counter() - t0 > timeout:
                return None, ("NO ECHO PULSE -> check VCC on 5 V rail (pin 2), GND (pin 6), TRIG wire pin16 -> col 15, "
                              "ECHO -> R1 -> col 6 -> pin 18, and that R2 goes to GND (not 5 V)")
        start = time.perf_counter()
        while self.echo.value:                           # wait for echo to end
            if time.perf_counter() - start > timeout:
                return None, "ECHO STUCK HIGH / out of range -> nothing in front within ~4 m, or ECHO node wired to a supply"
        end = time.perf_counter()
        return (end - start) * 34300 / 2, None

    def close(self):
        self.trig.close(); self.echo.close()


def hint(d):
    if d < 2:   return f"{WARN} too close / noise (<2 cm blind zone)"
    if d > 400: return f"{WARN} out of range"
    return OK


def check_ultrasonic(n=10):
    print("\n[2] Ultrasonic B  (TRIG pin16/GPIO23, ECHO pin18/GPIO24 via divider)")
    print("    Hold your hand ~10 cm, then ~20 cm in front of the sensor while it reads.")
    us = Ultrasonic()
    good = []
    try:
        for i in range(n):
            d, err = us.read()
            if err:
                print(f"  #{i + 1:2d}  {BAD}  {err}")
            else:
                print(f"  #{i + 1:2d}  {d:6.1f} cm  {hint(d)}")
                good.append(d)
            time.sleep(0.3)
    finally:
        us.close()
    if not good:
        print(f"  Result: {BAD} no valid readings")
        return False
    good.sort()
    spread = good[-1] - good[0]
    print(f"  Result: {len(good)}/{n} valid, median {good[len(good) // 2]:.1f} cm, spread {spread:.1f} cm")
    if len(good) < n * 0.8:
        print(f"  {WARN} some readings failed -> loose jumper / breadboard contact?")
    return len(good) >= n * 0.8


def watch_ultrasonic():
    us = Ultrasonic()
    print("Ultrasonic watch - Ctrl+C to stop")
    try:
        while True:
            d, err = us.read()
            print(f"{d:6.1f} cm  {hint(d)}" if d is not None else f"  {BAD} {err}")
            time.sleep(0.5)
    except KeyboardInterrupt:
        pass
    finally:
        us.close()


# ---------------- 3. camera ----------------
def check_camera():
    print("\n[3] Camera A (CSI)")
    import cv2
    from libcamera import Transform
    from picamera2 import Picamera2

    cams = Picamera2.global_camera_info()
    if not cams:
        print(f"  {BAD} no camera detected -> ribbon reversed / not latched (contacts face the board's contacts),"
              " or Pi 5 needs the 22-to-15-pin cable. Try: rpicam-hello --list-cameras")
        return False
    print(f"  detected: {cams[0].get('Model', cams[0])}  {OK}")

    cam = Picamera2()
    try:
        # same 180° flip as zone2_node.py (camera mounted upside down); CAMERA_ROTATE_180=0 to disable
        rotate = os.environ.get("CAMERA_ROTATE_180", "1") == "1"
        transform = Transform(hflip=1, vflip=1) if rotate else Transform()
        cam.configure(cam.create_still_configuration(
            main={"size": (640, 480), "format": "RGB888"}, transform=transform))
        cam.start()
        time.sleep(2)                                   # auto-exposure settle
        frame = cam.capture_array()                     # BGR order, OpenCV-ready
    finally:
        cam.close()

    mean = float(frame.mean())
    frame_path = os.path.join(OUT_DIR, "test_frame.jpg")
    roi_path = os.path.join(OUT_DIR, "test_roi_preview.jpg")
    cv2.imwrite(frame_path, frame)
    x, y, w, h = ROI
    prev = frame.copy()
    cv2.rectangle(prev, (x, y), (x + w, y + h), (0, 0, 255), 2)
    cv2.imwrite(roi_path, prev)

    print(f"  frame {frame.shape[1]}x{frame.shape[0]}, mean brightness {mean:.0f}/255", end="  ")
    if mean < 15:
        print(f"{WARN} almost black -> lens cap / covered / very dark room")
    elif mean > 240:
        print(f"{WARN} almost white -> pointing at a light / overexposed")
    else:
        print(OK)
    print(f"  saved {frame_path}")
    print(f"  saved {roi_path}  (red box must cover Container A's outlet; else edit ROI in zone2_node.py)")
    return True


# ---------------- main ----------------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--watch", action="store_true", help="continuous ultrasonic readings")
    ap.add_argument("--no-camera", action="store_true", help="skip camera check")
    args = ap.parse_args()

    if args.watch:
        watch_ultrasonic()
        return

    results = {"packages": check_imports(not args.no_camera)}
    if not results["packages"]:
        sys.exit("\nInstall the missing packages first.")
    results["ultrasonic"] = check_ultrasonic()
    if not args.no_camera:
        try:
            results["camera"] = check_camera()
        except Exception as e:  # noqa: BLE001
            print(f"  {BAD} {e}\n  -> another program using the camera? (stop zone2_node.py / rpicam-hello)")
            results["camera"] = False

    print("\n==== Summary ====")
    for k, v in results.items():
        print(f"  {k:10s} {OK if v else BAD}")
    sys.exit(0 if all(results.values()) else 1)


if __name__ == "__main__":
    main()
