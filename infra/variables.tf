variable "project_id" {
  description = "GCP project ID (education billing account must already be linked)"
  type        = string
}

variable "region" {
  description = "Region for everything. Must be a free-tier region for the e2-micro VM."
  type        = string
  default     = "us-central1"

  validation {
    condition     = contains(["us-central1", "us-west1", "us-east1"], var.region)
    error_message = "The free e2-micro VM is only available in us-central1, us-west1 or us-east1."
  }
}

variable "zone" {
  description = "Zone for the VM (must be inside var.region)"
  type        = string
  default     = "us-central1-a"
}

variable "vm_image" {
  description = "Boot image (Lab Sheet 5 uses Ubuntu 26.04). If not found: gcloud compute images list --filter=\"family~ubuntu\""
  type        = string
  default     = "ubuntu-os-cloud/ubuntu-2604-lts-amd64"
}

variable "api_image" {
  description = "FastAPI container image. CI passes the freshly built image; the default is a placeholder."
  type        = string
  default     = "us-docker.pkg.dev/cloudrun/container/hello"
}

# --- MQTT ---------------------------------------------------------------------
# MQTT logins and TLS certificates are generated on the VM itself (startup.sh.tftpl),
# so no secret passes through Terraform state or instance metadata.
variable "mqtt_allowed_cidrs" {
  description = "Who may connect to MQTT over TLS on port 8883 (0.0.0.0/0 = anywhere; logins still required)"
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

# --- Web ----------------------------------------------------------------------
variable "allowed_origins" {
  description = "Comma-separated CORS origins for the API. Empty = your Firebase Hosting sites."
  type        = string
  default     = ""
}

variable "app_site_id" {
  description = "Hosting site that serves the PWA (becomes <id>.web.app). Must match the site and redirect in firebase.json."
  type        = string
  default     = "floodsense-live"
}

variable "hosting_site_id" {
  description = "Default Hosting site ID; only redirects to app_site_id. Empty = project ID."
  type        = string
  default     = ""
}

# --- AI -----------------------------------------------------------------------
variable "vertex_location" {
  description = "Vertex AI location the Pi calls Gemini in ('global' also works for most current Gemini models)"
  type        = string
  default     = "us-central1"
}

# --- Budget -------------------------------------------------------------------
variable "billing_account_id" {
  description = "Billing account ID (e.g. 0192A5-CEFA19-819307). Empty = no budget alert."
  type        = string
  default     = ""
}

variable "monthly_budget" {
  description = "Monthly alert amount, in your billing account's currency"
  type        = number
  default     = 5
}
