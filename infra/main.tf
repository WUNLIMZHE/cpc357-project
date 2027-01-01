###############################################################################
# FloodSense: GCP infrastructure (free-tier friendly)
#
#   Feather S3 (zone1) --MQTT--+                                   Vertex AI (Gemini)
#                              v                                        ^
#   Raspberry Pi (zone2) --> Mosquitto + Paho subscriber (e2-micro) ----|-- verify image
#                              |   process & evaluate                   |   (from the Pi)
#                              v                                        |
#                          Firestore <---- FastAPI (Cloud Run) <---- React PWA (Firebase Hosting)
#                              |                                         ^   + Firebase Auth
#                              +--------- public real-time reads --------+
#                          FCM push notifications: planned, not implemented (API only)
#
# Files: main.tf (this), firebase.tf, ai.tf, backend.tf, variables.tf, outputs.tf
###############################################################################

terraform {
  required_version = ">= 1.5"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = ">= 6.0"
    }
    # Firebase project/app/hosting resources are only in the beta provider
    google-beta = {
      source  = "hashicorp/google-beta"
      version = ">= 6.0"
    }
  }
}

provider "google" {
  project               = var.project_id
  region                = var.region
  zone                  = var.zone
  user_project_override = true # needed for billing budget & Firebase APIs
  billing_project       = var.project_id
}

provider "google-beta" {
  project               = var.project_id
  region                = var.region
  zone                  = var.zone
  user_project_override = true
  billing_project       = var.project_id
}

data "google_project" "this" {}

# -----------------------------------------------------------------------------
# APIs
# -----------------------------------------------------------------------------
locals {
  apis = [
    "compute.googleapis.com",
    "run.googleapis.com",
    "firestore.googleapis.com",
    "artifactregistry.googleapis.com",
    "cloudbuild.googleapis.com",
    "iam.googleapis.com",
    "cloudresourcemanager.googleapis.com",
    "serviceusage.googleapis.com",
    "billingbudgets.googleapis.com",
    "firebase.googleapis.com",
    "firebasehosting.googleapis.com",
    "firebaserules.googleapis.com",
    "identitytoolkit.googleapis.com",
    "fcm.googleapis.com",           # Firebase Cloud Messaging (public push alerts)
    "aiplatform.googleapis.com",    # Vertex AI (Gemini second opinion on camera images)
  ]
}

resource "google_project_service" "apis" {
  for_each           = toset(local.apis)
  service            = each.value
  disable_on_destroy = false
}

# -----------------------------------------------------------------------------
# Service accounts (least privilege). The Pi's account is in ai.tf.
# -----------------------------------------------------------------------------
resource "google_service_account" "broker" {
  account_id   = "floodsense-broker"
  display_name = "FloodSense broker VM (Mosquitto + Paho subscriber)"
  depends_on   = [google_project_service.apis]
}

resource "google_service_account" "api" {
  account_id   = "floodsense-api"
  display_name = "FloodSense FastAPI (Cloud Run)"
  depends_on   = [google_project_service.apis]
}

resource "google_project_iam_member" "broker_roles" {
  for_each = toset([
    "roles/datastore.user",                 # read thresholds, write live/readings/alerts
    "roles/logging.logWriter",
    # No roles/firebasecloudmessaging.admin: nothing sends push notifications yet.
    # Add it back together with the code that does (least privilege).
  ])
  project = var.project_id
  role    = each.value
  member  = "serviceAccount:${google_service_account.broker.email}"
}

# (Verifying Firebase ID tokens needs no IAM role: it uses Google's public keys.)
resource "google_project_iam_member" "api_roles" {
  for_each = toset([
    "roles/datastore.user", # thresholds, cancel alert, history
  ])
  project = var.project_id
  role    = each.value
  member  = "serviceAccount:${google_service_account.api.email}"
}

# -----------------------------------------------------------------------------
# Firestore (the free tier applies to the "(default)" database)
# Collections: live/{state,camera}, readings, alerts, config/thresholds
# -----------------------------------------------------------------------------
resource "google_firestore_database" "default" {
  name        = "(default)"
  location_id = var.region
  type        = "FIRESTORE_NATIVE"
  depends_on  = [google_project_service.apis]
}

# -----------------------------------------------------------------------------
# MQTT broker VM: always-free e2-micro + 30 GB standard disk
# -----------------------------------------------------------------------------
resource "google_compute_address" "broker_ip" {
  name       = "floodsense-broker-ip"
  region     = var.region
  depends_on = [google_project_service.apis]
}

# Devices reach Mosquitto only over TLS (8883). Plain 1883 listens on 127.0.0.1 for
# the subscriber on the VM itself, so it is not opened here.
resource "google_compute_firewall" "mqtt" {
  name          = "allow-mqtts-8883"
  description   = "MQTT over TLS from the FloodSense devices"
  network       = "default"
  direction     = "INGRESS"
  priority      = 1000
  source_ranges = var.mqtt_allowed_cidrs
  target_tags   = ["mqtt-broker"]

  allow {
    protocol = "tcp"
    ports    = ["8883"]
  }

  depends_on = [google_project_service.apis]
}

