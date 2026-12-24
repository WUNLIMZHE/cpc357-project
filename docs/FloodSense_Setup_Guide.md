# FloodSense — Hardware, Firmware & GCP Build Guide

**FloodSense: An Integrated IoT Framework for Urban Drainage Monitoring and Flash Flood Early Warning**
CPC357 · Group L

> This guide is written to be followed **top to bottom**. Each phase ends with a ✅ checkpoint — do not move on until the checkpoint passes. The device ↔ cloud steps follow the structure of **CPC357 Lab Sheet 5** (GCP VM → Mosquitto → firewall → PubSubClient sketch → Paho subscriber), with Firestore replacing MongoDB as shown in our architecture diagram.

---

## Table of Contents

0. [Overview & Build Order](#0-overview--build-order)
1. [Bill of Materials & Role of Each Device](#1-bill-of-materials--role-of-each-device)
2. [Physical Arrangement (with and without stands)](#2-physical-arrangement)
3. [Wiring — Maker Feather S3 (Zone 1 node)](#3-wiring--maker-feather-s3-zone-1-node)
4. [Wiring — Raspberry Pi (Zone 2 node + Camera A)](#4-wiring--raspberry-pi-zone-2-node--camera-a)
5. [MQTT Topic & Message Design](#5-mqtt-topic--message-design)
6. [GCP Phase 1 — VM + Mosquitto (Lab Sheet 5 §1–2)](#6-gcp-phase-1--vm--mosquitto-lab-sheet-5-12)
7. [Firmware — Maker Feather S3 (Lab Sheet 5 §3)](#7-firmware--maker-feather-s3-lab-sheet-5-3)
8. [Raspberry Pi Program](#8-raspberry-pi-program)
9. [GCP Phase 2 — Firestore + Paho Subscriber (Lab Sheet 5 §4–5 equivalent)](#9-gcp-phase-2--firestore--paho-subscriber)
10. [GCP Phase 3 — FastAPI on Cloud Run](#10-gcp-phase-3--fastapi-on-cloud-run)
11. [GCP Phase 4 — React PWA on Firebase Hosting + Auth](#11-gcp-phase-4--react-pwa-on-firebase-hosting--auth)
12. [GCP Phase 5 — Terraform + GitHub CI/CD](#12-gcp-phase-5--terraform--github-cicd)
13. [Calibration](#13-calibration)
14. [Scenario Test Script (Demo)](#14-scenario-test-script-demo)
15. [Troubleshooting](#15-troubleshooting)

---

## 0. Overview & Build Order

### 0.1 Architecture (from our design)

```mermaid
flowchart LR
    subgraph EDGE["Hardware layer (lab bench)"]
        F["Maker Feather S3<br/>Zone 1 node<br/>Ultrasonic A, C · Rain · IR<br/>Turbidity · pH · EC (TDS)<br/>External buzzer · road-block LED · RGB status"]
        P["Raspberry Pi<br/>Zone 2 node<br/>Ultrasonic B (Zone 2)<br/>Camera A mounted at A (Zone 1)<br/>image blockage detection"]
    end

    subgraph GCP["Google Cloud (provisioned by Terraform)"]
        subgraph VM["Compute Engine e2-micro"]
            M["Mosquitto broker :1883"]
            S["Paho subscriber<br/>process and evaluate"]
        end
        FS[("Firestore")]
        CR["Cloud Run<br/>FastAPI admin API"]
        FH["Firebase Hosting<br/>React PWA"]
        FA["Firebase Auth"]
    end

    U["Client devices<br/>PWA"]
    GH["GitHub"] -- "CI/CD (GitHub Actions)" --> GCP

    F <-- "MQTT 1883 telemetry / commands" --> M
    P <-- "MQTT 1883 telemetry / commands" --> M
    M --> S
    S -- "publish commands" --> M
    S <-- "write alerts and data, read thresholds" --> FS
    CR -- "store thresholds, cancel alerts" --> FS
    FH <-- "admin tasks (cancel alert, history)" --> CR
    FS -- "public real-time data, live alerts, live chart" --> FH
    FH --> FA
    U --> FH
```

### 0.2 Device split (why it is split this way)

| Node | Device | Why |
|---|---|---|
| **Zone 1 (high flood zone)** — Containers **A** and **C** | **Maker Feather S3** + breadboard 1 (main) + breadboard 3 (ultrasonic C junction) | It has the **ADC** needed for the analog sensors (turbidity, pH, EC) and drives the **external buzzer + road-block LED** shown beside it in the setup diagram. Also runs a **local fallback alarm**, so the buzzer works even if Wi-Fi is down (the flowchart puts the buzzer in the hardware layer). |
| **Zone 2 (downstream)** — Container **B** | **Raspberry Pi** + breadboard 2 | Stands in for the Zone 2 Feather of the setup diagram (we only have one Feather). The Pi has **no ADC**, so it takes the purely digital ultrasonic B. |
| **Camera A** — mounted on **Container A (Zone 1)** | plugged into the **Raspberry Pi** | The camera module only works with the Pi's CSI port, so it is *wired* to the Zone 2 Pi but *physically* sits on stand 1 over Container A, as in the setup diagram. Use a **30–50 cm CSI ribbon** (or put the Pi right beside A with the stock 15 cm ribbon). |

### 0.3 Build order (do it in this order)

| Phase | What | Checkpoint |
|---|---|---|
| A | Arrange containers (§2) | Water flows A → B by gravity; no electronics can get wet |
| B | GCP VM + Mosquitto + firewall (§6) | `mosquitto_sub`/`mosquitto_pub` works on VM **and** from your laptop |
| C | Wire + flash Feather (§3, §7) | VM `mosquitto_sub -t 'floodsense/#' -v` shows Feather JSON |
| D | Wire + run Pi (§4, §8) | VM shows Pi JSON + snapshot topic |
| E | Firestore + subscriber (§9) | Firestore `live/state` updates every few seconds; alerts appear |
| F | FastAPI on Cloud Run (§10) | `/health` returns ok; cancel alert works with token |
| G | React PWA (§11) | Dashboard shows live values, chart, alerts |
| H | Terraform + CI/CD (§12) | `terraform plan` clean; push to `main` deploys |
| I | Calibrate (§13) + rehearse demo (§14) | All 3 scenarios trigger correctly |

> **Tip:** Get **B → E** working by hand first (exactly like the lab). Write Terraform (H) afterwards to codify what already works. That way a Terraform mistake can't block your hardware testing.

### 0.4 Suggested repository layout

```
floodsense/
├── firmware/feather_zone1/feather_zone1.ino
├── raspberry-pi/zone2_node.py
├── vm/subscriber.py
├── vm/floodsense-subscriber.service
├── api/            (FastAPI: main.py, requirements.txt, Dockerfile)
├── web/            (React + Vite PWA)
├── infra/          (Terraform: main.tf, variables.tf, startup.sh)
├── firestore.rules
├── firebase.json
└── .github/workflows/deploy.yml
```

---

## 1. Bill of Materials & Role of Each Device

| # | Item | Qty | Node | Role / scenario |
|---|---|---|---|---|
| 1 | Maker Feather AIoT S3 + USB-C cable | 1 | Zone 1 | Main MCU for Zone 1 |
| 2 | Raspberry Pi (3B+/4/5) + PSU + microSD (Raspberry Pi OS) | 1 | Zone 2 | Ultrasonic B + host for Camera A |
| 3 | Raspberry Pi Camera Module + **30–50 cm** CSI ribbon | 1 | Zone 1 (wired to Pi) | **Camera A**: image-based blockage detection on Container A outlet |
| 4 | HC-SR04 ultrasonic sensor | 3 | A → Feather; C → breadboard 3 → Feather; B → Pi | Water level (flood + blockage diff) |
| 5 | Rain sensor module (YL-83/FC-37 + comparator board) | 1 | Feather | Rain detected (all scenarios) |
| 6 | IR obstacle sensor (FC-51 type) | 1 | Feather | Debris/plastic pack at A's outlet (blockage support) |
| 7 | Turbidity sensor (DFRobot SEN0189 or similar, analog) | 1 | Feather | Mud flood |
| 8 | pH sensor (PH-4502C board + probe) | 1 | Feather | Mud flood |
| 9 | **EC sensor: DFRobot Gravity EC Meter (K=1) V2.0** + K=1 probe (BNC) | 1 | Feather | Mud flood. EC replaces TDS: the sketch converts it (TDS ppm ≈ EC µS/cm × 0.5) |
| 9b | *(not used)* DS18B20 waterproof temperature probe + Gravity Pluggable Terminal V2 | — | — | Digital 1-Wire sensor: do **not** connect it to an analog pin (it reads a constant ~3.1 V). Optional later for temperature compensation |
| 10 | External buzzer (12 mm, 2-pin, active **or** passive) | 1 | Breadboard 3 → Feather GPIO39 | Evacuation alarm (the onboard GPIO12 buzzer is not used) |
| 11 | 5 mm red LED + 220 Ω resistor | 1 | Feather GPIO47 | **Road-block indicator** (replaces the SG90 servo barrier) |
| 12 | Onboard RGB LED (GPIO46), no wiring needed | — | Feather | Status only: green = normal, blinking red = alarm, amber = road blocked |
| 13 | Resistors for voltage dividers: **2 × (1 kΩ + 2 kΩ)** for ECHO A (bb1) and ECHO C (bb3), **2 × (10 kΩ + 20 kΩ)** for pH/turbidity, **1 × (1 kΩ + 2 kΩ)** for ECHO B on the Pi | 5 sets | both | **Protect 3.3 V GPIO/ADC from 5 V signals** (see §3.3) |
| 14 | Breadboards + M-M, F-M, F-F jumpers | 3 | both | bb1 = Feather (main), bb2 = Pi / ultrasonic B, bb3 = ultrasonic C junction |
| 15 | Containers (clear plastic preferred) | 3 | — | A (dirty, upstream), B (downstream), C (clean, flood zone) |
| 16 | Tube/straw + hot glue/Blu-Tack, binder clips | — | — | Pipe A → B, clamping sensors |
| 17 | Plastic pack with a block inside | 1 | — | Simulated debris blockage |
| 18 | Spray bottle, soil/mud, salt, vinegar/baking soda | — | — | Simulate rain / mud / EC (TDS) / pH changes |
| 19 | Tray or large basin under everything | 1 | — | Spill protection |

> ⚠️ **If you can't get resistors:** buy **HC-SR04P / RCWL-1601** ultrasonic sensors (these work at 3.3 V, so no divider is needed on ECHO). Turbidity and pH outputs **still** need a divider (or run those boards at 3.3 V, but their accuracy suffers).

### 1.1 Jumper wire & resistor checklist

Counted from the wiring in §3.5 (Feather) and §4 (Pi). **M** = male pin end, **F** = female socket end.
- Sensor modules and the Pi header have **male pins**, so they take the **F** end of an F-M jumper.
- The breadboard takes **M** ends.
- The LED and the buzzer have **male legs** and plug straight into the breadboards (LED → bb1, buzzer → bb3).

#### Jumper wires

| Node | Connection | Type | Qty |
|---|---|---|---|
| **Feather (Zone 1)** | Power: a2→left +, a4→left −, j7→right + | M-M | 3 |
| | GND bridge: left − rail ↔ right − rail (long, ~20 cm) | M-M | 1 |
| | Divider junction → GPIO: a23→a12, a24→a10, j24→j11 | M-M | 3 |
| | GND strip → rail: a29→left −, j28→right − | M-M | 2 |
| | Road-block LED signal: j10 (GPIO47) → j23 | M-M | 1 |
| | **bb1 ↔ bb3** (long, ~30 cm): right + → bb3 + rail, right − → bb3 − rail, bb3 a15 → j9 (TRIG C), bb3 a6 → j12 (ECHO C node) | M-M | 4 |
| | bb3: column 9 → − rail | M-M | 1 |
| | Buzzer signal: bb1 j13 (GPIO39) → bb3 f2 (long, ~30 cm) | M-M | 1 |
| | Buzzer GND: bb3 j5 → bb3 − rail | M-M | 1 |
| | EC board (+, −, A) | F-M | 3 |
| | IR FC-51 (VCC, GND, OUT) | F-M | 3 |
| | Rain comparator (VCC, GND, D0) | F-M | 3 |
| | PH-4502C (V+, G, Po) | F-M | 3 |
| | Turbidity board (V, G, A) | F-M | 3 |
| | Ultrasonic A (VCC, TRIG, ECHO, GND) | F-M | 4 |
| | Ultrasonic C (VCC → bb3 + rail, TRIG → bb3 e15, ECHO → bb3 e11, GND → bb3 e9) | F-M | 4 |
| **Raspberry Pi (Zone 2)** | Pi header pins 2, 6, 16, 18 → breadboard | F-M | 4 |
| | Ultrasonic B (VCC, TRIG, ECHO, GND) | F-M | 4 |
| | GND column (col 9) → − rail | M-M | 1 |
| | Rain plate ↔ comparator (usually included with the sensor) | F-F | 2 |

| Totals | M-M | F-M | F-F |
|---|---|---|---|
| Feather (bb1 + bb3) | 17 | 23 | 2 |
| Pi (bb2) | 1 | 8 | — |
| **Total** | **18** | **31** | **2** |
| **Buy (≈30% spare)** | **24** | **40** | **5** |

**Length:**
- Standard 20 cm jumpers work for everything on the breadboard.
- The **3 ultrasonics** (over the containers) and the **IR sensor** (on Container A's wall) are usually 30–50 cm away. Either buy **30 cm F-M** for those 15 wires, or extend a 20 cm F-M with a second **F-M** (male end into the first wire's female end). That needs **+15 F-M**, already covered by the 40 above if you use 30 cm wires.
- The pH, turbidity and EC probes have their own long cables, so their boards can sit next to the breadboard.

**Colours (optional, matches the diagrams):** red = 5 V, orange = 3.3 V, black = GND, any other colour = signal.

#### Resistors (¼ W)

| Value | Colour bands | Where | Qty |
|---|---|---|---|
| **1 kΩ** | brown-black-red | R1 of ECHO A (bb1), ECHO C (bb3), ECHO B (bb2) | **3** |
| **2 kΩ** | red-black-red | R2 of ECHO A, ECHO C, ECHO B | **3** |
| **10 kΩ** | brown-black-orange | R1 of pH and turbidity dividers | **2** |
| **20 kΩ** | red-black-orange | R2 of pH and turbidity dividers | **2** |
| **220 Ω** | red-red-brown | road-block LED on GPIO47 (bb1, h23 ↔ h25) | **1** |
| **Total** | | | **11** |

**Can't find 2 kΩ or 20 kΩ?** Any **1 : 2 ratio** works. For example, make R2 from **two R1-value resistors in series**:

| Option | Buy |
|---|---|
| Exact values (above) | 3 × 1 kΩ, 3 × 2 kΩ, 2 × 10 kΩ, 2 × 20 kΩ |
| Only 1 kΩ and 10 kΩ on hand | **9 × 1 kΩ** (3 per ECHO divider) + **6 × 10 kΩ** (3 per analog divider) |
| One value for everything | **15 × 10 kΩ** (3 per divider × 5 dividers). This works for the ECHO lines too |

Buy a few spares of each. Resistors are cheap, and a wrong-row mistake is easiest to fix with a fresh one.

#### Other small parts

| Item | Qty |
|---|---|
| Breadboard 1, 30-row (holds the Feather, as in your photo) | 1 |
| Breadboard 2, half-size (Pi + ultrasonic B divider) | 1 |
| Breadboard 3, half-size (ultrasonic C junction, next to Container C) | 1 |
| 5 mm red LED, 2-pin buzzer (active or passive) | 1 each |
| USB-C cable (Feather), Pi power supply | 1 each |
| Electrical tape / labels for the "3V3" and "5V" rails | — |

---

## 2. Physical Arrangement

### 2.1 Target arrangement (from proposal, with stands)

```
                     [Camera A]  (stand 1, looks down on A)
   ZONE 1 — high flood zone                                     ZONE 2 — downstream
 ┌───────────────────────────────────────────────┐        ┌──────────────────────────┐
 │  [US-C]            [Rain]       [US-A]        │        │        [US-B]            │
 │ (stand 2)        (stand 3)     (stand 4)      │        │       (stand 5)          │
 │ ┌─────────┐                    ┌─────────┐    │        │      ┌─────────┐         │
 │ │    C    │  turbidity/pH/EC → │    A    │ IR │        │      │    B    │         │
 │ │ clean,  │                    │ dirty,  │    │ pipe   │      │ clean,  │         │
 │ │ high    │                    │ high  ▣─┼────┼────────┼──────┼─▶ low   │         │
 │ └─────────┘                    └─────────┘    │ A → B  │      └─────────┘         │
 │  buzzer  LED   [Feather S3 Zone 1]            │        │   [Raspberry Pi Zone 2]  │
 └───────────────────────────────────────────────┘        └──────────────────────────┘
                     ▣ = plastic pack (blockage) at A's outlet
```

### 2.2 Temporary arrangement **without stands** (recommended for now)

Stands do two jobs: **(a)** hold the ultrasonic sensors and camera at a fixed height, and **(b)** make A sit higher than B so water flows. Here are no-stand replacements for each.

#### Option 1 (recommended): the "bridge bar" + book-stack method

**Side view:**

```
   Ultrasonic sensor taped FACE-DOWN on a ruler laid across the rim
                ┌──┐                          ┌──┐
   ═════════════╪US╪═════════════   ══════════╪US╪═════════   ← ruler / chopstick pair /
   ║            └──┘            ║   ║         └──┘        ║     stiff cardboard strip
   ║   ≥ 5 cm air gap           ║   ║                     ║     (tape both ends to rim)
   ║ ~~~~~~~~~~~~~~~~~~~~~~~~~~ ║   ║                     ║
   ║  Container A (UPSTREAM)    ║   ║                     ║
   ║                      ▣ ════╬═══╬══▶  pipe            ║
   ╚════════════════════════════╝   ║ ~~~~~~~~~~~~~~~~~~~ ║
   ┌────────────────────────────┐   ║  Container B (DOWN) ║
   │  books / box  (+8–10 cm)   │   ╚═════════════════════╝
   └────────────────────────────┘
══════════════════════════  TRAY / BASIN  ══════════════════════════════
```

| Device | No-stand method | Rules |
|---|---|---|
| **Ultrasonic A, B, C** | Tape the sensor **face-down** to the middle of a **ruler / two chopsticks / stiff cardboard strip** laid across the container rim. Fix both ends with tape or binder clips. | The sensor face must be **level** (a tilted face gives no echo). Keep **≥ 5 cm** between the sensor and the **maximum** water line (HC-SR04 blind zone ≈ 2–3 cm). If the container is too short, raise the bar on bottle caps or Lego blocks on the rim. |
| **Container A higher than B** | Put A on a **stack of books or an upside-down box** 8–10 cm tall. | Pipe A → B must slope **down** continuously. |
| **Camera A** | **Side view through the clear wall of A**: tape the camera to the face of a **book stack or cereal box** at the same height as A's outlet, 15–25 cm away, pointing at the outlet. | Needs a **clear** container A. Fix camera and container positions with tape. **The reference image becomes invalid if either moves** (re-calibrate, §13). |
| (Camera alt.) | **Cardboard gantry**: cut a large box into an arch over A, cut a hole in the top, tape the camera looking down. | Use this if A is not transparent. |
| **Rain sensor** | Tape the rain plate to the **lid of a container** or a plate, tilted ~20° by a book so water runs off. Use a spray bottle as "rain". | Keep the **comparator board** (blue PCB) **off** the plate and dry. |
| **Turbidity / pH / EC probes** | Clip the probe cables to A's rim with **binder clips / clothes pegs** so only the probe tips are submerged. | Turbidity sensor: only the clear probe tip is waterproof. **Keep pH and EC probes as far apart as possible** (see §15). |
| **IR sensor** | Tape it to the inside wall of A, **just above** the outlet, facing where the plastic pack sits. | Keep it above the water line (FC-51 is not waterproof). |
| **Feather / breadboard / Pi** | Put them on a **dry box behind** the containers, outside the tray. Bring sensors in with jumper extensions (F-F + M-M). | Electronics must never sit lower than the water. |

#### Option 2: Container-lid mount (very stable)

If the containers have lids: cut a hole in the lid the size of the two HC-SR04 "eyes", push the sensor through from above, and hot-glue or tape it. The lid becomes the stand and is automatically level. Cut a second hole for the probe cables.

### 2.3 Bench layout (top view, recommended)

```
 back of table (DRY ZONE — electronics on a box)
 ┌──────────────────────────────────────────────────────────────────────────┐
 │ [bb3 + buzzer]  [bb1 + Feather S3 + LED]  [power bank]   [Pi + bb2]      │
 └──┬──────────┬───────────────┬──────────────────────────────┬──────┬──────┘
    │ US-C     │ jumpers       │      CSI ribbon 30–50 cm ◀───┘      │ US-B
 ┌──▼──────────▼───────────────▼─────────────────────────────────────▼──────┐
 │ TRAY                          [Camera A on stand 1]                      │
 │   ┌──────┐      [Rain plate      ┌──────┐ (on books)     ┌──────┐        │
 │   │  C   │       on lid]         │  A   │═══ pipe ══════▶│  B   │        │
 │   │US-C  │                       │US-A  │                │US-B  │        │
 │   └──────┘                       └──────┘                └──────┘        │
 └──────────────────────────────────────────────────────────────────────────┘
 front of table (audience side)
```

> 📌 Camera A belongs to **Zone 1** (it watches Container A) but must plug into the Pi. With a **30–50 cm CSI ribbon** the Pi stays in Zone 2 beside Container B. With only the stock **15 cm** ribbon, place the Pi right beside Container A instead and reach ultrasonic B with 30 cm jumper extensions.
>
> 📌 Breadboard 3 sits next to **Container C**, so only 5 long wires (5 V, GND, TRIG C, ECHO C node, buzzer signal) run back to the Feather. The buzzer on bb3 sits next to C, where the setup diagram draws it.

✅ **Checkpoint A:** Pour water into A. It flows to B through the pipe. With the plastic pack at the outlet, A's level stays clearly higher than B's. Nothing electronic is inside the tray.

---

## 3. Wiring — Maker Feather S3 (Zone 1 node)

### 3.1 Confirmed Maker Feather AIoT S3 pinout (from your board photo)

The pinout below is checked against your photo and Cytron's official pin definitions (the Arduino-ESP32 `pins_arduino.h` and the CircuitPython `pins.c` for this board).

**Physical placement (same as the photo):** a 30-row breadboard with USB-C at the top.
- **Left header:** column **b**, rows **1–16**. The only free hole in each of those rows is column **a**.
- **Right header:** column **i**, rows **5–16**. The only free hole is column **j**.
- The board body covers columns c–h down to about row 22, so the **free rows for resistors are 23–30**.

| Row | Left header (col b) | GPIO | | Row | Right header (col i) | GPIO |
|---|---|---|---|---|---|---|
| 1 | RST | — | | 5 | BAT | — |
| 2 | **3V3** | power | | 6 | EN | — |
| 3 | VP *(switched peripheral power, don't use)* | — | | 7 | **USB** (5 V when USB-powered) | power |
| 4 | **GND** | power | | 8 | 14 | GPIO14 |
| 5 | A0 | GPIO10 | | 9 | 21 | GPIO21 |
| 6 | A1 | GPIO9 | | 10 | 47 | GPIO47 |
| 7 | A2 | GPIO6 | | 11 | 48 | GPIO48 |
| 8 | A3 | GPIO5 | | 12 | 38 | GPIO38 |
| 9 | A4 | GPIO4 | | 13 | 39 | GPIO39 |
| 10 | A5 | GPIO7 | | 14 | 40 | GPIO40 |
| 11 | SCK | GPIO17 | | 15 | SCL | GPIO41 |
| 12 | MO | GPIO8 | | 16 | SDA | GPIO42 |
| 13 | MI | GPIO18 | | | | |
| 14 | RX | GPIO16 | | | | |
| 15 | TX | GPIO15 | | | | |
| 16 | DBG | debug UART | | | | |

**Onboard (no wiring):**
- Piezo buzzer = **GPIO12**: **not used** (we use an external buzzer on GPIO39, as in the setup diagram).
- RGB LED = **GPIO46** (the `#46` mark). Used as a status LED. It is powered from the VP rail, so the sketch sets **VP_EN = GPIO11 HIGH**.
- User button = **GPIO3** (`#3`). Status LED = GPIO2. Boot button = GPIO0.

### 3.2 ESP32-S3 rules that decided the pin choice

1. **Analog only on ADC1.** The ESP32-S3 can't read ADC2 (GPIO11–20) while Wi-Fi is on. The ADC1 pins on the headers are **A0 (10), A1 (9), A2 (6), A3 (5), A4 (4), A5 (7) and MO (8)**. The right-header pins (14, 21, 38–48) are **digital only** for us.
2. **Avoid** these:
   - GPIO2: it drives the onboard LED.
   - GPIO3: it is the user button, and its pull-up would distort analog readings.
   - The VP pin.
   - The DBG pin.
   - The **bottom-left Maker port**, which shares A4 and A5.
3. **3.3 V logic.** Every 5 V signal goes through a voltage divider: the two ultrasonic ECHOs, turbidity AOUT and pH Po.
4. **Power:**
   - The **USB** pin (right header, row 7) gives 5 V for the ultrasonics (C via breadboard 3), pH board and turbidity board.
   - The **3V3** pin (row 2) powers the EC meter, rain and IR, so their outputs are 3.3 V-safe (EC output ≤ 3.4 V at 5 V, ≤ 3.3 V at 3.3 V).
   - The only header **GND** is on the left (row 4). Bridge the left and right − rails together.
5. The board has small **indicator LEDs beside each GPIO**. Flicker on the TRIG pins is normal.

### 3.3 Pin assignment (final)

| Device | Device pin | Goes to | Feather pin (row) | GPIO |
|---|---|---|---|---|
| **EC Meter K=1 (Gravity)** | + / − | left + rail (3V3) / left − rail | — | — |
| | A | **a7** | A2 (row 7) | **GPIO6** |
| **IR FC-51** | VCC / GND | left + / left − | — | — |
| | OUT | **a8** | A3 (row 8) | **GPIO5** |
| **Rain module** | VCC / GND | left + / left − | — | — |
| | D0 | **a9** | A4 (row 9) | **GPIO4** (same as Lab Sheet 5) |
| **Turbidity** | V / G | **right + rail (5 V)** / left − rail | — | — |
| | A (≤4.5 V) | **a27** → divider → a24 → jumper → **a10** | A5 (row 10) | **GPIO7** |
| **pH PH-4502C** | V+ / G | **right + rail (5 V)** / left − rail | — | — |
| | Po | **a26** → divider → a23 → jumper → **a12** | MO (row 12) | **GPIO8** |
| **Ultrasonic A** | VCC / GND | right + / right − | — | — |
| | TRIG | **j8** | 14 (row 8) | **GPIO14** |
| | ECHO | **j27** → divider → j24 → jumper → **j11** | 48 (row 11) | **GPIO48** |
| **Ultrasonic C** (via **breadboard 3**) | VCC / GND | bb3 + / − rail (fed from bb1 right + / right −) | — | — |
| | TRIG | bb3 **e15** → bb3 a15 → jumper → **j9** | 21 (row 9) | **GPIO21** |
| | ECHO | bb3 **e11** → divider → bb3 a6 → jumper → **j12** | 38 (row 12) | **GPIO38** |
| **Road-block LED** | anode (+, long leg) / cathode (−) | **g25** / **g28** (GND strip); 220 Ω h23 ↔ h25 | — | — |
| | signal | **j10** → jumper → **j23** | 47 (row 10) | **GPIO47** |
| **Buzzer** (external, on **breadboard 3**) | + leg / − leg | bb3 **g2** / bb3 **g5** (j5 → bb3 − rail) | 39 (row 13): bb1 **j13** → jumper → bb3 **f2** | **GPIO39** |
| **Status LED** | onboard RGB | — | — | GPIO46 (+ GPIO11 HIGH) |
| *(spare)* | | | 40, A0, A1, SCK, MI, RX, TX | |

> **EC meter:** connect the Gravity EC Meter's own 3-pin cable: **A → a7**, **+ → left + (3.3 V)**, **− → left −**. The steel-tube probe on a *Pluggable Terminal* is a DS18B20 **temperature** sensor, not EC/TDS.

### 3.4 Breadboard wiring illustration — Zone 1

![Zone 1 wiring — Maker Feather AIoT S3](images/feather_zone1_wiring.png)

> To regenerate or edit the image, run `python images/gen_wiring.py` (renders the PNGs with headless Chrome/Edge). Open the `.svg` in a browser to zoom in.
>
> **Changes from the first version:** SG90 servo removed → **LED (GPIO47) + external buzzer (GPIO39)**; ultrasonic C and its divider moved to **breadboard 3**, which frees g23, h23, h26, j23 and j26 on breadboard 1. The buzzer plugs into the empty bottom half of breadboard 3.

### 3.5 Hole-by-hole build list (follow in order)

**Power first** (USB unplugged):

| # | From | To | Wire |
|---|---|---|---|
| 1 | a2 (3V3) | left **+** rail | orange |
| 2 | a4 (GND) | left **−** rail | black |
| 3 | j7 (USB 5 V) | right **+** rail | red |
| 4 | left − rail (bottom) | right − rail (bottom) | black (GND bridge) |

**Voltage dividers** (rows 23–29, below the board):

| Divider | Node row (→ GPIO jumper) | R1 (node ↔ input) | Input row (5 V signal in) | R2 (node ↔ GND strip) | GND strip |
|---|---|---|---|---|---|
| **pH Po** | a23 → jumper → a12 (GPIO8) | **10 kΩ** b23 ↔ b26 | a26 ← pH Po | **20 kΩ** c23 ↔ c29 | a29 → left − rail |
| **Turbidity** | a24 → jumper → a10 (GPIO7) | **10 kΩ** d24 ↔ d27 | a27 ← turbidity A | **20 kΩ** e24 ↔ e29 | (same row 29) |
| **ECHO A** | j24 → jumper → j11 (GPIO48) | **1 kΩ** i24 ↔ i27 | j27 ← US-A ECHO | **2 kΩ** f24 ↔ f28 | j28 → right − rail |
| **ECHO C** (on **bb3**) | bb3 column 6 → a6 → jumper → j12 (GPIO38) | **1 kΩ** b6 ↔ b11 | bb3 e11 ← US-C ECHO | **2 kΩ** d6 ↔ d9 | bb3 a9 → bb3 − rail |

**Road-block LED** (bb1, right side, rows 23–28):

| # | From | To | Part |
|---|---|---|---|
| 1 | j10 (GPIO47) | j23 | M-M jumper (pink) |
| 2 | h23 | h25 | **220 Ω** (red-red-brown) |
| 3 | g25 | g28 | **LED**: long leg (+) in g25, short leg (−) in g28 (row 28 = GND strip) |

**Buzzer** (plugged straight into **breadboard 3**, bottom half; each column f–j is one connected strip):

| # | From | To | Part |
|---|---|---|---|
| 1 | buzzer **+** leg (under the "+" mark) | bb3 **g2** | leg |
| 2 | buzzer **−** leg | bb3 **g5** | leg (legs are ~7.5 mm = 3 holes apart) |
| 3 | bb1 **j13** (GPIO39) | bb3 **f2** | long M-M (~30 cm) |
| 4 | bb3 **j5** | bb3 **− rail** | short M-M |

If the legs are only 2 holes apart, use **g2 + g4** and move jumper 4 to **j4**.

**Breadboard 3 (ultrasonic C)** — same layout as the Pi breadboard in §4: bb1 right + → bb3 + rail, bb1 right − → bb3 − rail, bb3 a15 → j9, bb3 a6 → j12, bb3 a9 → bb3 − rail; US-C VCC → bb3 + rail, TRIG → e15, ECHO → e11, GND → e9.

Resistor colour bands: 1 kΩ = brown-black-red, 2 kΩ = red-black-red, 10 kΩ = brown-black-orange, 20 kΩ = red-black-orange.
A resistor lead can pass over the rows in between. Only the two holes it is pushed into matter.

**Then the sensors:** follow the table in §3.3 (direct signals go into a7, a8, a9 and j8; ultrasonic C and the buzzer through breadboard 3).

### 3.6 Voltage divider (used 4×)

```
   5 V signal (ECHO / AOUT / Po)  ──► input row
          │
         ┌┴┐  R1 = 1 kΩ (ECHO)  or 10 kΩ (pH / turbidity)
         └┬┘
          ├──────────────► node row ──jumper──► Feather GPIO   Vout = 5 × R2/(R1+R2) ≈ 3.33 V
         ┌┴┐  R2 = 2 kΩ             or 20 kΩ
         └┬┘
          │
         GND strip ──► − rail
```

**No 2 kΩ / 20 kΩ resistor?** Use **three equal resistors**: one on top and **two in series** on the bottom (same 1:2 ratio).
In the code, the analog divider factor is `DIV_RATIO = (R1+R2)/R2 = 1.5`.

### 3.7 Rail plan

```
  LEFT rails  (+) = 3.3 V from a2 (3V3)   → EC meter, IR, Rain
              (−) = GND  from a4          → all left-side grounds, row-29 GND strip
  RIGHT rails (+) = 5 V  from j7 (USB)    → Ultrasonic A, bb3 + rail (Ultrasonic C), pH V+, Turbidity V
              (−) = GND  via bridge       → all right-side grounds, row-28 GND strip (ECHO A R2, LED −),
                                            bb3 − rail (ECHO C R2, US-C GND, buzzer −)
```

⚠️ **Never connect the 5 V rail to the 3.3 V rail.** Label them with tape ("3V3" left, "5V" right).

✅ **Checkpoint C-wiring:** With USB connected and **before** flashing the full sketch, measure with a multimeter: every divider node reads **≤ 3.3 V**.

---

## 4. Wiring — Raspberry Pi (Zone 2 node + Camera A)

### 4.1 Pin table

| Device | Device pin | Pi physical pin | BCM GPIO |
|---|---|---|---|
| **Ultrasonic B** | VCC | **Pin 2** (5 V) | — |
| | GND | **Pin 6** (GND) | — |
| | TRIG | **Pin 16** | GPIO 23 |
| | ECHO | **Pin 18 via 1 kΩ / 2 kΩ divider** | GPIO 24 |
| **Camera Module (Camera A)** | 30–50 cm ribbon | **CSI camera connector** | — (camera is mounted at Container A, Zone 1) |

⚠️ **Pi GPIO pins are NOT 5 V tolerant.** Connecting HC-SR04 ECHO directly can permanently damage the Pi. **Always use the divider.**

### 4.2 Diagram

![Zone 2 wiring — Raspberry Pi](images/rpi_zone2_wiring.png)

```
  Raspberry Pi 40-pin header (top-left corner)
        3V3  (1) (2)  5V ──────────────────────────┐
             (3) (4)                                │
             (5) (6)  GND ──────────────────────┐   │
             (7) (8)                            │   │
             (9) (10)                           │   │      ┌──────────────┐
            (11) (12)                           │   └─────▶│ VCC          │
            (13) (14)                           │          │ ULTRASONIC B │
            (15) (16) GPIO23 ──────────────────────────────▶│ TRIG (Cont. B)│
            (17) (18) GPIO24 ◀──────┬──[1kΩ]───────────────│ ECHO         │
                                     │                      │              │
                                   [2kΩ]          ┌────────│ GND          │
                                     │            │        └──────────────┘
                                     └── GND ◀────┘ (pin 6)

  Camera: lift the CSI connector latch → insert ribbon
          (Pi 4: blue side faces the USB/Ethernet ports; Pi 5: use the 22→15-pin cable,
           contacts toward the board) → press latch down.
```

✅ **Checkpoint D-wiring:** `rpicam-hello -t 5000` (or `libcamera-hello` on older OS) shows a preview; the ultrasonic test in §8 prints sensible distances.

---

## 5. MQTT Topic & Message Design

| Topic | Direction | Publisher → Subscriber | Payload |
|---|---|---|---|
| `floodsense/zone1/telemetry` | up | Feather → VM | JSON every **5 s** |
| `floodsense/zone1/status` | up | Feather (LWT) | `online` / `offline` (retained) |
| `floodsense/zone1/cmd` | down | VM → Feather | `{"alarm":1,"barrier":1,"mute":0,"reason":"FLOOD"}` (retained). `alarm` = buzzer, `barrier` = road-block LED |
| `floodsense/zone2/telemetry` | up | Pi → VM | JSON every **5 s** |
| `floodsense/zone2/snapshot` | up | Pi → VM | JSON with base64 JPEG thumbnail every **30 s** |
| `floodsense/zone2/status` | up | Pi (LWT) | `online` / `offline` |
| `floodsense/zone2/cmd` | down | VM → Pi | `{"capture":1}` or `{"recalibrate":1}` |

**Zone 1 telemetry example**

```json
{"device":"feather-zone1","levelA_cm":12.4,"levelA_pct":82,"levelC_cm":11.0,"levelC_pct":73,
 "rain":true,"ir_blocked":false,"turbidity_v":3.61,"turbidity_ntu":812,"ph":6.84,
 "ec_mscm":0.430,"tds_ppm":215,"local_alarm":true,"uptime_s":1234}
```

**Zone 2 telemetry example**

```json
{"device":"rpi-zone2","levelB_cm":3.2,"levelB_pct":21,"image_blocked":true,"image_score":0.27}
```

**Firestore data model** (written only by the VM subscriber and the FastAPI service):

| Collection / doc | Contents | Read by |
|---|---|---|
| `live/state` | Latest merged Zone 1 + Zone 2 values + `updated_at` | Public dashboard (real-time) |
| `live/camera` | Latest thumbnail (base64) + `blocked` + `ts` | Public dashboard |
| `readings/{auto}` | History sample every 30 s | Live chart + FastAPI `/history` |
| `alerts/{auto}` | `type` (FLOOD / BLOCKAGE / MUD), `severity`, `status` (active / cancelled / resolved), `details`, timestamps | Public dashboard; admin cancels via FastAPI |
| `config/thresholds` | Alert thresholds (edited by admin via FastAPI) | VM subscriber (live listener) |

---

## 6. GCP Phase 1 — VM + Mosquitto (Lab Sheet 5 §1–2)

Follow **Lab Sheet 5 Sections 1.1 – 2.3 exactly**. FloodSense-specific changes are marked **⭐**.

### 6.1 Project, billing, API (Lab §1.1–1.2)

1. Claim the education credits → create project (e.g. `floodsense-groupl`).
2. **Billing → link the project to "Billing Account for Education"** (otherwise your own card is charged).
3. Enable **Compute Engine API**.
4. ⭐ Also enable now (we need them later): **Cloud Firestore API, Cloud Run Admin API, Artifact Registry API, Cloud Build API, IAM API.**

### 6.2 Create the VM (Lab §1.2)

Compute Engine → VM instances → **Create instance**:

| Setting | Value |
|---|---|
| Name | ⭐ `floodsense-broker` |
| Region / zone | ⭐ `us-central1` (e2-micro free-tier region) |
| Machine type | ⭐ **e2-micro** (as in architecture) |
| OS and storage | Ubuntu **26.04 LTS x86/64** (as in lab) |
| ⭐ **Security → Access scopes** | **"Allow full access to all Cloud APIs"** (needed so the subscriber can write Firestore — see §9.2) |
| ⭐ Networking → Network tags | `mqtt-broker` |

Click **Create** → **SSH** → **Authorize** → run:

```bash
sudo apt-get update && sudo apt-get upgrade -y
```

⭐ **Reserve a static external IP** (so the Feather/Pi code never needs to change): VPC Network → IP addresses → find the VM's ephemeral IP → **Reserve / Promote to static**. Write it down as `MQTT_SERVER`.

### 6.3 Install Mosquitto (Lab §2.1)

```bash
sudo apt-get install -y mosquitto mosquitto-clients
sudo systemctl status mosquitto
sudo systemctl enable mosquitto
sudo systemctl start mosquitto
```

### 6.4 Firewall rule (Lab §2.2)

VPC Network → Firewall → **Create firewall rule**. Use exactly the lab's values:
`allow-mqtt-1883`, Ingress, Allow, All instances (or ⭐ target tag `mqtt-broker`), source `0.0.0.0/0`, **TCP 1883**.

### 6.5 Mosquitto config (Lab §2.2)

```bash
sudo nano /etc/mosquitto/mosquitto.conf
```

```conf
# Place your local configuration in /etc/mosquitto/conf.d/
#pid_file /run/mosquitto/mosquitto.pid

# Listen on all interfaces for non-TLS MQTT
listener 1883 0.0.0.0
allow_anonymous true

persistence true
persistence_location /var/lib/mosquitto/

log_dest file /var/log/mosquitto/mosquitto.log
include_dir /etc/mosquitto/conf.d
```

```bash
sudo systemctl restart mosquitto
```

### 6.6 Test (Lab §2.3)

SSH window 1:

```bash
mosquitto_sub -t 'floodsense/#' -v
```

SSH window 2:

```bash
mosquitto_pub -t floodsense/test -m "CPC357 FloodSense"
```

⭐ **Also test from your laptop** (proves the firewall works). Install Mosquitto on Windows or use MQTT Explorer, then run:

```bash
mosquitto_pub -h <VM_EXTERNAL_IP> -t floodsense/test -m "from laptop"
```

### 6.7 Paho library (Lab §2.4)

```bash
sudo apt install -y python3-paho-mqtt python3-venv
```

(For the Firestore subscriber we use a **venv** in §9, because Ubuntu 26.04 blocks system-wide `pip install`.)

✅ **Checkpoint B:** Window 1 shows both the VM's and the laptop's messages.

> 🔒 **Security note:** non-TLS, anonymous MQTT is acceptable for the lab demo, as Lab Sheet 5 states. For extra marks, add `password_file` and port 8883 with TLS later.

---

## 7. Firmware — Maker Feather S3 (Lab Sheet 5 §3)

### 7.1 Arduino IDE setup (Lab §3.1)

1. **Boards Manager** → install **esp32 by Espressif Systems** (v3.x).
2. Board: **"Cytron Maker Feather AIoT S3"**. If it isn't listed, use **"ESP32S3 Dev Module"** with **USB CDC On Boot: Enabled**.
3. Use **esp32 core v3.x**: the sketch uses `rgbLedWrite()`. On core 2.x, rename it to `neopixelWrite()`.
4. **Library Manager** → install:
   - **PubSubClient** by Nick O'Leary (same as lab)
5. **Wi-Fi must be 2.4 GHz** (Lab §3.2 note). Set your phone hotspot to 2.4 GHz or mixed mode.

### 7.2 Step 1 — sensor-only test sketch (do this first!)

Before adding MQTT, flash this to check every sensor on the Serial Monitor (115200 baud). It isolates wiring problems from network problems.

> 📁 Ready-to-open file: **`firmware/feather_hw_test/feather_hw_test.ino`** (compiled OK on esp32 core 3.3.12, board "Cytron Maker Feather AIoT S3").

```cpp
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
  Serial.printf("pH           : %4d mV at GPIO8 (x1.5 = %4.2f V)  %s\n", ph, ph * 1.5f / 1000, dividerHint(ph));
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
```

✅ Work through this checklist. Every line prints `OK` or a hint telling you what to check:

| Component | Test | Expected |
|---|---|---|
| RGB + road-block LED + buzzer | Reset the board | RGB blue, LED on 1 s, short beep |
| Road-block LED | type `l` | LED toggles |
| Buzzer | type `b`, then `d` | `b` beeps. If `d` also beeps → **active** buzzer (`BUZZER_ACTIVE = true` allowed); if `d` only clicks → **passive** (keep `false`) |
| Ultrasonic A / C | hand 10 cm below each sensor | distance ≈ 10 cm; `-1` = wiring problem (for C, check the 4 bb1 ↔ bb3 wires) |
| Turbidity / pH | probes in water | `OK`, pin voltage between ~50 and 3250 mV |
| EC (K=1) | probe in air → tap water → salt water | ~0 mV → tens to a few hundred mV → higher. Stuck at ~3060 mV = wrong sensor on a7 (e.g. the DS18B20 temperature probe) |
| Rain | spray the plate | `dry` → `WET` |
| IR | hand / plastic pack in front | `clear` → `OBJECT` | **Write down `distA`/`distC` with the containers EMPTY**: these are `SENSOR_HEIGHT_A_CM` / `SENSOR_HEIGHT_C_CM` for §7.3.

### 7.3 Step 2 — full Zone 1 sketch (Lab Sheet 5 template, extended)

This keeps the Lab Sheet 5 structure (`THINGNAME`, Wi-Fi config, MQTT config, `setup_wifi()`, `reconnect()`, `setup()`, `loop()` + `client.publish`). Additions are marked `// [FloodSense]`.

> Changes from the lab template, and why:
> - **`millis()` timing instead of `delay(1000)`**, so `client.loop()` runs constantly and cloud commands (alarm on/off) arrive instantly.
> - **Non-blocking reconnect.** The lab's `while` loop would freeze the **local flood alarm** whenever the broker is down.
> - **`client.setBufferSize(512)`.** PubSubClient's default 256-byte buffer is too small for our JSON.
> - **`setCallback()` + `subscribe()`**, because the architecture has the broker publishing commands back to the devices.

> 📁 Ready-to-open file: **`firmware/feather_zone1/feather_zone1.ino`** (compiled OK on esp32 core 3.3.12).

Change `WIFI_SSID`, `WIFI_PWD`, `MQTT_SERVER`, the calibration constants, and `BUZZER_ACTIVE` (from the `d` test in §7.2).

```cpp
/*
 * FloodSense - Zone 1 node (Maker Feather AIoT S3)
 * Containers A (upstream, dirty) and C (flood zone, clean)
 * Based on CPC357 Lab Sheet 5 (PubSubClient + WiFi template)
 */
#include <PubSubClient.h>
#include <WiFi.h>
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
const int PH_PIN        = 8;   // MO  (left row 12) ADC1, via 10k/20k divider
const int TRIG_A = 14, ECHO_A = 48;  // right rows 8 / 11 (ECHO via 1k/2k divider)
const int TRIG_C = 21, ECHO_C = 38;  // right rows 9 / 12, wired through breadboard 3 (ECHO via 1k/2k divider)

// ---------------- Calibration (see Section 13) ----------------
const float SENSOR_HEIGHT_A_CM = 20.0;  // sensor face -> bottom of EMPTY container A
const float SENSOR_HEIGHT_C_CM = 20.0;  // sensor face -> bottom of EMPTY container C
const float MAX_LEVEL_A_CM     = 15.0;  // water height considered "100% / overflow" in A
const float MAX_LEVEL_C_CM     = 15.0;
const float DIV_RATIO          = 1.5;   // (R1+R2)/R2 for 10k/20k divider
const float TURB_CLEAN_V       = 4.20;  // turbidity sensor voltage (5V scale) in CLEAN water
const float PH_NEUTRAL_V       = 1.50;  // pH board output at pH 7 (Gravity pH V2: ~1.50 V; calibrate with pH 7 buffer)
const float PH_SLOPE_V         = 0.1775; // volts per pH unit (Gravity pH V2 default: pH4 ~2.03 V, pH7 ~1.50 V)
const float EC_K               = 1.0;   // EC cell constant (1413 uS/cm buffer: EC_K = 1.413 / reported mS/cm)
const float WATER_TEMP_C       = 25.0;  // water temperature used for EC compensation (no temperature probe)
const float LOCAL_FLOOD_PCT    = 70.0;  // [FloodSense] local fallback threshold

// [FloodSense] Buzzer type: false = passive piezo (needs tone), true = active buzzer (just HIGH).
// tone() also works on most active buzzers, so leave false if unsure.
const bool BUZZER_ACTIVE     = false;
const bool BUZZER_ACTIVE_LOW = false;   // true for 3-pin modules that sound when I/O = LOW

// WiFi configuration
const char* WIFI_SSID = "******************";
const char* WIFI_PWD  = "******************";

// MQTT configuration
const char* MQTT_SERVER       = "34.xx.xx.xx";               // VM static external IP
const int   MQTT_PORT         = 1883;                        // Non-TLS communication port
const char* MQTT_TOPIC        = "floodsense/zone1/telemetry";
const char* MQTT_CMD_TOPIC    = "floodsense/zone1/cmd";      // [FloodSense]
const char* MQTT_STATUS_TOPIC = "floodsense/zone1/status";   // [FloodSense] LWT
const unsigned long PUBLISH_INTERVAL_MS = 5000;

char buffer[512] = "";   // Message buffer (bigger than lab: JSON payload)
WiFiClient espClient;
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
  // connect(id, willTopic, willQos, willRetain, willMessage)
  if (client.connect(THINGNAME, MQTT_STATUS_TOPIC, 1, true, "offline")) {
    Serial.println("Connected to GCP MQTT");
    client.publish(MQTT_STATUS_TOPIC, "online", true);
    client.subscribe(MQTT_CMD_TOPIC);
  } else {
    Serial.print("Failed, rc = ");
    Serial.print(client.state());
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
  v5 += (4.20f - TURB_CLEAN_V);                       // shift so clean water = 4.2V
  if (v5 < 2.5f) return 3000;
  float ntu = -1120.4f * v5 * v5 + 5742.3f * v5 - 4352.9f;
  return ntu < 0 ? 0 : ntu;
}

float phValue(float v5) { return 7.0f + (PH_NEUTRAL_V - v5) / PH_SLOPE_V; }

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
  bool barrierOn = (localFlood || cloudBarrier) && !muted;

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
  float phV   = readVolts(PH_PIN) * DIV_RATIO;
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

  Serial.println(buffer);
  if (client.connected()) {
    if (!client.publish(MQTT_TOPIC, buffer)) {
      Serial.println("MQTT publish failed!");
    }
  }
}
```

✅ **Checkpoint C:** On the VM, `mosquitto_sub -t 'floodsense/#' -v` prints the JSON every 5 s. Then test the downlink from the VM:

```bash
mosquitto_pub -t floodsense/zone1/cmd -m '{"alarm":1,"barrier":1,"mute":0}' -r   # buzzer + road-block LED ON
mosquitto_pub -t floodsense/zone1/cmd -m '{"alarm":0,"barrier":0,"mute":0}' -r   # OFF
```

---

## 8. Raspberry Pi Program

### 8.1 Pi setup

1. Flash **Raspberry Pi OS (64-bit)** with Raspberry Pi Imager. In the Imager settings, set the hostname `floodsense-pi`, enable SSH, and set the **2.4 GHz or same Wi-Fi** as the Feather.
2. SSH in and install the packages (all from apt, so no venv is needed):

```bash
sudo apt update && sudo apt full-upgrade -y
sudo apt install -y python3-picamera2 python3-opencv python3-paho-mqtt python3-gpiozero python3-lgpio
rpicam-hello -t 5000          # camera test (older OS: libcamera-hello)
```

3. Quick ultrasonic test:

```bash
python3 -c "from gpiozero import DistanceSensor; import time; s=DistanceSensor(echo=24,trigger=23,max_distance=1); [print(round(s.distance*100,1),'cm') or time.sleep(0.5) for _ in range(10)]"
```

### 8.2 Blockage detection approach (simple + explainable)

1. **Calibrate:** with Container A in its **normal (unblocked)** state, save a **reference image**.
2. Each cycle: take a frame, crop the **ROI** (region around A's outlet), convert both to grayscale and blur, then compute `absdiff`.
3. `image_score` = fraction of ROI pixels that changed by more than 35 grey levels.
4. If `image_score > 0.12` for **2 consecutive frames**, set `image_blocked = true`. The plastic pack appearing at the outlet causes a large change.

This is lightweight, needs no ML model, runs on any Pi, and is easy to explain in the report. (Optional upgrade: replace it with a TFLite classifier later.)

### 8.3 `zone2_node.py`

```python
#!/usr/bin/env python3
"""
FloodSense - Zone 2 node (Raspberry Pi)
 - Ultrasonic B (downstream Container B)
 - Camera A (image-based blockage detection on Container A outlet)
Usage:
  python3 zone2_node.py --calibrate   # save reference image (A unblocked) + print ROI help
  python3 zone2_node.py               # run
"""
import argparse, base64, json, os, sys, time

import cv2
import paho.mqtt.client as mqtt
from gpiozero import DistanceSensor
from picamera2 import Picamera2

# ---------------- Configuration ----------------
MQTT_SERVER = "34.xx.xx.xx"            # VM static external IP
MQTT_PORT = 1883
CLIENT_ID = "FloodSense-RPi-Zone2-GroupL"
T_TELEMETRY = "floodsense/zone2/telemetry"
T_SNAPSHOT = "floodsense/zone2/snapshot"
T_STATUS = "floodsense/zone2/status"
T_CMD = "floodsense/zone2/cmd"

SENSOR_HEIGHT_B_CM = 20.0   # sensor face -> bottom of EMPTY container B (see Section 13)
MAX_LEVEL_B_CM = 15.0
TELEMETRY_EVERY_S = 5
SNAPSHOT_EVERY_S = 30

REF_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "reference.jpg")
ROI = (200, 180, 240, 200)  # x, y, w, h around Container A outlet (640x480 frame) - tune!
PIXEL_DIFF = 35             # grey-level change to count a pixel as "changed"
BLOCK_SCORE = 0.12          # fraction of ROI changed => blocked
CONSECUTIVE = 2

# ---------------- Hardware ----------------
sensor_b = DistanceSensor(echo=24, trigger=23, max_distance=1.0)
picam2 = Picamera2()
picam2.configure(picam2.create_still_configuration(main={"size": (640, 480), "format": "RGB888"}))
picam2.start()
time.sleep(2)  # let auto-exposure settle

def capture():
    return picam2.capture_array()  # "RGB888" in picamera2 = BGR order, OpenCV-ready

def roi_gray(frame):
    x, y, w, h = ROI
    g = cv2.cvtColor(frame[y:y + h, x:x + w], cv2.COLOR_BGR2GRAY)
    return cv2.GaussianBlur(g, (7, 7), 0)

def calibrate():
    frame = capture()
    cv2.imwrite(REF_PATH, frame)
    x, y, w, h = ROI
    preview = frame.copy()
    cv2.rectangle(preview, (x, y), (x + w, y + h), (0, 0, 255), 2)
    cv2.imwrite(REF_PATH.replace(".jpg", "_roi_preview.jpg"), preview)
    print(f"Saved {REF_PATH}. Open reference_roi_preview.jpg and adjust ROI so the red box covers A's outlet.")

def level_b():
    readings = sorted(sensor_b.distance * 100 for _ in range(5))
    dist = readings[2]  # median
    level = max(0.0, min(SENSOR_HEIGHT_B_CM - dist, MAX_LEVEL_B_CM))
    return round(level, 1), round(level / MAX_LEVEL_B_CM * 100), round(dist, 1)

def thumbnail_b64(frame):
    small = cv2.resize(frame, (320, 240))
    ok, jpg = cv2.imencode(".jpg", small, [cv2.IMWRITE_JPEG_QUALITY, 60])
    return base64.b64encode(jpg.tobytes()).decode()

# ---------------- MQTT ----------------
force_snapshot = False
want_recalibrate = False

def on_connect(client, userdata, flags, reason_code, properties=None):
    print("Connected to GCP MQTT, rc =", reason_code)
    client.publish(T_STATUS, "online", qos=1, retain=True)
    client.subscribe(T_CMD)

def on_message(client, userdata, msg):
    global force_snapshot, want_recalibrate
    try:
        cmd = json.loads(msg.payload.decode())
    except ValueError:
        return
    force_snapshot = bool(cmd.get("capture"))
    want_recalibrate = bool(cmd.get("recalibrate"))

try:  # paho-mqtt 2.x
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=CLIENT_ID)
except AttributeError:  # paho-mqtt 1.x (older Raspberry Pi OS)
    client = mqtt.Client(client_id=CLIENT_ID)
client.on_connect = on_connect
client.on_message = on_message
client.will_set(T_STATUS, "offline", qos=1, retain=True)

def main():
    global force_snapshot, want_recalibrate
    ap = argparse.ArgumentParser()
    ap.add_argument("--calibrate", action="store_true")
    if ap.parse_args().calibrate:
        calibrate()
        return
    if not os.path.exists(REF_PATH):
        sys.exit("No reference.jpg - run with --calibrate first (Container A unblocked).")
    ref = roi_gray(cv2.imread(REF_PATH))

    client.connect(MQTT_SERVER, MQTT_PORT, 60)
    client.loop_start()  # network loop in background thread

    hits, last_snap = 0, 0.0
    try:
        while True:
            if want_recalibrate:
                calibrate(); ref = roi_gray(cv2.imread(REF_PATH)); want_recalibrate = False

            frame = capture()
            diff = cv2.absdiff(roi_gray(frame), ref)
            score = float((diff > PIXEL_DIFF).mean())
            hits = hits + 1 if score > BLOCK_SCORE else 0
            blocked = hits >= CONSECUTIVE

            lvl_cm, lvl_pct, dist = level_b()
            payload = {"device": "rpi-zone2", "levelB_cm": lvl_cm, "levelB_pct": lvl_pct,
                       "distB_cm": dist, "image_blocked": blocked, "image_score": round(score, 3)}
            client.publish(T_TELEMETRY, json.dumps(payload))
            print(payload)

            if force_snapshot or time.time() - last_snap > SNAPSHOT_EVERY_S:
                client.publish(T_SNAPSHOT, json.dumps(
                    {"device": "rpi-zone2", "blocked": blocked, "score": round(score, 3),
                     "image_b64": thumbnail_b64(frame)}))
                last_snap, force_snapshot = time.time(), False

            time.sleep(TELEMETRY_EVERY_S)
    except KeyboardInterrupt:
        print("\nScript interrupted by user. Exiting...")
    finally:
        client.publish(T_STATUS, "offline", qos=1, retain=True)
        client.loop_stop(); client.disconnect(); picam2.stop()

if __name__ == "__main__":
    main()
```

### 8.4 Run it

```bash
python3 zone2_node.py --calibrate   # A unblocked, camera fixed in place
# open reference_roi_preview.jpg (scp to laptop or VNC), tune ROI, recalibrate
python3 zone2_node.py
```

**Optional: auto-start on boot.** Save as `/etc/systemd/system/floodsense-pi.service`:

```ini
[Unit]
Description=FloodSense Zone 2 node
After=network-online.target
Wants=network-online.target

[Service]
User=pi
WorkingDirectory=/home/pi/floodsense
ExecStart=/usr/bin/python3 /home/pi/floodsense/zone2_node.py
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now floodsense-pi
```

✅ **Checkpoint D:** The VM's `mosquitto_sub -t 'floodsense/#' -v` shows `zone2/telemetry` every 5 s and `zone2/snapshot` every 30 s. Putting the plastic pack at A's outlet makes `image_blocked` become `true`.

---

## 9. GCP Phase 2 — Firestore + Paho Subscriber

This is the **Lab Sheet 5 §4–5 equivalent**. Instead of MongoDB, the Paho subscriber writes to **Firestore**, and it also **evaluates** the three detection scenarios.

### 9.1 Create Firebase + Firestore

1. Go to **console.firebase.google.com → Add project → select your existing GCP project** (`floodsense-groupl`). This links Firebase to the same project and credits.
2. **Firestore Database → Create database → Native mode**, location **`us-central1`** (same region as the VM), start in **production mode**.
3. **Authentication → Get started → Email/Password → Enable.** Add an admin user (e.g. `admin@floodsense.test`).

### 9.2 Give the VM permission to write Firestore

1. IAM & Admin → IAM → find the **Compute Engine default service account** (`<number>-compute@developer.gserviceaccount.com`) → **Grant role "Cloud Datastore User"**.
2. If you created the VM with **default** access scopes (as in the lab), Firestore calls will fail with `403 insufficient scopes`. Fix: **Stop VM → Edit → Access scopes → "Allow full access to all Cloud APIs" → Save → Start.**

### 9.3 Python environment on the VM

```bash
sudo apt install -y python3-venv
mkdir -p ~/floodsense && cd ~/floodsense
python3 -m venv venv
source venv/bin/activate
pip install paho-mqtt google-cloud-firestore
```

### 9.4 Seed thresholds (once)

In Firestore console → **Start collection** `config` → document ID `thresholds` → fields (all **number**):

| Field | Value | Meaning |
|---|---|---|
| `flood_level_pct` | 70 | A **and** C at or above this = FLOOD alert (high if raining, else medium) |
| `blockage_diff_cm` | 1.5 | A level − B level above this = BLOCKAGE |
| `turbidity_ntu` | 100 | Above = mud indicator |
| `ph_min` | 6.0 | Below = mud indicator |
| `ph_max` | 8.5 | Above = mud indicator |
| `ec_mscm` | 1.0 | EC in mS/cm (1.0 = 1000 µS/cm ≈ 500 ppm TDS). Above = mud indicator |
| `mud_score_high` | 60 | Risk score ≥ this = MUD alert (high if raining, else medium) |

(The subscriber also has these as defaults, so this step is optional; FastAPI can edit them later.)

### 9.5 Evaluation logic (implements the cloud half of the flowchart)

```mermaid
flowchart TD
    A["MQTT message received"] --> B["Update in-memory state zone1 / zone2"]
    B --> F{"levelA% ≥ T AND levelC% ≥ T?"}
    F -- yes --> FR{"rain?"}
    FR -- yes --> F1["FLOOD alert (high)<br/>cmd: alarm=1, barrier=1"]
    FR -- no --> F2["FLOOD alert (medium)<br/>warning only"]
    B --> K{"levelA − levelB ≥ diff T?"}
    K -- no --> K2{"image_blocked?"}
    K -- yes --> R{"rain?"}
    K2 -- yes --> R
    R -- yes --> K3["BLOCKAGE alert HIGH urgency"]
    R -- no --> K4["BLOCKAGE alert (medium)"]
    B --> M{"turbidity, pH or EC exceeds?"}
    M -- yes --> MS["risk score = turb 65 + EC 20 + pH 15"]
    MS --> MH{"score ≥ mud_score_high?"}
    MH -- yes --> MR{"rain?"}
    MR -- yes --> M1["MUD alert (high)<br/>cmd: alarm=1, barrier=1"]
    MR -- no --> M2["MUD alert (medium)<br/>warning only"]
    F1 & F2 & K3 & K4 & M1 & M2 --> W["Write alerts/* + live/state to Firestore"]
```

An alert is **opened once** (no duplicates) while its condition is true. It is **auto-resolved** when the condition clears. If an admin **cancels** it (via FastAPI), the subscriber sees the change through a Firestore listener, silences the devices, and suppresses that alert until the condition clears.

If rain starts while a **medium** FLOOD, BLOCKAGE or MUD alert is open, it is **raised to high**; if the medium alert had been cancelled, a new high alert opens. A high alert is not lowered when the rain stops: it stays high until its condition clears.

### 9.6 `subscriber.py`

```python
#!/usr/bin/env python3
"""
FloodSense - Paho subscriber on GCE (process & evaluate).
Based on CPC357 Lab Sheet 5 Data_Ingest_Script.py, with Firestore instead of MongoDB.
"""
import json, threading, time
from datetime import datetime, timezone

import paho.mqtt.client as mqtt
from google.cloud import firestore
from google.cloud.firestore_v1.base_query import FieldFilter

# ---------------- Configuration ----------------
PROJECT_ID = "floodsense-groupl"     # your GCP project id
mqtt_broker_address = "localhost"    # broker runs on this same VM
mqtt_topic = "floodsense/+/+"        # telemetry, snapshot, status of all zones
LIVE_WRITE_EVERY_S = 5
HISTORY_EVERY_S = 30
STALE_S = 30                          # ignore a zone's data older than this

DEFAULT_THRESHOLDS = {
    "flood_level_pct": 70, "blockage_diff_cm": 1.5,
    "turbidity_ntu": 100, "ph_min": 6.0, "ph_max": 8.5, "ec_mscm": 1.0,
    "mud_score_high": 60,
}

db = firestore.Client(project=PROJECT_ID)
lock = threading.Lock()
thresholds = dict(DEFAULT_THRESHOLDS)
state = {"zone1": {}, "zone2": {}, "status": {}}
seen = {"zone1": 0.0, "zone2": 0.0}
active = {}          # alert type -> Firestore doc id
suppressed = set()   # alert types cancelled by admin (until condition clears)
severities = {}      # alert type -> "medium" / "high", for active and suppressed alerts
last_cmd = None
last_live = last_hist = 0.0

def now():
    return datetime.now(timezone.utc)

# ---------------- Firestore listeners ----------------
def on_thresholds(doc_snapshot, changes, read_time):
    for doc in doc_snapshot:
        with lock:
            thresholds.update(doc.to_dict() or {})
        print("Thresholds updated:", thresholds)

def on_cancelled(col_snapshot, changes, read_time):
    for change in changes:
        doc = change.document
        data = doc.to_dict()
        with lock:
            if active.get(data.get("type")) == doc.id:
                print(f"Alert {data['type']} cancelled by admin")
                active.pop(data["type"], None)
                suppressed.add(data["type"])
                severities[data["type"]] = data.get("severity", "high")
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
            db.collection("alerts").document(active[a_type]).update(
                {"severity": "high", "details": details,
                 "escalated_at": firestore.SERVER_TIMESTAMP})
            print(f"ALERT ESCALATED {a_type} (high): {details}")
            return
        # The admin cancelled the medium alert, not this one: open a new high alert
        suppressed.discard(a_type)
    ref = db.collection("alerts").document()
    ref.set({"type": a_type, "severity": severity, "status": "active", "details": details,
             "created_at": firestore.SERVER_TIMESTAMP})
    active[a_type] = ref.id
    severities[a_type] = severity
    print(f"ALERT OPEN {a_type} ({severity}): {details}")

def close_alert(a_type):
    severities.pop(a_type, None)
    suppressed.discard(a_type)               # condition cleared -> allow future alerts
    doc_id = active.pop(a_type, None)
    if doc_id:
        db.collection("alerts").document(doc_id).update(
            {"status": "resolved", "resolved_at": firestore.SERVER_TIMESTAMP})
        print(f"ALERT RESOLVED {a_type}")

def danger_types(types):
    """The given alert types that need the siren and road block: FLOOD or MUD at high
    severity. At medium (no rain) they are a warning on the dashboard only."""
    return sorted(t for t in types if t in ("FLOOD", "MUD") and severities.get(t) == "high")

def publish_commands():
    """Send actuator state to the Feather (retained, compact JSON for simple parsing)."""
    global last_cmd
    with lock:
        danger = danger_types(active)
        reason = ",".join(danger) or "NONE"
        muted = bool(danger_types(suppressed)) and not danger
    cmd = {"alarm": int(bool(danger)), "barrier": int(bool(danger)), "mute": int(muted), "reason": reason}
    if cmd != last_cmd:
        client.publish("floodsense/zone1/cmd", json.dumps(cmd, separators=(",", ":")),
                       qos=1, retain=True)
        last_cmd = cmd
        print("Command ->", cmd)

# ---------------- Evaluation ----------------
def evaluate():
    t = thresholds
    z1 = state["zone1"] if time.time() - seen["zone1"] < STALE_S else {}
    z2 = state["zone2"] if time.time() - seen["zone2"] < STALE_S else {}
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
        turb_hi = z1.get("turbidity_ntu", 0) > t["turbidity_ntu"]
        ph = z1.get("ph", 7)
        ph_bad = ph < t["ph_min"] or ph > t["ph_max"]
        ec_hi = z1.get("ec_mscm", 0) > t["ec_mscm"]
        score = 65 * turb_hi + 15 * ph_bad + 20 * ec_hi
        exceeded = turb_hi or ph_bad or ec_hi
        result.update({"mud_score": score})
        if exceeded and score >= t["mud_score_high"]:
            open_alert("MUD", "high" if rain else "medium",
                       {"score": score, "turbidity_ntu": z1.get("turbidity_ntu"),
                        "ph": ph, "ec_mscm": z1.get("ec_mscm"), "rain": rain})
        else:
            close_alert("MUD")
    return result

# ---------------- MQTT callbacks (same structure as lab) ----------------
def on_connect(client, userdata, flags, reason_code, properties):
    if reason_code == 0:
        print("Successfully connected")
        client.subscribe(mqtt_topic)

def on_message(client, userdata, message):
    global last_live, last_hist
    _, zone, kind = message.topic.split("/")
    payload = message.payload.decode("utf-8")

    if kind == "status":
        with lock:
            state["status"][zone] = payload
        db.collection("live").document("state").set({"status": state["status"]}, merge=True)
        return
    if kind == "cmd":
        return
    try:
        data = json.loads(payload)
    except ValueError:
        print("Bad JSON:", payload)
        return

    if kind == "snapshot":
        db.collection("live").document("camera").set(
            {"image_b64": data.get("image_b64"), "blocked": data.get("blocked"),
             "score": data.get("score"), "ts": firestore.SERVER_TIMESTAMP})
        return

    # telemetry
    print(f"Received message: {zone} {payload}")
    with lock:
        state[zone] = data
        seen[zone] = time.time()
        result = evaluate()
    publish_commands()

    t = time.time()
    doc = {"zone1": state["zone1"], "zone2": state["zone2"], "eval": result,
           "active_alerts": list(active.keys()), "updated_at": firestore.SERVER_TIMESTAMP}
    if t - last_live >= LIVE_WRITE_EVERY_S:
        db.collection("live").document("state").set(doc, merge=True)
        last_live = t
    if t - last_hist >= HISTORY_EVERY_S:
        hist = {**doc, "ts": now()}
        hist.pop("updated_at")
        db.collection("readings").add(hist)
        last_hist = t
        print("Data ingested into Firestore")

# Create a MQTT client instance (Callback API v2 -> no deprecation warning seen in lab)
client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="floodsense-subscriber")
client.on_connect = on_connect
client.on_message = on_message
client.connect(mqtt_broker_address, 1883, 60)

# Firestore live listeners (registered after the MQTT client exists, since they publish commands)
db.collection("config").document("thresholds").on_snapshot(on_thresholds)
db.collection("alerts").where(filter=FieldFilter("status", "==", "cancelled")).on_snapshot(on_cancelled)

try:
    client.loop_forever()
except KeyboardInterrupt:
    print("\nScript interrupted by user. Exiting...")
    client.disconnect()
```

Upload it with **SSH-in-browser → UPLOAD FILE** (as in Lab §5.1), then:

```bash
cd ~/floodsense && source venv/bin/activate
python3 subscriber.py
```

### 9.7 Run as a service (keeps running after you close SSH)

`/etc/systemd/system/floodsense-subscriber.service`:

```ini
[Unit]
Description=FloodSense MQTT subscriber
After=network-online.target mosquitto.service
Wants=network-online.target

[Service]
User=<your-vm-username>
WorkingDirectory=/home/<your-vm-username>/floodsense
ExecStart=/home/<your-vm-username>/floodsense/venv/bin/python3 -u subscriber.py
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now floodsense-subscriber
journalctl -u floodsense-subscriber -f      # live logs
```

### 9.8 Firestore security rules

The server SDKs (VM, Cloud Run) **bypass** these rules. The rules only control what the **browser** can read directly.

Signed-out visitors can read only the current status (`live/state`) and active alerts. Sensor history, the camera photo, past alerts (which contain operator emails), thresholds and the manual override need a login. No browser can write.

```js
rules_version = '2';

// Deployed by Terraform (infra/firebase.tf), NOT by `firebase deploy`.
// These rules only apply to browsers. The VM subscriber and FastAPI use
// service accounts, which bypass them.
service cloud.firestore {
  match /databases/{database}/documents {
    // Public: current flood status only
    match /live/state     { allow read: if true;  allow write: if false; }

    // Signed-in operators only: camera photo and sensor history
    match /live/camera    { allow read: if request.auth != null; allow write: if false; }
    match /readings/{doc} { allow read: if request.auth != null; allow write: if false; }

    // The public sees active alerts only: cancelled ones contain the operator's email.
    // Signed-out queries must filter on status == 'active' or they are denied.
    match /alerts/{doc} {
      allow read: if request.auth != null || resource.data.status == 'active';
      allow write: if false;
    }

    match /config/{doc}   { allow read: if request.auth != null; allow write: if false; }
    // Manual override (written by FastAPI /control): signed-in operators can see who set it
    match /control/{doc}  { allow read: if request.auth != null; allow write: if false; }
  }
}
```

✅ **Checkpoint E:** In the Firestore console, `live/state.updated_at` changes every ~5 s. Covering both ultrasonics A and C (simulated high water) and spraying the rain sensor creates an `alerts` doc with `type: FLOOD` and makes the Feather buzz.

> 💰 **Cost note:** Firestore's free tier is 20k writes/day. 5 s live writes + 30 s history ≈ 20k/day **if left running 24 h**. Stop the subscriber when you're not testing (`sudo systemctl stop floodsense-subscriber`). Anything above the free tier is cents, covered by the credits.

---

## 10. GCP Phase 3 — FastAPI on Cloud Run

Handles the **administrative tasks** from the diagram: cancel alert, view historical data, store alert thresholds. Every admin endpoint requires a **Firebase ID token** (the user logs in on the React app).

### 10.1 `api/requirements.txt`

```
fastapi==0.115.*
uvicorn[standard]==0.32.*
google-cloud-firestore==2.*
firebase-admin==6.*
```

### 10.2 `api/main.py`

```python
import os
from datetime import datetime, timedelta, timezone

import firebase_admin
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from firebase_admin import auth as fb_auth
from google.cloud import firestore
from google.cloud.firestore_v1.base_query import FieldFilter
from pydantic import BaseModel, Field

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

class Thresholds(BaseModel):
    flood_level_pct: float = Field(70, ge=0, le=100)
    blockage_diff_cm: float = Field(1.5, ge=0)
    turbidity_ntu: float = Field(100, ge=0)
    ph_min: float = Field(6.0, ge=0, le=14)
    ph_max: float = Field(8.5, ge=0, le=14)
    ec_mscm: float = Field(1.0, ge=0)
    mud_score_high: float = Field(60, ge=0, le=100)

@app.get("/health")
def health():
    return {"status": "ok"}

@app.get("/thresholds")
def get_thresholds(user=Depends(require_user)):
    doc = db.collection("config").document("thresholds").get()
    return doc.to_dict() or Thresholds().model_dump()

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

@app.get("/history")
def history(hours: int = 24, limit: int = 500, user=Depends(require_user)):
    since = datetime.now(timezone.utc) - timedelta(hours=min(hours, 24 * 30))
    q = (db.collection("readings").where(filter=FieldFilter("ts", ">=", since))
         .order_by("ts").limit(min(limit, 2000)))
    out = []
    for d in q.stream():
        r = d.to_dict()
        z1, z2 = r.get("zone1", {}), r.get("zone2", {})
        out.append({"ts": r["ts"].isoformat(), "levelA_cm": z1.get("levelA_cm"),
                    "levelB_cm": z2.get("levelB_cm"), "levelC_cm": z1.get("levelC_cm"),
                    "turbidity_ntu": z1.get("turbidity_ntu"), "ph": z1.get("ph"),
                    "ec_mscm": z1.get("ec_mscm"), "rain": z1.get("rain")})
    return out

@app.get("/alerts/history")
def alert_history(limit: int = 100, user=Depends(require_user)):
    q = db.collection("alerts").order_by("created_at", direction=firestore.Query.DESCENDING).limit(limit)
    return [{"id": d.id, **{k: (v.isoformat() if hasattr(v, "isoformat") else v)
                            for k, v in d.to_dict().items()}} for d in q.stream()]
```

### 10.3 `api/Dockerfile`

```dockerfile
FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
CMD exec uvicorn main:app --host 0.0.0.0 --port ${PORT:-8080}
```

### 10.4 Deploy (manual first, CI later)

Install the **Google Cloud CLI** on your laptop, then:

```bash
gcloud auth login
gcloud config set project floodsense-groupl
cd api
gcloud run deploy floodsense-api --source . --region us-central1 \
  --allow-unauthenticated \
  --set-env-vars PROJECT_ID=floodsense-groupl,ALLOWED_ORIGINS=https://floodsense-groupl.web.app
```

- `--allow-unauthenticated` is intentional: **authentication is done inside the app** with Firebase ID tokens, so the browser can call it.
- Grant the Cloud Run service account (Compute default SA unless you set one) the **Cloud Datastore User** role (already done in §9.2 if it is the same account).

✅ **Checkpoint F:** `curl https://floodsense-api-xxxx.run.app/health` returns `{"status":"ok"}`. Calling `/thresholds` without a token returns 401.

---

## 11. GCP Phase 4 — React PWA on Firebase Hosting + Auth

### 11.1 Create the app

```bash
npm create vite@latest web -- --template react
cd web
npm install firebase recharts
npm install -D vite-plugin-pwa
```

Firebase console → Project settings → **Your apps → Web app (</>)** → copy the config.

### 11.2 `web/src/firebase.js`

```js
import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getAuth } from "firebase/auth";

const app = initializeApp({
  apiKey: "…", authDomain: "floodsense-groupl.firebaseapp.com",
  projectId: "floodsense-groupl", appId: "…",
});
export const db = getFirestore(app);
export const auth = getAuth(app);
export const API_URL = "https://floodsense-api-xxxx.run.app";
```

### 11.3 `web/src/App.jsx` (minimal working dashboard)

```jsx
import { useEffect, useState } from "react";
import { doc, collection, onSnapshot, query, where, orderBy, limit } from "firebase/firestore";
import { signInWithEmailAndPassword, signOut, onAuthStateChanged } from "firebase/auth";
import { LineChart, Line, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { db, auth, API_URL } from "./firebase";

export default function App() {
  const [live, setLive] = useState(null);
  const [camera, setCamera] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [series, setSeries] = useState([]);
  const [user, setUser] = useState(null);

  // Public real-time data (Firestore -> React, as in architecture)
  useEffect(() => onSnapshot(doc(db, "live", "state"), (s) => setLive(s.data())), []);
  useEffect(() => onSnapshot(doc(db, "live", "camera"), (s) => setCamera(s.data())), []);
  useEffect(() => onSnapshot(
    query(collection(db, "alerts"), where("status", "==", "active")),
    (s) => setAlerts(s.docs.map((d) => ({ id: d.id, ...d.data() })))), []);
  useEffect(() => onSnapshot(
    query(collection(db, "readings"), orderBy("ts", "desc"), limit(60)),
    (s) => setSeries(s.docs.map((d) => {
      const r = d.data();
      return { t: r.ts.toDate().toLocaleTimeString(), A: r.zone1?.levelA_cm,
               B: r.zone2?.levelB_cm, C: r.zone1?.levelC_cm };
    }).reverse())), []);
  useEffect(() => onAuthStateChanged(auth, setUser), []);

  // Admin task via FastAPI (Cloud Run)
  async function cancel(id) {
    const token = await user.getIdToken();
    const res = await fetch(`${API_URL}/alerts/${id}/cancel`, {
      method: "POST", headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) alert(`Cancel failed: ${res.status}`);
  }

  async function login(e) {
    e.preventDefault();
    const f = new FormData(e.target);
    await signInWithEmailAndPassword(auth, f.get("email"), f.get("password"));
  }

  const z1 = live?.zone1 ?? {}, z2 = live?.zone2 ?? {};
  return (
    <main style={{ fontFamily: "system-ui", maxWidth: 1000, margin: "auto", padding: 16 }}>
      <h1>FloodSense</h1>

      {alerts.map((a) => (
        <div key={a.id} style={{ background: a.severity === "high" ? "#fdd" : "#ffe9c7",
                                 padding: 12, borderRadius: 8, marginBottom: 8 }}>
          <b>{a.type}</b> ({a.severity}) — {JSON.stringify(a.details)}
          {user && <button style={{ marginLeft: 12 }} onClick={() => cancel(a.id)}>Cancel</button>}
        </div>
      ))}
      {alerts.length === 0 && <p>✅ No active alerts</p>}

      <section style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 12 }}>
        <Card title="Container A (upstream)" v={`${z1.levelA_cm ?? "–"} cm (${z1.levelA_pct ?? "–"}%)`} />
        <Card title="Container B (downstream)" v={`${z2.levelB_cm ?? "–"} cm (${z2.levelB_pct ?? "–"}%)`} />
        <Card title="Container C (flood zone)" v={`${z1.levelC_cm ?? "–"} cm (${z1.levelC_pct ?? "–"}%)`} />
        <Card title="Rain" v={z1.rain ? "🌧 Raining" : "Dry"} />
        <Card title="Turbidity / pH / EC" v={`${z1.turbidity_ntu ?? "–"} NTU · ${z1.ph ?? "–"} · ${z1.ec_mscm ?? "–"} mS/cm`} />
        <Card title="Mud risk score" v={live?.eval?.mud_score ?? "–"} />
      </section>

      <h2>Water levels (live)</h2>
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={series}>
          <XAxis dataKey="t" /><YAxis unit="cm" /><Tooltip /><Legend />
          <Line dataKey="A" stroke="#c0392b" dot={false} />
          <Line dataKey="B" stroke="#2980b9" dot={false} />
          <Line dataKey="C" stroke="#27ae60" dot={false} />
        </LineChart>
      </ResponsiveContainer>

      <h2>Camera A {camera?.blocked ? "⚠ blockage detected" : ""}</h2>
      {camera?.image_b64 && <img alt="Container A" src={`data:image/jpeg;base64,${camera.image_b64}`} />}

      <h2>Admin</h2>
      {user ? (<p>Signed in as {user.email} <button onClick={() => signOut(auth)}>Sign out</button></p>) : (
        <form onSubmit={login}>
          <input name="email" placeholder="email" /> <input name="password" type="password" />
          <button>Sign in</button>
        </form>)}
    </main>
  );
}

function Card({ title, v }) {
  return <div style={{ border: "1px solid #ddd", borderRadius: 8, padding: 12 }}>
    <small>{title}</small><div style={{ fontSize: 20 }}>{String(v)}</div></div>;
}
```

(Add a "Thresholds" form and a "History" page calling `GET/PUT /thresholds` and `GET /history` the same way as `cancel()`.)

### 11.4 Make it a PWA — `web/vite.config.js`

```js
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [react(), VitePWA({
    registerType: "autoUpdate",
    manifest: { name: "FloodSense", short_name: "FloodSense", theme_color: "#1e3a8a",
                display: "standalone",
                icons: [{ src: "icon-192.png", sizes: "192x192", type: "image/png" },
                        { src: "icon-512.png", sizes: "512x512", type: "image/png" }] },
  })],
});
```

(Put `icon-192.png` and `icon-512.png` in `web/public/`.)

### 11.5 Deploy to Firebase Hosting

From the **repo root**:

```bash
npm install -g firebase-tools
firebase login
firebase init        # select: Firestore (rules) + Hosting; public dir: web/dist; SPA: yes; no GitHub setup
cd web && npm run build && cd ..
firebase deploy --only hosting,firestore:rules
```

✅ **Checkpoint G:** `https://floodsense-groupl.web.app` shows live values that change as you move water. Alerts appear and disappear in real time. After signing in, **Cancel** silences the buzzer within ~1 s.

---

## 12. GCP Phase 5 — Terraform + GitHub CI/CD

### 12.1 Strategy

- Terraform owns: **APIs, service accounts + IAM, VM (+ static IP + startup script), firewall, Firestore database, Artifact Registry, Cloud Run service.**
- **Firebase Hosting + rules** are deployed with the Firebase CLI in CI (simpler than the `google-beta` Firebase resources).
- If you already built things by hand (§6–§10), either **delete them and let Terraform recreate them**, or `terraform import` them. For a student project, recreating is simpler. Do it **before** your final calibration, because recreating the VM gives it a new IP unless you import the static IP.

### 12.2 Remote state bucket (one-time)

```bash
gcloud storage buckets create gs://floodsense-groupl-tfstate --location=us-central1
```

### 12.3 `infra/main.tf`

```hcl
terraform {
  required_providers { google = { source = "hashicorp/google", version = "~> 6.0" } }
  backend "gcs" { bucket = "floodsense-groupl-tfstate", prefix = "terraform/state" }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

locals {
  apis = ["compute.googleapis.com", "firestore.googleapis.com", "run.googleapis.com",
          "artifactregistry.googleapis.com", "cloudbuild.googleapis.com", "iam.googleapis.com",
          "firebase.googleapis.com", "identitytoolkit.googleapis.com"]
}

resource "google_project_service" "apis" {
  for_each           = toset(local.apis)
  service            = each.value
  disable_on_destroy = false
}

# ---------- Service accounts ----------
resource "google_service_account" "broker" {
  account_id   = "floodsense-broker"
  display_name = "FloodSense MQTT broker VM"
}
resource "google_service_account" "api" {
  account_id   = "floodsense-api"
  display_name = "FloodSense FastAPI (Cloud Run)"
}
resource "google_project_iam_member" "broker_firestore" {
  project = var.project_id
  role    = "roles/datastore.user"
  member  = "serviceAccount:${google_service_account.broker.email}"
}
resource "google_project_iam_member" "api_firestore" {
  project = var.project_id
  role    = "roles/datastore.user"
  member  = "serviceAccount:${google_service_account.api.email}"
}

# ---------- Firestore ----------
resource "google_firestore_database" "default" {
  name        = "(default)"
  location_id = var.region
  type        = "FIRESTORE_NATIVE"
  depends_on  = [google_project_service.apis]
}

# ---------- Network ----------
resource "google_compute_address" "broker_ip" {
  name = "floodsense-broker-ip"
}

resource "google_compute_firewall" "mqtt" {
  name          = "allow-mqtt-1883"
  network       = "default"
  direction     = "INGRESS"
  priority      = 1000
  source_ranges = ["0.0.0.0/0"]
  target_tags   = ["mqtt-broker"]
  allow {
    protocol = "tcp"
    ports    = ["1883"]
  }
}

# ---------- VM: Mosquitto + subscriber ----------
resource "google_compute_instance" "broker" {
  name         = "floodsense-broker"
  machine_type = "e2-micro"
  zone         = "${var.region}-a"
  tags         = ["mqtt-broker"]

  boot_disk {
    initialize_params {
      image = "ubuntu-os-cloud/ubuntu-2604-lts-amd64"
      size  = 10
    }
  }
  network_interface {
    network = "default"
    access_config { nat_ip = google_compute_address.broker_ip.address }
  }
  service_account {
    email  = google_service_account.broker.email
    scopes = ["cloud-platform"]
  }
  metadata_startup_script = file("${path.module}/startup.sh")
  depends_on              = [google_project_service.apis]
}

# ---------- Artifact Registry + Cloud Run ----------
resource "google_artifact_registry_repository" "repo" {
  location      = var.region
  repository_id = "floodsense"
  format        = "DOCKER"
}

resource "google_cloud_run_v2_service" "api" {
  name                = "floodsense-api"
  location            = var.region
  deletion_protection = false
  template {
    service_account = google_service_account.api.email
    containers {
      image = var.api_image
      env {
        name  = "PROJECT_ID"
        value = var.project_id
      }
      env {
        name  = "ALLOWED_ORIGINS"
        value = "https://${var.project_id}.web.app"
      }
    }
    scaling { max_instance_count = 2 }
  }
}

resource "google_cloud_run_v2_service_iam_member" "public" {
  name     = google_cloud_run_v2_service.api.name
  location = var.region
  role     = "roles/run.invoker"
  member   = "allUsers"   # auth is enforced in-app with Firebase ID tokens
}

output "broker_ip" { value = google_compute_address.broker_ip.address }
output "api_url"   { value = google_cloud_run_v2_service.api.uri }
```

> If `ubuntu-2604-lts-amd64` isn't found, run `gcloud compute images list --filter="family~ubuntu"` and use the exact family name shown.

### 12.4 `infra/variables.tf`

```hcl
variable "project_id" {
  type = string
}
variable "region" {
  type    = string
  default = "us-central1"
}
variable "api_image" {
  type    = string
  default = "us-docker.pkg.dev/cloudrun/container/hello"   # placeholder until CI pushes real image
}
```

### 12.5 `infra/startup.sh` (VM bootstrap = Lab §2 automated)

```bash
#!/bin/bash
set -e
apt-get update
apt-get install -y mosquitto mosquitto-clients python3-venv git
cat >/etc/mosquitto/mosquitto.conf <<'EOF'
listener 1883 0.0.0.0
allow_anonymous true
persistence true
persistence_location /var/lib/mosquitto/
log_dest file /var/log/mosquitto/mosquitto.log
include_dir /etc/mosquitto/conf.d
EOF
systemctl enable mosquitto
systemctl restart mosquitto

# Subscriber: pull from GitHub (public repo) or copy manually afterwards
mkdir -p /opt/floodsense && cd /opt/floodsense
if [ ! -d venv ]; then python3 -m venv venv; fi
./venv/bin/pip install --quiet paho-mqtt google-cloud-firestore
# git clone https://github.com/<you>/floodsense.git src || true
# cp src/vm/subscriber.py . && cp src/vm/floodsense-subscriber.service /etc/systemd/system/
# systemctl daemon-reload && systemctl enable --now floodsense-subscriber
```

### 12.6 CI/CD — `.github/workflows/deploy.yml`

**One-time setup:**
1. Create a deployer service account with roles **Editor**, **Cloud Run Admin**, **Service Account User**, **Firebase Admin**, **Storage Admin** (for tf state).
2. Create a JSON key for it → GitHub repo → Settings → Secrets → Actions → **`GCP_SA_KEY`**.
3. Add secret **`GCP_PROJECT_ID`** = `floodsense-groupl`.
   (Workload Identity Federation is the more secure alternative to a JSON key. Mention it in the report if you have time.)

```yaml
name: Deploy FloodSense
on:
  push:
    branches: [main]
  workflow_dispatch:

env:
  PROJECT_ID: ${{ secrets.GCP_PROJECT_ID }}
  REGION: us-central1
  IMAGE: us-central1-docker.pkg.dev/${{ secrets.GCP_PROJECT_ID }}/floodsense/api:${{ github.sha }}

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: google-github-actions/auth@v2
        with:
          credentials_json: ${{ secrets.GCP_SA_KEY }}
      - uses: google-github-actions/setup-gcloud@v2

      # 1) Build + push FastAPI image
      - name: Build API image
        run: |
          gcloud auth configure-docker us-central1-docker.pkg.dev --quiet
          docker build -t "$IMAGE" api
          docker push "$IMAGE"

      # 2) Terraform (infra + Cloud Run with the new image)
      - uses: hashicorp/setup-terraform@v3
      - name: Terraform apply
        working-directory: infra
        run: |
          terraform init
          terraform apply -auto-approve \
            -var="project_id=$PROJECT_ID" -var="api_image=$IMAGE"

      # 3) Build + deploy React PWA and Firestore rules
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Build web
        working-directory: web
        run: npm ci && npm run build
      - name: Firebase deploy
        run: |
          npm install -g firebase-tools
          echo '${{ secrets.GCP_SA_KEY }}' > "$RUNNER_TEMP/sa.json"
          GOOGLE_APPLICATION_CREDENTIALS="$RUNNER_TEMP/sa.json" \
            firebase deploy --only hosting,firestore:rules --project "$PROJECT_ID" --non-interactive
```

> ⚠️ **First run order:** the Artifact Registry repo must exist before `docker push`. Run `terraform apply` locally once first (`cd infra && terraform init && terraform apply -var="project_id=floodsense-groupl"`), then let CI take over.
> ⚠️ Never commit the SA JSON key, `firebase.js` secrets beyond the public web config, or Wi-Fi passwords. Add them to `.gitignore`.

✅ **Checkpoint H:** A push to `main` turns the Actions run green; the Cloud Run revision updates; the web app updates.

---

## 13. Calibration

Do this **after** the final physical arrangement is fixed (sensors taped down).

| What | How | Where to set |
|---|---|---|
| **Sensor height** (A, B, C) | Empty container → read `distA/distC` (Feather test sketch) and `distB_cm` (Pi). Use the median of ~10 readings. | `SENSOR_HEIGHT_*_CM` |
| **Max level** | Measure from container bottom to your chosen "overflow" line (keep it ≥ 5 cm below the sensor face). | `MAX_LEVEL_*_CM` |
| **Turbidity** | Probe in **clean tap water** → read `turbidity_v` → set `TURB_CLEAN_V` to that value. Then stir in soil: voltage should drop and NTU rise. | `TURB_CLEAN_V` |
| **pH** (DFRobot Gravity pH V2.0, no pots) | pH 7 buffer → set `PH_NEUTRAL_V` = its `ph_v` (≈ 1.50). Then pH 4 buffer → `PH_SLOPE_V = (V_pH4 − V_pH7)/3` (≈ 0.18). Without buffers: assume tap water ≈ pH 7 and set `PH_NEUTRAL_V` = its voltage. | `PH_NEUTRAL_V`, `PH_SLOPE_V` |
| **EC** | Dip the probe in **1413 µS/cm** calibration buffer (or compare with an EC/TDS pen): `EC_K = 1.413 / reported ec_mscm`. The cloud uses `ec_mscm`; `tds_ppm` (EC µS/cm × 0.5) is still sent but not used. | `EC_K` |
| **Rain sensor** | Turn the comparator potentiometer until D0 LED is **off when dry** and **on with 2–3 sprays**. | hardware pot |
| **IR sensor** | Turn the potentiometer so it triggers only when the plastic pack is at the outlet. | hardware pot |
| **Camera ROI** | `--calibrate`, open `reference_roi_preview.jpg`, adjust `ROI`; put the pack in → `image_score` must clearly exceed `BLOCK_SCORE`; remove → well below. | `ROI`, `BLOCK_SCORE` |
| **Thresholds** | Edit `config/thresholds` (Firestore console or FastAPI). | Firestore |

---

## 14. Scenario Test Script (Demo)

| # | Scenario | Setup action | Expected sensors | Expected response |
|---|---|---|---|---|
| **S0** | Normal | A, B, C at low level, rain plate dry, clean water | all low; rain=false | Onboard RGB green; no alerts; dashboard "No active alerts" |
| **S1** | **Flood risk** | Fill **A and C above 70%**, spray the rain plate | `levelA_pct ≥ 70`, `levelC_pct ≥ 70`, `rain=true` | **Buzzer + blinking red onboard RGB + road-block LED on** (local *and* cloud); `FLOOD` alert (high) on dashboard |
| **S1a** | Flood, no rain | S1 with the rain plate **dry**; then spray it | both levels ≥ 70, rain=false → true | `FLOOD` alert (**medium**), no buzzer or LED; after spraying it becomes **high** → buzzer + road-block LED |
| **S1b** | Local fallback | Same as S1 but **turn off hotspot** | same | Buzzer still sounds (local rule) ✔ shows edge resilience |
| **S2** | **Drainage blockage** | Put the **plastic pack** at A's outlet, pour water into A | `levelA − levelB ≥ 5 cm`, `image_blocked=true` | `BLOCKAGE` alert (**medium**) on dashboard; camera image shows ⚠ |
| **S2b** | Blockage + rain | S2 + spray rain plate | + `rain=true` | `BLOCKAGE` alert **high urgency** |
| **S3** | **Mud flood** | Stir **soil/mud** into A (raises turbidity + EC; a little vinegar or baking soda shifts pH), spray rain | turbidity↑, EC↑, (pH out of range), rain | `MUD` alert (score ≥ 60, **high**) → buzzer + road-block LED |
| **S3b** | Mud, no rain | S3 with the rain plate **dry**; then spray it | turbidity↑, rain=false → true | `MUD` alert (**medium**), no buzzer or LED; after spraying it becomes **high** → buzzer + road-block LED |
| **S4** | Admin cancel | Sign in on PWA → **Cancel** an active alert | — | Alert status `cancelled`; Feather receives `{"alarm":0,…,"mute":1}` → buzzer stops |
| **S5** | Threshold change | Admin sets `flood_level_pct` to 50 | — | Flood triggers at lower water level, no reflash needed |

📹 Record each scenario (phone video + dashboard screen recording) for the report/presentation.

---

## 15. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Feather never connects to Wi-Fi (`.....` forever) | 5 GHz hotspot / wrong password | Hotspot to 2.4 GHz or mixed mode (Lab §3.2 note) |
| `Failed, rc = -2` | Can't reach broker | Wrong `MQTT_SERVER` IP; firewall rule missing; `listener 1883 0.0.0.0` missing; VM stopped |
| `rc = -4` / frequent reconnects | Two clients using the **same client ID** | Make `THINGNAME` / `CLIENT_ID` unique |
| JSON never arrives but "connected" | Payload > 256 B | `client.setBufferSize(512)` (already in sketch) |
| Ultrasonic reads `-1` | No echo: sensor tilted, ECHO divider wrong, container too narrow | Level the sensor; check the divider; use a wider container or move the sensor to the centre |
| Ultrasonic jumps randomly | Echo off the container walls, cross-talk | Median filter (in code); 30 ms gap between A and C (in code); keep ≥ 5 cm from the water |
| Analog value always 0 or 4095 | Wrong pin / ADC2 pin / divider missing | Analog only on A0–A5 / MO (GPIO 4–10); check the divider rows (§3.5); measure node voltage |
| **pH reading drifts / jumps when the EC probe is in the same water** | The EC probe's AC excitation interferes with the pH probe (known issue) | Keep the probes far apart. Better: power the EC board "+" from a spare GPIO (HIGH only while reading EC, LOW while reading pH). |
| EC reads ~3060 mV whatever the water | A **DS18B20 temperature probe** (steel tube, on a Pluggable Terminal) is connected instead of the EC board | Connect the **Gravity EC Meter** board (BNC probe) to a7 / left + / left − |
| pH probe slow / wrong | Probe dried out | Store in KCl storage solution; rinse between liquids; recalibrate |
| Road-block LED never lights | LED reversed; jumper not in j10/j23 | Long leg (+) in g25, short leg (−) in g28; check 220 Ω is h23 ↔ h25 |
| Buzzer silent or only clicks | Wrong buzzer type setting; wiring | Passive piezo: `BUZZER_ACTIVE = false`. Active buzzer: try `true`. 3-pin module silent when "on": set `BUZZER_ACTIVE_LOW = true` |
| Buzzer silent but LED works | bb3 − rail not grounded; legs in wrong columns | Check bb1 right − → bb3 − rail, j5 → − rail, + leg in g2 (column 2 = GPIO39) |
| Turbidity, pH **and** TDS all read the same ~3150 mV, both ultrasonics −1, LED/buzzer dead | **No common GND**: sensors are powered but not grounded | Check a4 → left − rail, Feather seated with GND on row 4, GND bridge between − rails, split rails (break in the middle of the rail lines) |
| `distC` always −1 | Breadboard 3 not powered / grounded | Check the two long wires bb1 right + / − → bb3 rails, and bb3 a6 → j12, a15 → j9 |
| Pi `DistanceSensor` warnings / no reading | Pi 5 needs lgpio | `sudo apt install python3-lgpio`; check the ECHO divider |
| Camera not found | Ribbon reversed / loose | Re-seat the ribbon (contacts orientation); `rpicam-hello --list-cameras` |
| `image_blocked` always true | Camera or container moved / lighting changed | Re-run `--calibrate`; tape everything; avoid direct sunlight |
| Subscriber `403 Missing or insufficient permissions` | IAM role or VM scopes | §9.2: grant **Cloud Datastore User**; set VM scope to **full access** |
| Subscriber `DeprecationWarning: Callback API version 1` | Old paho API (seen in lab screenshot) | Use `mqtt.CallbackAPIVersion.VERSION2` (done in our code) |
| `pip install` error "externally-managed-environment" | Ubuntu 26.04 PEP 668 | Use the venv (§9.3) |
| PWA shows nothing | Firestore rules / wrong config | Check `firebase deploy --only firestore:rules`; browser console |
| API returns CORS error | `ALLOWED_ORIGINS` mismatch | Set it to the exact hosting URL (`https://<project>.web.app`) |

---

### Appendix — Quick command reference (VM)

| Command | Purpose |
|---|---|
| `mosquitto_sub -t 'floodsense/#' -v` | Watch all FloodSense traffic |
| `mosquitto_pub -t floodsense/zone1/cmd -m '{"alarm":1,"barrier":1,"mute":0}' -r` | Force alarm on Feather |
| `mosquitto_pub -t floodsense/zone2/cmd -m '{"capture":1}'` | Force Pi snapshot |
| `journalctl -u floodsense-subscriber -f` | Subscriber logs |
| `sudo systemctl stop floodsense-subscriber` | Stop Firestore writes (save quota) |
| `sudo tail -f /var/log/mosquitto/mosquitto.log` | Broker logs (connect/disconnect) |
