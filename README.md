<div align="center">

# 🪄 Flash Wizard

**Deploy Flash Panel on your Cloudflare account in 60 seconds — no CLI needed.**

[🇮🇷 فارسی](README_fa.md)

![Workers](https://img.shields.io/badge/Platform-Cloudflare%20Workers-F38020?style=flat-square&logo=cloudflare)
![License](https://img.shields.io/badge/License-GPL--3.0-blue?style=flat-square)

</div>

---

Flash Wizard is a browser-based deployment tool for [Flash Panel](https://github.com/CheginiSoroush/flash-panel). It handles everything — KV creation, worker upload, custom domain attachment — with just an API token.

## ✨ How It Works

```
Browser → Flash Wizard server → Cloudflare API
   ↓              ↓                    ↓
 Token     (passes through,     (your panel
 input      not stored/logged)   gets deployed)
```

**Security model — please read:** Because Cloudflare's API does not accept direct cross-origin browser requests, your API token is sent **through this wizard's server** to reach Cloudflare. The server code (open source, `src/worker.js`) does not store or log your token — it only forwards the exact API calls the wizard needs — but you are still trusting the operator of the hosted instance while your token passes through. Your token is also embedded in the panel deployed to **your own** Cloudflare account, so the panel can manage itself. For maximum privacy, self-host the wizard (see *For Developers* below) or deploy Flash Panel manually, and use a token scoped to **Edit Cloudflare Workers** only.

**How the proxy is constrained** (`src/worker.js`):

- **Allowlist:** only the exact **8 method + path combinations** the wizard itself uses are forwarded (verify token, list accounts/zones/scripts, create KV, upload worker, attach domain, patch script settings); everything else is rejected with `403` before reaching Cloudflare.
- **Same-origin only:** cross-origin requests are rejected with `403`; no CORS header is returned.
- **Rate limit:** 60 requests/minute per IP (in-memory, per-isolate — an abuse brake, not a guaranteed global limit), then `429`.
- **No storage, no logging:** the worker keeps no copy of your token and has no logging of it; the `Authorization` header is passed only to `api.cloudflare.com`.

## 🚀 Quick Start

1. Open **[Flash Wizard](https://flash-wizard.imsoroush.workers.dev/)**
2. Create an API token ([here](https://dash.cloudflare.com/profile/api-tokens) — template: **Edit Cloudflare Workers**)
3. Select your domain
4. Click **Install** 🚀

> ⚠️ **Prerequisites:** A domain added to your Cloudflare account. Custom domains protect your account from automated abuse reports on `*.workers.dev`.

## ✨ Features

| | |
|---|---|
| 🪄 **60-second deploy** | Token → Domain → Done |
| 🔒 **Token not stored** | Passes through the wizard server to Cloudflare; never stored or logged (self-host for full privacy) |
| 🌐 **Custom domain only** | No workers.dev exposure |
| ⚠️ **Overwrite protection** | Warns before replacing existing workers |
| 🇮🇷 **Persian RTL interface** | Built for Persian users |
| 🔐 **Secure by default** | workers.dev route auto-disabled |
| 🛡️ **Constrained proxy** | Only 8 allowlisted API calls, same-origin only, 60 req/min per IP |
| 🎲 **Strong panel identity** | Trojan password 120 bits, secret path 128 bits (CSPRNG) |
| ✅ **E2E-tested** | Full wizard run + routing/security suite — 15/15 tests |

## 🛠️ For Developers

```bash
git clone https://github.com/CheginiSoroush/flash-wizard.git
cd flash-wizard
npm install
npx wrangler deploy
```

🧪 **Tests:** `node --test test/identity-entropy.test.mjs test/worker-routing.test.mjs test/wizard-flow.test.mjs` — a full end-to-end wizard run against a mocked Cloudflare API (runtime-generated test token, never printed or committed), plus proxy allowlist / same-origin / rate-limit and identity-entropy suites. 15/15 passing.

📄 **Deployment is manual** (no CI/CD in this repo) — step-by-step guide with verification checks: [DEPLOY.md](DEPLOY.md) · [🇮🇷 فارسی](DEPLOY_fa.md)

## 📖 Credits

- **Panel:** [Flash Panel](https://github.com/CheginiSoroush/flash-panel)
- **Original project:** [BPB-Worker-Panel](https://github.com/bia-pain-bache/BPB-Worker-Panel)
- **License:** [GPL-3.0](LICENSE)
