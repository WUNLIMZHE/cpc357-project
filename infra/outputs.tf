output "broker_ip" {
  description = "MQTT_SERVER for the Feather sketch and zone2_node.py"
  value       = google_compute_address.broker_ip.address
}

output "api_url" {
  description = "VITE_API_URL in web/.env"
  value       = google_cloud_run_v2_service.api.uri
}

output "api_image_repo" {
  description = "Push FastAPI images here"
  value       = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.repo.repository_id}"
}

output "hosting_url" {
  description = "React PWA URL (after `firebase deploy --only hosting`)"
  value       = google_firebase_hosting_site.default.default_url
}

# Not secret (it ships in the browser bundle), but the provider marks api_key
# sensitive. View with: terraform output -json firebase_web_config
output "firebase_web_config" {
  sensitive = true
  value = {
    apiKey            = data.google_firebase_web_app_config.dashboard.api_key
    authDomain        = data.google_firebase_web_app_config.dashboard.auth_domain
    projectId         = var.project_id
    storageBucket     = data.google_firebase_web_app_config.dashboard.storage_bucket
    messagingSenderId = data.google_firebase_web_app_config.dashboard.messaging_sender_id
    appId             = google_firebase_web_app.dashboard.app_id
  }
}

# --- Raspberry Pi (Gemini) ----------------------------------------------------
output "pi_key_command" {
  description = "Run once (laptop or Cloud Shell), then copy the key file to the Pi. Never commit it."
  value       = "gcloud iam service-accounts keys create floodsense-pi-key.json --iam-account=${google_service_account.pi.email}"
}

output "pi_env" {
  description = "Gemini lines for /home/floodsense/floodsense/pi.env on the Pi (see raspberry-pi/pi.env.example)"
  value       = <<-EOT
    GOOGLE_APPLICATION_CREDENTIALS=/home/floodsense/floodsense/floodsense-pi-key.json
    GOOGLE_CLOUD_PROJECT=${var.project_id}
    GOOGLE_CLOUD_LOCATION=${var.vertex_location}
    GOOGLE_GENAI_USE_VERTEXAI=True
  EOT
}

output "mqtt_device_setup_command" {
  description = "Prints the CA certificate and the per-device MQTT passwords (generated on the VM, never stored in Terraform)"
  value       = "gcloud compute ssh ${google_compute_instance.broker.name} --zone ${var.zone} --tunnel-through-iap -- 'sudo cat /etc/mosquitto/certs/ca.crt /etc/mosquitto/floodsense-credentials'"
}

output "restart_subscriber" {
  description = "Run after changing vm/subscriber.py (re-runs the startup script)"
  value       = "gcloud compute instances reset ${google_compute_instance.broker.name} --zone ${var.zone}"
}