resource "google_compute_instance" "broker" {
  name                      = "floodsense-broker"
  machine_type              = "e2-micro" # free tier
  zone                      = var.zone
  tags                      = ["mqtt-broker"]
  allow_stopping_for_update = true

  boot_disk {
    initialize_params {
      image = var.vm_image
      size  = 30            # free tier max
      type  = "pd-standard" # free tier covers STANDARD disk, not balanced
    }
  }

  network_interface {
    network = "default"
    access_config {
      nat_ip = google_compute_address.broker_ip.address
    }
  }

  service_account {
    email  = google_service_account.broker.email
    scopes = ["cloud-platform"]
  }

  # Lab Sheet 5 §2 automated: Mosquitto + Paho subscriber (vm/subscriber.py).
  # Set through `metadata` (not metadata_startup_script) so a subscriber change
  # updates the VM in place instead of recreating it. The script runs at boot,
  # so reboot the VM after changing it (see docs/DEPLOYMENT.md).
  metadata = {
    startup-script = templatefile("${path.module}/startup.sh.tftpl", {
      project_id    = var.project_id
      broker_ip     = google_compute_address.broker_ip.address # goes into the TLS certificate
      subscriber_py = file("${path.module}/../vm/subscriber.py")
    })
  }

  depends_on = [
    google_project_iam_member.broker_roles,
    google_firestore_database.default,
  ]
}

# -----------------------------------------------------------------------------
# Artifact Registry (FastAPI images; old ones auto-deleted to stay under the
# 0.5 GB free storage)
# -----------------------------------------------------------------------------
resource "google_artifact_registry_repository" "repo" {
  repository_id          = "floodsense"
  location               = var.region
  format                 = "DOCKER"
  cleanup_policy_dry_run = false

  cleanup_policies {
    id     = "keep-latest-3"
    action = "KEEP"
    most_recent_versions {
      keep_count = 3
    }
  }

  cleanup_policies {
    id     = "delete-older-than-1-day"
    action = "DELETE"
    condition {
      tag_state  = "ANY"
      older_than = "86400s"
    }
  }

  depends_on = [google_project_service.apis]
}

# -----------------------------------------------------------------------------
# Cloud Run (FastAPI admin API). CI builds the image and passes it in as
# var.api_image; until then it runs Google's "hello" placeholder.
# -----------------------------------------------------------------------------
resource "google_cloud_run_v2_service" "api" {
  name                = "floodsense-api"
  location            = var.region
  deletion_protection = false
  ingress             = "INGRESS_TRAFFIC_ALL"

  template {
    service_account = google_service_account.api.email

    scaling {
      min_instance_count = 0 # scale to zero = no cost when idle
      max_instance_count = 2 # caps runaway costs
    }

    containers {
      image = var.api_image

      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
        cpu_idle = true # only billed while handling requests
      }

      env {
        name  = "PROJECT_ID"
        value = var.project_id
      }
      env {
        name  = "ALLOWED_ORIGINS"
        value = local.allowed_origins
      }
    }
  }

  lifecycle {
    ignore_changes = [client, client_version]
  }

  depends_on = [
    google_project_service.apis,
    google_project_iam_member.api_roles,
  ]
}

# Public endpoint: the PWA calls it from the browser. Admin routes check the
# Firebase ID token inside the app.
resource "google_cloud_run_v2_service_iam_member" "public" {
  name     = google_cloud_run_v2_service.api.name
  location = google_cloud_run_v2_service.api.location
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# -----------------------------------------------------------------------------
# Budget alert (optional: set billing_account_id to enable)
#
# Counts free-tier usage as free but does NOT subtract the education credit,
# so it shows how fast the $50 credit is really being used (Gemini calls
# included). Alerts email billing admins; they do NOT stop spending.
# -----------------------------------------------------------------------------
resource "google_billing_budget" "monthly" {
  count           = var.billing_account_id == "" ? 0 : 1
  billing_account = var.billing_account_id
  display_name    = "floodsense-monthly"

  budget_filter {
    projects               = ["projects/${data.google_project.this.number}"]
    credit_types_treatment = "INCLUDE_SPECIFIED_CREDITS"
    credit_types           = ["FREE_TIER", "SUSTAINED_USAGE_DISCOUNT", "DISCOUNT"]
  }

  amount {
    specified_amount {
      units = tostring(var.monthly_budget) # in your billing account's currency
    }
  }

  threshold_rules { threshold_percent = 0.25 }
  threshold_rules { threshold_percent = 0.5 }
  threshold_rules { threshold_percent = 0.9 }
  threshold_rules { threshold_percent = 1.0 }

  depends_on = [google_project_service.apis]
}
