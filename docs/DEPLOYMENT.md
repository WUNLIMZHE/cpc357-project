# FloodSense deployment stack

Infrastructure-as-code for FloodSense (CPC357 Group L). It follows the repo layout and data design in **FloodSense_Setup_Guide.md** and replaces the Terraform in its §12.

```
Feather S3 (zone1) ─MQTTS:8883┐                                         Vertex AI (Gemini)
Raspberry Pi (zone2) ─────────┼─► Mosquitto ─► Paho subscriber (e2-micro VM)      ▲
   │ MobileNet classifier     │              process & evaluate                   │
   └──────────────────────────┼──────────── "verify image" (only when blocked) ───┘
                              ▼
                 Firestore ◄──── FastAPI (Cloud Run) ◄──── React PWA (Firebase Hosting)
                     │                                       ▲          + Firebase Auth
                     └────── public real-time reads ─────────┘
                 FCM push notifications ──► client devices
```

## What Terraform creates

| Piece | File | Notes |
|---|---|---|
| APIs, service accounts, IAM | `infra/main.tf` | One account per component, least privilege |
| VM `floodsense-broker` (e2-micro, 30 GB standard disk, static IP, firewall `allow-mqtts-8883`) | `infra/main.tf` | Startup script installs Mosquitto (TLS, per-device logins, ACLs) + the subscriber as `floodsense-subscriber` |
| Firestore `(default)` | `infra/main.tf` | Collections from guide §5: `live`, `readings`, `alerts`, `config` |
| Artifact Registry `floodsense` + Cloud Run `floodsense-api` | `infra/main.tf` | Old images auto-deleted (free 0.5 GB) |
| Firebase project, web app, Hosting sites (`floodsense-live` serves the PWA; the default site redirects to it), **Auth** (email/password, public sign-up off), **Firestore rules** | `infra/firebase.tf` | Rules come from `firestore.rules` |
| **Vertex AI** access for the Raspberry Pi (Gemini second opinion) | `infra/ai.tf` | Service account `floodsense-pi`, role *Vertex AI User* only |
| **Firebase Cloud Messaging** | `infra/main.tf` | API on only; sending pushes is not implemented yet (§4) |
| Budget alert (optional) | `infra/main.tf` | Set `billing_account_id` |
| Remote state in Cloud Storage | `infra/backend.tf` | Shared by your laptop and GitHub Actions |

**Not in Terraform, on purpose:** uploading the React build (`firebase deploy --only hosting`), building the API image (CI), creating admin accounts (Firebase console), and the Pi's key file (so it never lands in the Terraform state).

**The MobileNet classifier needs no cloud resources.** It runs on the Pi 4.

## Repo layout (same as guide §0.4)

```
floodsense/
├── infra/          Terraform (main.tf, firebase.tf, ai.tf, backend.tf, variables.tf, outputs.tf, startup.sh.tftpl)
├── vm/subscriber.py            ← guide §9.6, config now from environment variables
├── api/            FastAPI     ← guide §10
├── web/            React PWA   ← guide §11 (add your own)
├── firmware/, raspberry-pi/    ← guide §7, §8 (add your own)
├── firestore.rules             ← guide §9.8
├── firebase.json               (Hosting only: the app site + the redirect from the default site)
└── .github/workflows/deploy.yml
```

## 1. First-time setup (Cloud Shell)

