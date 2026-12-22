###############################################################################
# Firebase: project, web app, Hosting site, Authentication, Security Rules
#
# Requires: the account running Terraform has accepted the Firebase Terms of
# Service (open https://console.firebase.google.com once and you'll be asked).
###############################################################################

locals {
  hosting_site_id = var.hosting_site_id != "" ? var.hosting_site_id : var.project_id

  hosting_domains = distinct([
    "${var.app_site_id}.web.app",
    "${var.app_site_id}.firebaseapp.com",
    "${local.hosting_site_id}.web.app",
    "${local.hosting_site_id}.firebaseapp.com",
    "${var.project_id}.web.app",
    "${var.project_id}.firebaseapp.com",
  ])

  # CORS for the API: your Hosting sites unless you override it. The old address stays
  # allowed so browsers still running a cached copy of the PWA from it keep working.
  allowed_origins = var.allowed_origins != "" ? var.allowed_origins : join(",", [
    for d in local.hosting_domains : "https://${d}"
  ])
}

# Turns the existing GCP project into a Firebase project
resource "google_firebase_project" "default" {
  provider   = google-beta
  project    = var.project_id
  depends_on = [google_project_service.apis]
}

# Registers the React PWA as a Firebase Web App (gives you the SDK config)
resource "google_firebase_web_app" "dashboard" {
  provider     = google-beta
  project      = google_firebase_project.default.project
  display_name = "FloodSense PWA"
}

data "google_firebase_web_app_config" "dashboard" {
  provider   = google-beta
  project    = google_firebase_project.default.project
  web_app_id = google_firebase_web_app.dashboard.app_id
}

# The project's default Hosting site. It only redirects to the app site below
# (see firebase.json). Changing its site_id would replace it, so leave it alone.
resource "google_firebase_hosting_site" "default" {
  provider = google-beta
  project  = google_firebase_project.default.project
  site_id  = local.hosting_site_id
  app_id   = google_firebase_web_app.dashboard.app_id
}

# The site that serves the PWA (the React build is uploaded later with `firebase deploy`)
resource "google_firebase_hosting_site" "app" {
  provider = google-beta
  project  = google_firebase_project.default.project
  site_id  = var.app_site_id
}

# -----------------------------------------------------------------------------
# Firebase Authentication (via Identity Platform; free up to 50K MAU)
# Email/password only, public sign-up DISABLED: create admin accounts yourself
# in Firebase console > Authentication > Users > Add user.
# -----------------------------------------------------------------------------
resource "google_identity_platform_config" "default" {
  project = google_firebase_project.default.project

  sign_in {
    allow_duplicate_emails = false
    email {
      enabled           = true
      password_required = true
    }
  }

  client {
    permissions {
      disabled_user_signup   = true # nobody can self-register
      disabled_user_deletion = true
    }
  }

  authorized_domains = concat(["localhost"], local.hosting_domains)

  depends_on = [google_project_service.apis]
}

# -----------------------------------------------------------------------------
# Firestore Security Rules (deployed from ./firestore.rules)
# Deploy rules ONLY through Terraform: firebase.json has no "firestore" section
# and CI runs `firebase deploy --only hosting`, so the two never overwrite each other.
# -----------------------------------------------------------------------------
resource "google_firebaserules_ruleset" "firestore" {
  project = var.project_id

  source {
    files {
      name    = "firestore.rules"
      content = file("${path.module}/../firestore.rules")
    }
  }

  # Create the new ruleset before deleting the old one (the old one is still
  # referenced by the release until it's switched over).
  lifecycle {
    create_before_destroy = true
  }

  depends_on = [google_firestore_database.default]
}

resource "google_firebaserules_release" "firestore" {
  project      = var.project_id
  name         = "cloud.firestore" # must be exactly this
  ruleset_name = "projects/${var.project_id}/rulesets/${google_firebaserules_ruleset.firestore.name}"
}
