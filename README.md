# Prabin's Shop: Elites order API demo

A small local store that creates orders on **Prabin's Shop** (vendor `680492361f23baccac69f311`)
through the Elites vendor order API, and shows the status webhooks Elites sends back.

This folder is in `.gitignore` because `config.json` holds the shop's real secret key. Don't commit it or share it.

## How it works

```
browser (public/index.html)  →  local server (server.js, holds the keys)  →  Elites API
```

The page never sees the API keys. The local server adds `X-API-Key`, `X-Auth-Token` and `Origin`,
which is how real vendor software should call the API.

## Run

Needs Node 18 or newer. There's nothing to install.

```bash
cd prabins-shop-demo
node server.js
# open http://localhost:5050
```

## Before the first order works

1. **Deploy** the API changes to the server named in `config.json` → `elitesApiBase`
   (production by default; for dev, change it to `https://dev-api.eliteslogistics.com.np/api/v1/integration/providers`).
2. **Allow the origin.** In the admin portal, open Vendors → Prabin's Shop → Update Vendor → API Access,
   add the same value as `config.json` → `origin` (default `https://prabinshop.example.com`), then click **Save API Access**.
   Until you do, Elites answers `403 Origin not allowed`.

## config.json

| Key | Meaning |
|---|---|
| `elitesApiBase` | Base URL of the Elites order API |
| `publicKey` / `secretKey` | The shop's keys (if you regenerate the secret key in the client portal, paste the new one here) |
| `origin` | `Origin` header sent with every request; must be on the shop's allowlist |
| `webhookSecret` | From the client portal (Settings → API & Webhook Settings); used to verify webhooks |
| `port` | Local port (default 5050) |

## Receiving status webhooks (optional)

Elites only sends webhooks to a public `https` URL, so expose the local server through a tunnel:

```bash
ngrok http 5050
```

Then, in the client portal (logged in as Prabin's Shop), save `https://<your-tunnel>/webhook` as the webhook URL,
copy the **webhook secret** into `config.json` → `webhookSecret`, and restart `node server.js`.
Change an order's status in the admin portal; it appears under "Status webhooks received" with its signature check.

## Limits

20 requests per minute. 30 requests within 30 seconds **blocks** the shop's API until a SuperAdmin unblocks it,
so put several orders in one batch (up to 100 per request) instead of sending them one by one.
