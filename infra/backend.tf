# Remote state in Cloud Storage, so your laptop and GitHub Actions share one
# state. Without it, every CI run would try to create everything again.
#
# One-time:  gcloud storage buckets create gs://<PROJECT_ID>-tfstate --location=us-central1
# Then:      terraform init -backend-config="bucket=<PROJECT_ID>-tfstate"
terraform {
  backend "gcs" {
    prefix = "terraform/state"
  }
}
