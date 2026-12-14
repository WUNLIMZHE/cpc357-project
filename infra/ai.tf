###############################################################################
# Raspberry Pi -> Vertex AI (Gemini) for the LLM second opinion on blockage
#
# The MobileNet classifier runs ON the Pi and needs nothing in the cloud.
# Only when it says "blocked" (or is unsure) does the Pi send the cropped inlet
# photo to Gemini. The Pi is outside GCP, so it authenticates with a key for
# this service account. The key is NOT created here (it would end up in the
# Terraform state); run the command from `terraform output pi_key_command`.
###############################################################################

resource "google_service_account" "pi" {
  account_id   = "floodsense-pi"
  display_name = "FloodSense Raspberry Pi (Gemini image verification only)"
  depends_on   = [google_project_service.apis]
}

# Can call Vertex AI models, nothing else (no Firestore, no Compute).
resource "google_project_iam_member" "pi_vertex" {
  project = var.project_id
  role    = "roles/aiplatform.user"
  member  = "serviceAccount:${google_service_account.pi.email}"
}
