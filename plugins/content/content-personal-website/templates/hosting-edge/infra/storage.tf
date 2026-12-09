# Optional object storage for post images. Small sites can keep resized images in
# public/images/ and skip this. scripts/upload-images.mjs writes the objects; this
# file owns only the bucket.
#
# Its public custom domain (images.<domain>) is attached once by hand:
#   wrangler r2 bucket domain add <bucket> --domain images.<domain> --zone-id <zone id>
# The provider cannot import that binding, and creating one that already exists
# would put the image host at risk.
resource "cloudflare_r2_bucket" "images" {
  count         = var.images_bucket == "" ? 0 : 1
  account_id    = var.account_id
  name          = var.images_bucket
  storage_class = "Standard"
}
