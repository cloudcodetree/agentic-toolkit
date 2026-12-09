# DNS zone settings, records, the www redirect and the image bucket, as code.
# Run through scripts/with-env.mjs so the API token is read from .env and never typed:
#   node scripts/with-env.mjs tofu -chdir=infra init
#   node scripts/with-env.mjs tofu -chdir=infra plan
# A clean plan says "No changes". The Worker itself is deployed by wrangler, not here.

terraform {
  required_version = ">= 1.9.0"
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.23"
    }
  }
  # Local state to start. For shared state, add an S3-compatible backend here and run
  # `tofu init -migrate-state`. Never commit terraform.tfstate: it can hold secrets.
}

# Reads CLOUDFLARE_API_TOKEN from the environment.
provider "cloudflare" {}

variable "account_id" {
  description = "Account that owns the zone, the Worker and the bucket. Not a secret: it shows in every dashboard URL."
  type        = string
}

variable "domain" {
  description = "The apex domain the site is served on."
  type        = string
  default     = "{{SITE_DOMAIN}}"
}

variable "images_bucket" {
  description = "Bucket for post images too large or too many to keep in the repository. Empty to skip."
  type        = string
  default     = "{{SITE_SLUG}}-images"
}

resource "cloudflare_zone" "site" {
  account = { id = var.account_id }
  name    = var.domain
  type    = "full"
}

# HTTPS at the edge, and nothing older than TLS 1.2.
resource "cloudflare_zone_setting" "always_use_https" {
  zone_id    = cloudflare_zone.site.id
  setting_id = "always_use_https"
  value      = "on"
}

resource "cloudflare_zone_setting" "min_tls_version" {
  zone_id    = cloudflare_zone.site.id
  setting_id = "min_tls_version"
  value      = "1.2"
}

resource "cloudflare_zone_setting" "ssl" {
  zone_id    = cloudflare_zone.site.id
  setting_id = "ssl"
  value      = "full"
}
