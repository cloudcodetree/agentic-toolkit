# ttl = 1 means automatic.
#
# A Worker route does not create a DNS record, and only fires for a hostname that
# already has a proxied record. There is no origin behind the apex, so this is the
# documented placeholder: a proxied AAAA record to the discard prefix 100::.
resource "cloudflare_dns_record" "apex" {
  zone_id = cloudflare_zone.site.id
  name    = var.domain
  type    = "AAAA"
  content = "100::"
  ttl     = 1
  proxied = true
}

# www only needs to resolve: the redirect rule in redirects.tf answers it first.
# It points at the apex so that, if the rule is ever removed, www still lands on the site.
resource "cloudflare_dns_record" "www" {
  zone_id = cloudflare_zone.site.id
  name    = "www.${var.domain}"
  type    = "CNAME"
  content = var.domain
  ttl     = 1
  proxied = true
}

# Mail records (MX, SPF, DKIM, DMARC) for your mail provider go here, one resource each,
# so the zone file in this folder stays the only copy you need.
