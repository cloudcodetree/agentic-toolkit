---
name: deploy-site
description: Deploy the static site to Cloudflare Workers Static Assets with a small edge worker, R2 for images, DNS and redirects as OpenTofu code, a preview environment and a CI deploy that smoke-tests production. Use when asked to deploy, host or put the site live on that provider, set up its DNS, preview or CI deploy, or to verify a deploy.
---

# Deploy to an edge host

One hosting option among many. Any static host can serve `out/`. This skill covers one provider end to end: Cloudflare Workers Static Assets in front of the export, R2 for images, the zone in OpenTofu, and GitHub Actions for CI.

## When to use

- The person chose edge hosting in `set-up-website`, or asks to deploy to this provider.
- A deploy needs verifying, a preview origin, or DNS changes.

## Inputs

- The site folder, built from the starter. `site.config.json` holds the real `origin`.
- An account on the provider, and the domain added to it or ready to move its nameservers.
- `.env` with `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Token scopes: Workers Scripts edit, Workers R2 Storage edit, Zone DNS edit, Zone settings edit. Never read `.env` yourself: run `site-env`, which prints names and lengths only.

## Steps

1. **Add the layer.** Skip if `wrangler.jsonc` exists.

   ```
   site-init . --only hosting-edge
   ```

   It adds `wrangler.jsonc`, `worker/index.mjs`, `infra/`, `scripts/with-env.mjs`, `scripts/upload-images.mjs`, `tests/worker.test.mjs`, `.github/workflows/deploy.yml` and `.env.example`. Existing files are kept; differing ones get a `.new` beside them.
2. **Check the secrets' shape.** `cp .env.example .env` if missing, let the person fill it, then `site-env`. Fix missing names before going on.
3. **DNS and settings as code.** The zone, HTTPS-only, TLS 1.2 minimum, the apex placeholder record, `www`, the `www` to apex 301 and the image bucket:

   ```
   node scripts/with-env.mjs tofu -chdir=infra init
   node scripts/with-env.mjs tofu -chdir=infra plan
   ```

   Show the plan and ask before `apply`. If the zone or records already exist, import them first (`tofu import` or `import` blocks) so nothing is recreated. Mail records go in `infra/dns.tf`. A clean `plan` afterwards says "No changes".
4. **Preview first.** Build the preview variant and deploy it to the preview Worker:

   ```
   pnpm run build:preview
   node scripts/with-env.mjs npx wrangler deploy --env preview
   pnpm run smoke -- --origin https://preview.<domain> --preview
   ```

   A preview shows drafts, carries a banner and is never indexed. `scripts/check-build.mjs` refuses a production build on this path and a preview build on the next.
5. **Production.** `pnpm run build`, then `node scripts/with-env.mjs npx wrangler deploy`, then `pnpm run smoke -- --origin <origin> --sweep`. Run the smoke contract against production first: a failure there means the contract in `tests/smoke.json` is wrong. Then open the home page and one post in a browser: HTTP checks cannot see a blank page.
6. **Images on R2, optional.** Small sites keep images in `public/images/`. For a bucket: attach its public domain once with `wrangler r2 bucket domain add`, prepare where no token is present, then upload:

   ```
   site-images prepare <originals...> --out .prepared-images --manifest
   node scripts/with-env.mjs node scripts/upload-images.mjs .prepared-images --bucket <name> --base https://images.<domain>
   ```

   Objects are immutable per key. Re-uploading under the same name needs a cache purge before it shows.
7. **CI.** The workflow runs checks, build and tests on every pull request, and on `main` deploys and smoke-tests. Set the secrets without printing them, then switch it on:

   ```
   node scripts/with-env.mjs sh -c 'printf %s "$CLOUDFLARE_API_TOKEN" | gh secret set CLOUDFLARE_API_TOKEN'
   node scripts/with-env.mjs sh -c 'printf %s "$CLOUDFLARE_ACCOUNT_ID" | gh secret set CLOUDFLARE_ACCOUNT_ID'
   gh variable set ENABLE_DEPLOY --body true
   ```

   Commit `pnpm-lock.yaml`: CI installs with `--frozen-lockfile`.

## Output

```
dns: planned | applied | no changes
preview: <url> smoke pass | <failures>
production: <url> smoke pass | <failures>, sweep <n> URLs
ci: deploy on main enabled | not yet
```

## Checks

1. `tofu plan` says "No changes" after apply.
2. Smoke passes on production, then on the preview with `--preview`.
3. `curl -sI https://www.<domain>/x` answers 301 to the apex with the path kept.
4. The token appears in no file, log or command line.
