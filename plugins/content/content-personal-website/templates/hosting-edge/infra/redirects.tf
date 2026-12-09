# www -> apex, 301, path and query kept. A zone rule, not a Worker route: the Worker
# runs only for a few paths, so routing www to it would serve a duplicate site.
# Rules in this phase run before Workers, so the Worker never sees www traffic.
resource "cloudflare_ruleset" "redirects" {
  zone_id     = cloudflare_zone.site.id
  name        = "default"
  description = "Zone redirects"
  kind        = "zone"
  phase       = "http_request_dynamic_redirect"

  rules = [
    {
      ref         = "www-to-apex"
      description = "www to apex, 301, path and query kept"
      expression  = "(http.host eq \"www.${var.domain}\")"
      action      = "redirect"
      enabled     = true
      action_parameters = {
        from_value = {
          status_code           = 301
          preserve_query_string = true
          target_url = {
            expression = "concat(\"https://${var.domain}\", http.request.uri.path)"
          }
        }
      }
    },
  ]
}
