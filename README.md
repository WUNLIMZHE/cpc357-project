# FloodSense

**An integrated IoT framework for urban drainage monitoring and flash flood early warning.**
CPC357 IoT Architecture and Smart Applications, Group L, Universiti Sains Malaysia.

Flash floods, blocked drains and mud floods are often noticed only after the damage is done. FloodSense monitors drains continuously with sensors and a camera, evaluates the risk in the cloud, and warns both operators and residents. It supports **UN Sustainable Development Goal 11: Sustainable Cities and Communities**.

Live public page: <https://floodsense-live.web.app>

## What it detects

| Hazard | Medium alert | High alert |
|---|---|---|
| **Flash flood** | Water level is high in both Zone 1 containers (A and B) | Same, and it is raining |
| **Drain blockage** | Container B is higher than Container C by more than the limit, or the camera sees an object | Same, and it is raining |
| **Mud flood** | Mud risk score from turbidity, EC and pH reaches the limit | Same, and it is raining |

High flood and mud flood alerts also turn on the buzzer and the road-block LED. Operators can change every limit on the Settings page.

## Architecture

```
Maker Feather S3 (Zone 1) ──┐
                            ├─ MQTT over TLS :8883 ─► Mosquitto ─► Python subscriber     (Compute Engine e2-micro)
Raspberry Pi 4   (Zone 2) ──┘                                           │
   │ MobileNetV2 (local)                                                ▼
   └─► Gemini (second opinion, score ≥ 0.3)                         Firestore ◄── FastAPI (Cloud Run)
                                                                        │                ▲
                                                                        ▼                │
                                                        React PWA (Firebase Hosting + Authentication)
```

Commands travel back from the subscriber through Mosquitto to the Maker Feather S3.

| Folder | Contents |
|---|---|
| [`firmware/`](firmware) | Arduino sketches: `feather_zone1` (main), `feather_hw_test` and `ec_test` (hardware checks) |
| [`raspberry-pi/`](raspberry-pi) | Zone 2 node: water level, camera and blockage detection |
| [`ml/`](ml) | MobileNetV2 training script, trained TFLite model and prediction code |
| [`vm/`](vm) | MQTT subscriber: validation, smoothing, risk evaluation and alerts |
| [`api/`](api) | FastAPI backend for operator actions and history |
| [`web/`](web) | React dashboard and public page |
| [`infra/`](infra) | Terraform for all Google Cloud resources |
| [`docs/`](docs) | Deployment guide, hardware setup guide and wiring diagrams |

## Hardware

- Maker Feather AIoT S3 and Raspberry Pi 4 with a Camera Module
- 3 × HC-SR04 ultrasonic sensors
- Rain, turbidity, pH (Gravity V2) and EC (Gravity V2, K=1) sensors
- Buzzer, red LED, resistors, 3 breadboards and 3 containers

Wiring diagrams: [Maker Feather S3](docs/images/feather_zone1_wiring.png) and [Raspberry Pi](docs/images/rpi_zone2_wiring.png).

> **Container names:** the code uses older names than the dashboard. In the code, `levelA` is Container B, `levelB` is Container C and `levelC` is Container A.

## Dependencies

| Part | Requirements |
|---|---|
| Firmware | Arduino IDE, esp32 board package 3.x or newer, PubSubClient library |
| Raspberry Pi | Raspberry Pi OS; apt: `python3-picamera2 python3-opencv python3-paho-mqtt python3-gpiozero python3-lgpio python3-pil`; pip: `google-genai ai-edge-litert` |
| Model training (optional) | Python 3, `tensorflow scikit-learn numpy pillow` |
| VM subscriber | Installed automatically by [`infra/startup.sh.tftpl`](infra/startup.sh.tftpl) |
| API | Python 3, [`api/requirements.txt`](api/requirements.txt) |
| Web | Node.js 22.13 or newer, [`web/package.json`](web/package.json) |
| Infrastructure | Terraform 1.5 or newer, Google Cloud CLI, a Google Cloud project with billing enabled |

## Setup

### Try the dashboard without any hardware

```bash
git clone https://github.com/WUNLIMZHE/cpc357-project.git
cd cpc357-project/web
npm install
npm run dev        # http://localhost:5173
```

This uses offline demo data. Any email and password signs you in, and the bar at the top switches between scenarios.

### Full system

Set the parts up in this order, because the devices need the broker's address and passwords.

**1. Cloud:** follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), section 1. Terraform creates the VM, Firestore, Cloud Run, Firebase Hosting and Authentication. GitHub Actions deploys the API and dashboard on every push to `main` (section 5).

**2. Maker Feather S3**

1. Wire the sensors as shown in the [wiring diagram](docs/images/feather_zone1_wiring.png).
2. In Arduino IDE, install the esp32 board package (3.x or newer) and PubSubClient, then select **Cytron Maker Feather AIoT S3**.
3. Upload `firmware/feather_hw_test/feather_hw_test.ino` and check every sensor in the Serial Monitor (115200 baud).
4. In `firmware/feather_zone1/`, copy `secrets.h.example` to `secrets.h` and fill in the Wi-Fi login, MQTT password and CA certificate.
5. Set `MQTT_SERVER` in `feather_zone1.ino` to the output of `terraform output -raw broker_ip`.
6. Upload `feather_zone1.ino`. The Serial Monitor should show `Connected to GCP MQTT`.

**3. Raspberry Pi**

1. Wire the ultrasonic sensor and camera as shown in the [wiring diagram](docs/images/rpi_zone2_wiring.png).
2. Install the packages, copy the files and fill in `pi.env` as described in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), section 3. Save the broker's CA certificate as `mqtt-ca.crt`.
3. Run `pi_hw_test.py` to check the hardware, then `zone2_node.py --once` for one reading.
4. Enable the `floodsense-pi` service so that the node starts automatically.

**4. Calibrate** the sensor heights, turbidity, pH and EC constants at the top of `feather_zone1.ino`, and the Container C height in `pi.env`.

### Tests

```bash
cd web
npm test
npm run lint
```

## Security

- MQTT uses TLS, one login per device, and access rules that limit each device to its own zone.
- The public can read only the live status and active alerts. Operators sign in with Firebase Authentication.
- Passwords and keys stay in files that Git ignores (`secrets.h`, `pi.env`, `*-key.json`). Never commit them.

Details: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), "MQTT security".

## Team

- Lim Shou Zhuin
- Wun Lim Zhe