Before you start: link the project to the **education billing account** (guide §6.1), and open the [Firebase console](https://console.firebase.google.com) once with the same account to accept the Firebase Terms of Service.

```bash
gcloud config set project floodsense-groupl
gcloud storage buckets create gs://floodsense-groupl-tfstate --location=us-central1

cd infra
cp terraform.tfvars.example terraform.tfvars      # set project_id (+ optional values)
terraform init -backend-config="bucket=floodsense-groupl-tfstate"
terraform plan                                     # check: e2-micro, pd-standard, us-central1
terraform apply
```

Wait 3–5 minutes for the VM to install everything, then check:

```bash
gcloud compute ssh floodsense-broker --zone us-central1-a --tunnel-through-iap -- \
  'sudo tail -n 20 /var/log/floodsense-startup.log; systemctl status floodsense-subscriber --no-pager'
```

Useful outputs: `terraform output broker_ip` (→ `MQTT_SERVER`), `terraform output api_url` (→ `API_URL`), `terraform output -json firebase_web_config` (→ `VITE_FIREBASE_*` in `web/.env`).

Then create admin accounts in Firebase console → Authentication → Users → **Add user**, and push to `main` for CI to deploy the API and the PWA.

## 2. Already built parts by hand (guide §6–§11)?

Terraform will report "already exists" for anything you created in the console. Either delete those resources and let Terraform recreate them, or import them, for example:

```bash
terraform import google_firestore_database.default "projects/floodsense-groupl/databases/(default)"
terraform import google_firebase_project.default projects/floodsense-groupl
terraform import google_firebase_hosting_site.default projects/floodsense-groupl/sites/floodsense-groupl
terraform import google_identity_platform_config.default projects/floodsense-groupl/config
terraform import google_compute_address.broker_ip projects/floodsense-groupl/regions/us-central1/addresses/floodsense-broker-ip
```

Import the static IP if you want to keep the address already flashed into the Feather and the Pi. A hand-made VM is easiest deleted and recreated: its startup script reinstalls everything.

## 3. Raspberry Pi (Zone 2 node + Gemini)

The Pi runs as user `floodsense`, so everything lives in `/home/floodsense/floodsense/`. On `cslab` the laptop can't reach the Pi (no `scp`/`ssh`), so do everything from the **Raspberry Pi Connect** remote shell; the Pi itself has internet access.

**1. Get the code onto the Pi** (Connect shell):

```bash
sudo apt install -y python3-picamera2 python3-opencv python3-paho-mqtt python3-gpiozero python3-lgpio python3-pil
mkdir -p ~/floodsense && cd ~/floodsense
# clone the repo and copy raspberry-pi/* here, plus the blockage model and its wrapper:
#   ml/blockage_predict.py  ml/blockage_mobilenet.tflite
# (small text files can also be pasted with:  nano zone2_node.py)
python3 -m venv --system-site-packages venv      # sees the apt packages above
./venv/bin/pip install google-genai ai-edge-litert   # Gemini SDK + TFLite runtime for the model
```

**2. Settings and key** (on your laptop / Cloud Shell first):

```bash
cd infra
terraform output -raw broker_ip           # -> MQTT_SERVER
terraform output -raw pi_env              # -> Gemini lines
terraform output -raw pi_key_command      # run the printed command -> floodsense-pi-key.json
```

In the Connect shell: `cp raspberry-pi/pi.env.example ~/floodsense/pi.env && nano ~/floodsense/pi.env`, fill in `MQTT_SERVER` and the Gemini lines, then `nano ~/floodsense/floodsense-pi-key.json` and paste the key's contents. Lock it down and delete the laptop copy:

```bash
chmod 600 ~/floodsense/pi.env ~/floodsense/floodsense-pi-key.json
```

**3. Calibrate, test, install the service:**

```bash
cd ~/floodsense
./venv/bin/python zone2_node.py --calibrate   # check roi_preview.jpg (the Gemini crop), tune ROI in pi.env
./venv/bin/python zone2_node.py --once        # one reading, no MQTT
sudo cp floodsense-pi.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now floodsense-pi
journalctl -u floodsense-pi -f
```

- **If key creation is blocked** ("constraints/iam.disableServiceAccountKeyCreation", common on university-managed accounts): use a Gemini API key from Google AI Studio instead, stored in `pi.env` as `GOOGLE_API_KEY`, and drop the Vertex lines.
- **Cost:** a Gemini Flash call on one small cropped image costs a fraction of a cent, billed to your credits. Calling it only on "blocked" or borderline results keeps it to a handful of calls per blockage event.

## 4. Push notifications (FCM)

Not implemented yet. Terraform only turns the FCM API on (`firebase-admin` is installed in the VM's venv). The broker VM deliberately has **no** permission to send pushes until the code exists (least privilege). To add push notifications:

1. **Permission:** add `roles/firebasecloudmessaging.admin` back to `broker_roles` in `infra/main.tf`.
2. **Web push key:** Firebase console → Project settings → Cloud Messaging → Web Push certificates → **Generate key pair**. The PWA needs it to subscribe users. This can't be done with Terraform.
3. **Code:** the PWA registers each device's token through FastAPI, and the subscriber sends a push in `open_alert()`.

## 5. GitHub Actions (CI/CD)

Repository secrets:

| Secret | Required | Value |
|---|---|---|
| `GCP_PROJECT_ID` | yes | `floodsense-groupl` |
| `GCP_WIF_PROVIDER` | yes | Workload Identity provider, `projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/github/providers/github` |
| `BILLING_ACCOUNT_ID` | no | Same as `billing_account_id` if you set one |

Repository variable (Settings → Secrets and variables → Actions → **Variables**):

| Variable | Default | Value |
|---|---|---|
| `DATA_SOURCE` | `live` | `live` = real data from Firestore and the API. `mock` = in-browser demo data with the scenario bar (any login works, nothing touches Firestore or the devices). |
| `MQTT_ALLOWED_CIDRS` | `["0.0.0.0/0"]` | Who may reach MQTT over TLS (port 8883), as a JSON list, e.g. `["203.0.113.7/32"]`. Logins are required either way. |

Vite bakes the data source into the build, so after changing it run **Actions → Deploy FloodSense → Run workflow** to redeploy.

CI authenticates keylessly through Workload Identity Federation (the org policy `iam.disableServiceAccountKeyCreation` blocks JSON keys). The workflow impersonates `github-deployer@<project>.iam.gserviceaccount.com`, so the service account must use that name. One-time setup in Cloud Shell:

```bash
PROJECT=<project>; REPO=<owner>/<repo>
NUM=$(gcloud projects describe $PROJECT --format='value(projectNumber)')
gcloud services enable iamcredentials.googleapis.com sts.googleapis.com
gcloud iam workload-identity-pools create github --location=global --display-name="GitHub Actions"
gcloud iam workload-identity-pools providers create-oidc github --location=global \
  --workload-identity-pool=github --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository" \
  --attribute-condition="assertion.repository=='$REPO'"
gcloud iam service-accounts add-iam-policy-binding github-deployer@$PROJECT.iam.gserviceaccount.com \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$NUM/locations/global/workloadIdentityPools/github/attribute.repository/$REPO"
echo "projects/$NUM/locations/global/workloadIdentityPools/github/providers/github"   # -> GCP_WIF_PROVIDER
```

The deployer service account needs: **Editor, Project IAM Admin, Cloud Run Admin, Service Account User, Firebase Admin, Storage Admin**. The guide's §12.6 list is missing *Project IAM Admin*; without it Terraform can't grant roles. If you use the budget alert, it also needs *Billing Account Costs Manager* on the billing account.

Run `terraform apply` locally once before the first CI run (the image repository must exist before CI pushes to it).

## 6. Changing the subscriber

Edit `vm/subscriber.py` and push. Terraform puts the new version into the VM's startup script, which only runs at boot, so CI resets the VM whenever the startup script changed (about a minute of broker downtime; the Feather and Pi reconnect by themselves).

If you deploy with a local `terraform apply` instead, reset the VM yourself:

```bash
gcloud compute instances reset floodsense-broker --zone us-central1-a   # also: terraform output -raw restart_subscriber
```

The static IP stays the same. Logs: `journalctl -u floodsense-subscriber -f` on the VM.

## 7. Differences from FloodSense_Setup_Guide.md §12

| Guide §12 | This stack | Why |
|---|---|---|
| Hosting site, Auth and rules set up with the Firebase CLI / console | Created by Terraform | Everything in the Terraform box of the architecture diagram |
| CI: `firebase deploy --only hosting,firestore:rules` | `--only hosting`; no `firestore` section in `firebase.json` | Otherwise the CLI and Terraform overwrite each other's rules |
| `firebase init` | Skip it; use the included `firebase.json` | `init` would try to set up Firebase again |
| `backend "gcs"` with a hard-coded bucket | `-backend-config="bucket=…"` at init | Same idea; works for any project ID |
| 10 GB balanced disk | 30 GB **standard** disk | Only standard disk is in the free tier |
| `metadata_startup_script` | `metadata.startup-script` | Changing the subscriber no longer recreates the VM |
| Subscriber copied by hand | Installed by the startup script as `floodsense-subscriber` | |
| Deployer roles | + Project IAM Admin | Needed to grant roles |
| — | Vertex AI (Pi), FCM, budget alert | New |

## MQTT security (differs from Lab Sheet 5)

Lab Sheet 5 runs Mosquitto anonymously on plain port 1883. Here the startup script secures it:

| Layer | What | Protects against |
|---|---|---|
| **TLS** on port 8883 | Traffic and passwords are encrypted; devices only accept the broker's certificate, signed by our own CA (no `setInsecure`) | Sniffing on shared Wi-Fi, tampering, a fake broker |
| **Per-device logins** | `feather-zone1`, `rpi-zone2`, `subscriber`, each with a random 32-hex-char password | Anyone without a password |
| **ACLs** (`/etc/mosquitto/acl`) | Each device may only publish its own zone's data and read its own commands; only the subscriber sends commands | A leaked device password being used to fake other zones or trigger the alarm |
| **Firewall** | Only 8883 is open; plain 1883 listens on `127.0.0.1` for the subscriber. Optional `MQTT_ALLOWED_CIDRS` | Plain-text access from outside, and scanners |
| **Subscriber input checks** | Bad JSON, wrong types and impossible values are dropped or marked missing | Malformed or broken messages crashing it or raising false alarms |

The CA, the server key and the passwords are **generated on the VM on first boot** and stay on its disk (a reset keeps them). They never go through Terraform state, instance metadata or GitHub.

**Set up a device:** print the CA certificate and the passwords with the command from `terraform output -raw mqtt_device_setup_command` (SSH through IAP), then:
- **Feather:** copy `firmware/feather_zone1/secrets.h.example` to `secrets.h` (git-ignored), paste `feather-zone1`'s password and the certificate, flash.
- **Pi:** save the certificate as `mqtt-ca.crt` next to `zone2_node.py`, set `MQTT_PASSWORD=` (the `rpi-zone2` value) in `pi.env`, `sudo systemctl restart floodsense-pi`.

**Rotate:** on the VM, delete `/etc/mosquitto/floodsense-credentials` (passwords) or `/etc/mosquitto/certs/ca.key` (all certificates), reset the VM, then set up both devices again. If the VM is ever **recreated** (not just reset), it gets a new CA and new passwords too.

**Known limits:** one shared CA key on the broker VM (whoever controls the VM can issue certificates); devices store their password in flash / `pi.env`; the Feather does not check certificate expiry dates (it has no clock), so rotate by hand.

## Troubleshooting

- **`Firebase Tos Not Accepted`:** open the Firebase console with the same account, accept, run `terraform apply` again.
- **`IAM authority does not have the permission`** right after enabling APIs: wait a few minutes and apply again.
- **Image `ubuntu-2604-lts-amd64` not found:** `gcloud compute images list --filter="family~ubuntu"` and set `vm_image`.
- **Cloud Run `allUsers` blocked ("domain restricted sharing"):** the university organisation forbids public services. Use a project outside the university organisation, or ask your lecturer.
- **`terraform destroy`:** Firestore data is kept; delete the database in the console for a clean slate.
