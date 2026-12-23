// Prabin's Shop: a tiny demo store that creates orders through the Elites order API.
//
// The browser page never sees the API keys. It calls this server, and this
// server calls Elites with the keys from config.json; that is how real vendor
// software should do it.
//
//   node server.js          then open http://localhost:5050
//
// No dependencies: Node 18+ (built-in fetch).
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const CONFIG_PATH = path.join(__dirname, "config.json");
const config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
const PORT = Number(process.env.PORT || config.port || 5050);
const PUBLIC_DIR = path.join(__dirname, "public");

// Webhooks received from Elites (kept in memory, newest first).
const webhookEvents = [];

const send = (res, status, body, type = "application/json") => {
  res.writeHead(status, { "Content-Type": type });
  res.end(type === "application/json" ? JSON.stringify(body) : body);
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 1e6) req.destroy();
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });

// Create orders: forwards { orders: [...] } to Elites with the shop's keys.
async function createOrders(req, res) {
  let payload;
  try {
    payload = JSON.parse(await readBody(req));
  } catch {
    return send(res, 400, { success: false, message: "Invalid JSON" });
  }
  const started = Date.now();
  try {
    const response = await fetch(`${config.elitesApiBase}/create-new-order`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": config.publicKey,
        "X-Auth-Token": config.secretKey,
        // Server software must send Origin itself; it has to be one an Elites
        // admin registered for this vendor.
        Origin: config.origin,
      },
      body: JSON.stringify({ orders: payload.orders || [] }),
    });
    const text = await response.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = { raw: text.slice(0, 2000) };
    }
    send(res, 200, {
      elitesStatus: response.status,
      retryAfter: response.headers.get("retry-after"),
      ms: Date.now() - started,
      body,
    });
  } catch (error) {
    send(res, 502, { elitesStatus: null, body: { message: `Could not reach Elites: ${error.message}` } });
  }
}

// Check X-Elites-Signature exactly as the Elites docs describe.
function verifySignature(rawBody, headers) {
  if (!config.webhookSecret) return { ok: false, reason: "webhookSecret not set in config.json" };
  const timestamp = headers["x-elites-timestamp"];
  const received = String(headers["x-elites-signature"] || "").replace(/^sha256=/, "");
  const expected = crypto
    .createHmac("sha256", config.webhookSecret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  const fresh = Math.abs(Date.now() - Number(timestamp)) < 5 * 60 * 1000;
  const match =
    received.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(received), Buffer.from(expected));
  if (!match) return { ok: false, reason: "signature does not match" };
  if (!fresh) return { ok: false, reason: "timestamp older than 5 minutes" };
  return { ok: true };
}

// Receives order status updates. Elites only sends to a public https URL, so
// expose this port with a tunnel (e.g. ngrok) and save
// https://<tunnel>/webhook as the webhook URL in the client portal.
async function receiveWebhook(req, res) {
  const rawBody = await readBody(req);
  const check = verifySignature(rawBody, req.headers);
  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    body = rawBody;
  }
  webhookEvents.unshift({ receivedAt: new Date().toISOString(), verified: check.ok, reason: check.reason || null, body });
  webhookEvents.length = Math.min(webhookEvents.length, 50);
  if (!check.ok) return send(res, 401, { ok: false });
  send(res, 200, { ok: true });
}

function serveStatic(req, res) {
  const urlPath = req.url.split("?")[0];
  const file = path.normalize(path.join(PUBLIC_DIR, urlPath === "/" ? "index.html" : urlPath));
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, "Forbidden", "text/plain");
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, "Not found", "text/plain");
    const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };
    send(res, 200, data, types[path.extname(file)] || "application/octet-stream");
  });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "POST" && req.url === "/api/orders") return await createOrders(req, res);
    if (req.method === "POST" && req.url === "/webhook") return await receiveWebhook(req, res);
    if (req.method === "GET" && req.url === "/api/webhook-events") return send(res, 200, webhookEvents);
    if (req.method === "GET" && req.url === "/api/info") {
      return send(res, 200, {
        elitesApiBase: config.elitesApiBase,
        origin: config.origin,
        publicKey: config.publicKey,
        secretKeyMasked: config.secretKey ? `sk_live_••••${config.secretKey.slice(-4)}` : "(missing)",
        webhookSecretSet: Boolean(config.webhookSecret),
      });
    }
    if (req.method === "GET") return serveStatic(req, res);
    send(res, 405, "Method not allowed", "text/plain");
  } catch (error) {
    send(res, 500, { message: error.message });
  }
});

// Only reachable from this machine unless you tunnel it.
server.listen(PORT, "127.0.0.1", () => {
  console.log(`Prabin's Shop demo running at http://localhost:${PORT}`);
  console.log(`Calling Elites at ${config.elitesApiBase} as Origin ${config.origin}`);
});
