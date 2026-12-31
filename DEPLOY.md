# Deploying Flash Wizard

[🇮🇷 فارسی](DEPLOY_fa.md)

**Deployment is manual.** This repository has no CI/CD pipeline (no `.github/workflows`), so merging to `main` deploys nothing by itself — the hosted wizard only updates when an operator runs `wrangler deploy`. This page documents the exact steps for the current version.

## One-time setup

Prerequisites: a Cloudflare account and Node.js ≥ 20. No `npm install` is needed for deploying (the wizard has no dependencies), though running `npm install` does no harm.

1. **Clone the repository**

   ```bash
   git clone https://github.com/CheginiSoroush/flash-wizard.git
   cd flash-wizard
   ```

2. **Authenticate wrangler** — either interactively (OAuth in the browser):

   ```bash
   npx wrangler login
   ```

   …or headlessly with an API token (create one at
   [dash.cloudflare.com/profile/api-tokens](https://dash.cloudflare.com/profile/api-tokens)
   using the **Edit Cloudflare Workers** template):

   ```bash
   export CLOUDFLARE_API_TOKEN=…   # keep this value out of commits and logs
   ```

3. **(Recommended) pin the account** — add your account ID to `wrangler.jsonc`:

   ```jsonc
   {
       "name": "flash-wizard",
       "account_id": "<your Cloudflare account ID>",
       …
   }
   ```

   Without this, wrangler asks you to pick an account interactively on every deploy.
   Your account ID is visible on any zone **Overview → API** section or via `npx wrangler whoami`.

## Deploy / update the hosted wizard

```bash
git pull            # make sure you are on the version you want to publish
npx wrangler deploy
```

`wrangler deploy` uploads `src/worker.js` and publishes the static files in `public/`
as assets (per `wrangler.jsonc`). Any previously deployed version is replaced —
the wizard is stateless (it stores no tokens or user data), so there is nothing
else to migrate. Updating the hosted wizard after a merge = pull `main`, then
run this one command.

## Verify a deployment

- **Version check:** `npx wrangler deployments list` — shows the active deployment and its upload time.
- **UI check:** open the wizard URL — the Persian step-1 interface must load and ask for a Cloudflare API token.
- **Behavior smoke checks** for the current version (all must hold):

  | Probe | Expected result |
  |---|---|
  | `GET /api/user` | `403` — "this Cloudflare API path is not used by the wizard" (proxy allowlist live) |
  | 61 rapid requests from one IP | `429` — "too many requests…" (per-IP rate limit live) |
  | `GET /api/user/tokens/verify` with a bogus token | `400` JSON with Cloudflare error code `10000` (errors passed through unchanged) |
  | `GET /release` | the latest `worker.js` of [flash-panel](https://github.com/CheginiSoroush/flash-panel) (release proxy live) |

## Before every deploy

Run the test suite (zero dependencies, Node ≥ 20 — uses the built-in `node:test` runner):

```bash
node --test test/identity-entropy.test.mjs test/worker-routing.test.mjs test/wizard-flow.test.mjs
```

All 15 tests must pass before publishing a new version.

## Notes

- The root `index.html` is a legacy redirect page; it is **not** part of the deployment (`wrangler.jsonc` serves `public/` as assets).
- Hosting the wizard on a custom domain (instead of `*.workers.dev`) is done in the Cloudflare dashboard: **Workers → flash-wizard → Settings → Domains & Routes**.
- Secrets hygiene: the wizard is designed never to store or log user tokens; if an operator's `wrangler` OAuth token or API token was ever exposed, rotate it at the same dashboard page.
