// CSP script-src (CSP_SCRIPT_SRC wrangler var):
//   unset / anything else -> no script-src of either kind (the default). The
//                            enforced header still carries base-uri,
//                            object-src, frame-src, frame-ancestors and
//                            form-action on every response.
//   "enforce"             -> script-src joins the enforced header, by an
//                            explicit per-site decision.
// The default used to be Content-Security-Policy-Report-Only with no report
// endpoint: it enforced nothing, reported nowhere, and every browser logged a
// console error about it on every page, which the QA tester reported as the
// site's defect (Mashup Creator run_0a7bd2d5-2e9-infra-qa, 2026-11-14).
// Enforcing by default is not safe yet: the sites' ad and analytics tags load
// scripts the allowlist cannot foresee, and a blocked script is a broken tool
// or lost revenue that nothing on the page reports.
// The enforce allowlist comes from dist/__shipsite/csp.json (written by the
// postbuild generate-csp-manifest.mjs): per-route sha256 hashes for inline
// scripts plus the sanctioned external script hosts, with 'wasm-unsafe-eval'
// and blob: for the in-browser tools (WebAssembly decoders, blob-URL workers
// and audio worklets). A missing manifest or an unmapped route fails open: no
// script-src is sent for that response, with a console note so the gap is
// observable.
const cspManifestCache = new WeakMap();

// The site's analytics report through its own Content-Security-Policy. A
// feature that reaches another host (sign-in, payments, a model download)
// adds that host to the header's connect-src or script-src; the measurement
// hosts stay beside it, whatever else the header names. Pitch Changer
// (2026-12-10): the build that turned sign-in on wrote `connect-src 'self'`
// plus Google's sign-in hosts, and every GA4 and Plausible hit was refused
// while the page still carried both tags. withMeasurementHosts runs on the
// final header, so the header can grow anywhere above it. A directive the
// header leaves out allows everything already; with default-src only, the
// directive is spelled out from it. Must stay a superset of what
// shared/measurement-csp.ts reads on the live page.
const MEASUREMENT_SCRIPT_HOSTS = [
  "https://www.googletagmanager.com", "https://*.googletagmanager.com",
  "https://www.google-analytics.com", "https://*.google-analytics.com",
  "https://www.clarity.ms", "https://*.clarity.ms",
  "https://static.cloudflareinsights.com",
  "https://plausible.io",
];
const MEASUREMENT_CONNECT_HOSTS = [
  ...MEASUREMENT_SCRIPT_HOSTS,
  "https://*.analytics.google.com", "https://www.google.com",
  "https://cloudflareinsights.com",
];

/** `policy` with the measurement hosts (plus `extraHosts`: the site's own Plausible and ad hosts from csp.json) in its connect-src and script-src. */
export function withMeasurementHosts(policy, extraHosts = []) {
  const parts = String(policy ?? "").split(";").map((part) => part.trim()).filter(Boolean);
  const named = (name) => parts.findIndex((part) => part.split(/\s+/)[0].toLowerCase() === name);
  const fallback = named("default-src");
  for (const [directive, hosts] of [["connect-src", MEASUREMENT_CONNECT_HOSTS], ["script-src", MEASUREMENT_SCRIPT_HOSTS]]) {
    let at = named(directive);
    if (at < 0) {
      if (fallback < 0) continue;
      parts.push(`${directive} ${parts[fallback].split(/\s+/).slice(1).join(" ")}`.trim());
      at = parts.length - 1;
    }
    const [name, ...sources] = parts[at].split(/\s+/);
    const kept = sources.filter((source) => source.toLowerCase() !== "'none'");
    const have = new Set(kept.map((source) => source.toLowerCase()));
    const added = [...hosts, ...extraHosts.filter((host) => /^https:\/\/[a-z0-9*.-]+$/i.test(String(host)))].filter((host) => !have.has(host.toLowerCase()) && have.add(host.toLowerCase()));
    if (!added.length && kept.length === sources.length) continue;
    parts[at] = [name, ...(kept.length || added.length ? [...kept, ...added] : ["'none'"])].join(" ");
  }
  return parts.join("; ");
}

function loadCspManifest(env, requestUrl) {
  let cached = cspManifestCache.get(env.ASSETS);
  if (!cached) {
    cached = env.ASSETS.fetch(new URL("/__shipsite/csp.json", requestUrl))
      .then(async (response) => {
        if (!response.ok) throw new Error(`status_${response.status}`);
        const manifest = await response.json();
        if (!manifest || typeof manifest !== "object" || typeof manifest.routes !== "object" || manifest.routes === null) {
          throw new Error("malformed_manifest");
        }
        return manifest;
      })
      .catch((error) => {
        console.warn(`csp-manifest-unavailable: withholding script-src (fail-open): ${error?.message ?? error}`);
        return null;
      });
    cspManifestCache.set(env.ASSETS, cached);
  }
  return cached;
}

// Request pathname -> manifest route key. Must stay behavior-identical to
// routeKeyForDistPath in scripts/generate-csp-manifest.mjs.
export function cspRouteKey(pathname) {
  let path = pathname;
  if (path.endsWith("/index.html")) path = path.slice(0, -"/index.html".length);
  else if (path.endsWith(".html")) path = path.slice(0, -".html".length);
  while (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return path === "" ? "/" : path;
}

// huggingface.co answers a model download whose Referer is a *.workers.dev
// page with a 404 and no CORS header, while the same request with no Referer,
// or with a custom-domain or pages.dev Referer, gets its CDN redirect and
// Access-Control-Allow-Origin (measured 2026-11-17). Under
// strict-origin-when-cross-origin every preview's on-device model failed to
// load and the tool fell back silently (Mashup Creator HTDemucs). A page on
// workers.dev (previews, dev Workers, a site with no domain yet) therefore
// sends no Referer off its own origin; a site on its own domain keeps the
// default policy, so ad networks, partners' referral reports and API keys
// restricted by referrer still see where the visitor came from. Must stay
// behavior-identical to referrerPolicyFor in worker.backend.mjs.
export function referrerPolicyFor(requestUrl) {
  let host = "";
  try { host = new URL(requestUrl).hostname.toLowerCase(); } catch { /* unparsable: strictest */ return "same-origin"; }
  return host === "workers.dev" || host.endsWith(".workers.dev") ? "same-origin" : "strict-origin-when-cross-origin";
}

// Search hygiene the asset layer leaves out (claude-seo audit of Beat Maker,
// 2026-11-18). Must stay behavior-identical to the same functions in
// worker.backend.mjs.
// - A visitor or crawler on plain http is sent to https once, permanently.
//   HSTS only works after a first https visit, and http answered 200, so
//   every page also existed at a second, insecure URL. Local hosts
//   (wrangler dev, the local stack) keep http.
export function httpsRedirectFor(requestUrl) {
  let url;
  try { url = new URL(requestUrl); } catch { return null; }
  if (url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || /^[\d.]+$/.test(host) || host.startsWith("[")) return null;
  url.protocol = "https:";
  return url.toString();
}

// - A page or crawler request is moved with 301. Any other method (a
//   webhook or form POST sent to http) gets 308, because a 301 lets the
//   client resend it as a GET without its body.
export function httpsRedirectStatus(method) {
  return method === "GET" || method === "HEAD" ? 301 : 308;
}

// - The asset layer's trailing-slash redirect (/pricing -> /pricing/) is a
//   307, which says "temporary"; the slash URL is the canonical one for
//   good, so the redirect says so (308 keeps the method like 307 does).
export function permanentRedirectStatus(status) {
  return status === 307 ? 308 : status;
}

// - Next's hashed build output (/_next/static/), and the platform files
//   emit-static-assets.mjs names by their hash (/__shipsite/static/), never
//   change under their name, yet they were served max-age=0, so every page
//   view re-checked every script and stylesheet. Hashed files are cached for
//   a year, on a 304 too, since a revalidation answer replaces the cached
//   headers.
export function cacheControlFor(pathname, status) {
  return (status === 200 || status === 304) && (pathname.startsWith("/_next/static/") || pathname.startsWith("/__shipsite/static/")) ? "public, max-age=31536000, immutable" : null;
}

export function publicHostRedirect(request, env) {
  if (env.SHIPSITE_ENVIRONMENT !== "production" || !["GET", "HEAD"].includes(request.method)) return null;
  const url = new URL(request.url);
  let site;
  try { site = new URL(env.NEXT_PUBLIC_SITE_URL); } catch { return null; }
  if (site.protocol !== "https:" || site.port || site.pathname !== "/" || url.port || url.protocol !== "https:" ||
      !site.hostname.includes(".") || /(?:^|\.)(?:workers\.dev|pages\.dev|localhost)$/.test(site.hostname)) return null;
  const twin = site.hostname.startsWith("www.") ? site.hostname.slice(4) : "www." + site.hostname;
  if (url.hostname !== twin || !/^\/(?:[a-z0-9-]+\/)*[a-z0-9-]*$|^\/(?:robots\.txt|sitemap\.xml)$/i.test(url.pathname) ||
      /\/(?:api|auth|oauth|callback|login|logout|sign-?in|sign-?up|account|billing|checkout|pay|payment|webhook|admin)(?:\/|$)/i.test(url.pathname) ||
      /(?:^|[?&])(?:code|token|state|session_id)=/i.test(url.search)) return null;
  url.hostname = site.hostname;
  return url.href;
}

// Keep only public content-addressed styles at the edge. Never substitute a
// different version for a replay, or cache the HTML of a missing asset.
async function retainedStyle(request, response, env, ctx) {
  const url = new URL(request.url);
  if (env.SHIPSITE_ENVIRONMENT !== "production" || request.method !== "GET" || url.search ||
      request.headers.has("Authorization") || request.headers.has("Range") ||
      !/^\/(?:_next\/static\/(?:chunks|css)|__shipsite\/static)\/(?:recipe\.)?[a-z0-9_-]{8,}\.css$/i.test(url.pathname)) return response;
  try {
    const cache = globalThis.caches?.default;
    if (!cache) return response;
    if (response.status === 404) {
      const old = await cache.match(url.href);
      if (old?.status === 200 && old.headers.get("X-Shipsite-Style") === "1" && /^text\/css\b/i.test(old.headers.get("Content-Type"))) return old;
    }
    if (ctx?.waitUntil && response.status === 200 && /^text\/css\b/i.test(response.headers.get("Content-Type")) &&
        !response.headers.has("Set-Cookie") && !/private|no-store/i.test(response.headers.get("Cache-Control"))) {
      const copy = new Response(response.clone().body, { headers: {
        "Content-Type": "text/css; charset=utf-8", "Cache-Control": "public, max-age=2592000, immutable", "X-Shipsite-Style": "1",
      } });
      ctx.waitUntil(cache.put(url.href, copy).catch(() => {}));
    }
  } catch { /* Cache availability never blocks asset delivery. */ }
  return response;
}

// ---- Contact form (POST /api/_site/contact) --------------------------------
const contactHits = new Map();

function contactJson(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function randomHex(n) {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function contactVisitor(request) {
  const qa = request.headers.get("x-shipsite-qa-visit");
  if (qa) return `qa:${qa}`;
  return request.headers.get("cf-connecting-ip") || "unknown";
}

/** The site's own first-party event record. Rows answer QA's "Events" probe; nothing is ever deleted here. */
function eventsJson(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

function eventHex(length) {
  const bytes = new Uint8Array(length / 2);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function handleEvents(request, env) {
  if (request.method !== "POST") return eventsJson({ ok: false, error: "method_not_allowed" }, 405);
  let body;
  try {
    body = await request.json();
  } catch {
    return eventsJson({ ok: false, error: "invalid_json" }, 400);
  }
  if (!env.DB) return eventsJson({ ok: false, error: "storage_unavailable" }, 503);
  const batch = Array.isArray(body?.events) ? body.events : [body];
  const rows = [];
  for (const item of batch.slice(0, 25)) {
    const name = String(item?.name ?? "").trim();
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(name)) continue;
    const props = item?.props;
    rows.push({
      id: "evt_" + eventHex(16),
      name,
      path: String(item?.path ?? "/").slice(0, 200),
      props: props && typeof props === "object" ? JSON.stringify(props).slice(0, 4000) : null,
      occurred_at: typeof item?.occurred_at === "string" && item.occurred_at ? item.occurred_at : new Date().toISOString(),
      sid: typeof item?.sid === "string" && /^[0-9a-f]{16}$/.test(item.sid) ? item.sid : null,
    });
  }
  if (!rows.length) return eventsJson({ ok: false, error: "invalid_input" }, 400);
  const statement = env.DB.prepare(
    "INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?, ?, ?, ?, ?, ?)",
  );
  try {
    await env.DB.batch(rows.map((row) => statement.bind(row.id, row.name, row.path, row.props, row.occurred_at, row.sid)));
  } catch {
    return eventsJson({ ok: false, error: "storage_unavailable" }, 503);
  }
  return eventsJson({ ok: true, ids: rows.map((row) => row.id) });
}

async function handleContact(request, env) {
  if (request.method !== "POST") return contactJson({ ok: false, error: "method_not_allowed" }, 405);
  const visitor = contactVisitor(request);
  const now = Date.now();
  const recent = (contactHits.get(visitor) || []).filter((ts) => now - ts < 10 * 60 * 1000);
  if (recent.length >= 5) return contactJson({ ok: false, error: "rate_limited" }, 429);
  recent.push(now);
  contactHits.set(visitor, recent);

  let body;
  try {
    body = await request.json();
  } catch {
    return contactJson({ ok: false, error: "invalid_json" }, 400);
  }
  const email = String(body?.email ?? "").trim();
  const message = String(body?.message ?? "").trim();
  const name = String(body?.name ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !message) {
    return contactJson({ ok: false, error: "invalid_input" }, 400);
  }
  if (!env.DB) return contactJson({ ok: false, error: "storage_unavailable" }, 503);
  const id = "msg_" + randomHex(16);
  const path = String(body?.path ?? "/contact/").slice(0, 200);
  const payload = JSON.stringify({
    name: name.slice(0, 200),
    email: email.slice(0, 320),
    message: message.slice(0, 5000),
  });
  const insert = () =>
    env.DB.prepare(
      "INSERT INTO shipsite_contact_messages (id, path, payload, created_at) VALUES (?, ?, ?, ?)",
    )
      .bind(id, path, payload, new Date().toISOString())
      .run();
  try {
    try {
      await env.DB.prepare(
        "CREATE TABLE IF NOT EXISTS shipsite_contact_messages (id TEXT PRIMARY KEY, path TEXT, payload TEXT, created_at TEXT)",
      ).run();
    } catch (err) {
      console.error("contact_create_table_failed", err && err.message);
    }
    try {
      await insert();
    } catch (err) {
      const msg = String((err && err.message) || err || "");
      if (/no such table/i.test(msg)) {
        await env.DB.prepare(
          "CREATE TABLE IF NOT EXISTS shipsite_contact_messages (id TEXT PRIMARY KEY, path TEXT, payload TEXT, created_at TEXT)",
        ).run();
        await insert();
      } else {
        throw err;
      }
    }
  } catch (err) {
    console.error("contact_insert_failed", err && err.message);
    return contactJson({ ok: false, error: "storage_failed" }, 500);
  }
  return contactJson({ ok: true, id }, 200);
}

// ---------------------------------------------------------------------------
// Shipsite platform modules (read-only kit, rewritten on build): broker sign-in
// and the owner-relay Stripe receiver. Mounted at the top of fetch before any
// fallback; they answer null for routes they do not own (or when unbound).
// ---------------------------------------------------------------------------
import { handleShipsiteAuth } from "./lib/shipsite-auth.mjs";
import { handleShipsiteRelay, verifyRelaySignature } from "./lib/shipsite-relay.mjs";

export { fulfillStripeEvent, buildCheckoutSessionParams, resolveCheckoutSpec };

const AUTH_JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function authJson(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...AUTH_JSON_HEADERS } });
}

function wantsBrowserNavigation(request) {
  const mode = (request.headers.get("sec-fetch-mode") || "").toLowerCase();
  if (mode === "navigate" || mode === "nested-navigate") return true;
  if (mode === "cors") return false;
  const accept = (request.headers.get("accept") || "").toLowerCase();
  return accept.includes("text/html");
}

function readCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const at = part.indexOf("=");
    if (at <= 0) continue;
    if (part.slice(0, at).trim() === name) {
      try { return decodeURIComponent(part.slice(at + 1).trim()); } catch { return part.slice(at + 1).trim(); }
    }
  }
  return "";
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------------------
// Fallback session routes. They run ONLY when handleShipsiteAuth returned null
// (broker pair unbound). They read the standard shipsite_sessions table the
// auth module writes, so sessions issued by either mode stay valid.
// ---------------------------------------------------------------------------
async function sessionRowFor(request, env) {
  const token = readCookie(request, "shipsite_session");
  if (!env.DB || !token) return null;
  let row;
  try {
    row = await env.DB.prepare(
      "SELECT id, user_sub, user_email, expires_at FROM shipsite_sessions WHERE token_hash=? LIMIT 1",
    ).bind(await sha256Hex(token)).first();
  } catch {
    return null;
  }
  if (!row) return null;
  const raw = row.expires_at;
  let expMs = typeof raw === "number" ? raw : Date.parse(String(raw || ""));
  if (typeof raw === "number" && expMs < 1e12) expMs *= 1000;
  if (!Number.isFinite(expMs) || expMs <= Date.now()) return null;
  return row;
}

async function planForSessionRow(env, row) {
  const now = Date.now();
  const email = String(row.user_email || "").toLowerCase();
  const sub = String(row.user_sub || "");
  if (env.DB && (sub || email)) {
    try {
      const conditions = [];
      const binds = [];
      if (sub) { conditions.push("user_id=? OR user_sub=?"); binds.push(`usr_${sub}`, sub); }
      if (email) { conditions.push("buyer_email=?"); binds.push(email); }
      const found = await env.DB.prepare(
        `SELECT tier FROM orders WHERE status='paid' AND (currency IS NULL OR lower(currency)='usd')
         AND (amount_paid_usd IS NULL OR amount_paid_usd > 0)
         AND (current_period_end IS NULL OR current_period_end > ?)
         AND (${conditions.join(" OR ")}) ORDER BY current_period_end DESC LIMIT 1`,
      ).bind(now, ...binds).first();
      if (found?.tier && found.tier !== "free") return { plan: String(found.tier), subscription: true };
    } catch { /* orders table not created yet */ }
    try {
      const found = await env.DB.prepare(
        "SELECT tier FROM shipsite_plans WHERE status='active' AND (client_ref=? OR client_ref=?) ORDER BY current_period_end DESC LIMIT 1",
      ).bind(String(row.id || ""), sub).first();
      if (found?.tier && found.tier !== "free") return { plan: String(found.tier), subscription: true };
    } catch { /* shipsite_plans optional */ }
  }
  return { plan: "free", subscription: false };
}

async function fallbackAuthMe(request, env) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return authJson({ error: "method_not_allowed" }, 405);
  }
  const row = await sessionRowFor(request, env);
  if (!row) return authJson({ signedIn: false }, 401);
  let name = null;
  let picture = null;
  for (const table of ["shipsite_auth_identities", "shipsite_bridge_identities"]) {
    try {
      const identity = await env.DB.prepare(`SELECT name, picture FROM ${table} WHERE user_sub=? LIMIT 1`)
        .bind(String(row.user_sub || "")).first();
      if (identity) { name = identity.name || null; picture = identity.picture || null; break; }
    } catch { /* identity table optional */ }
  }
  const { plan, subscription } = await planForSessionRow(env, row);
  return authJson({
    signedIn: true,
    user: { email: row.user_email || "", name, picture },
    plan,
    subscription,
  }, 200);
}

async function fallbackAuthLogout(request, env) {
  if (request.method !== "GET" && request.method !== "POST") {
    return authJson({ error: "method_not_allowed" }, 405);
  }
  const token = readCookie(request, "shipsite_session");
  if (env.DB && token) {
    try {
      await env.DB.prepare("DELETE FROM shipsite_sessions WHERE token_hash=?")
        .bind(await sha256Hex(token)).run();
    } catch { /* best-effort session cleanup */ }
  }
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  const headers = new Headers({ "Cache-Control": "no-store", Pragma: "no-cache" });
  headers.append("Set-Cookie", `shipsite_session=; Path=/; HttpOnly; SameSite=Lax${secure}; Max-Age=0`);
  headers.append("Set-Cookie", `shipsite_session_hint=; Path=/; SameSite=Lax${secure}; Max-Age=0`);
  if (wantsBrowserNavigation(request)) {
    headers.set("Location", new URL(request.url).origin + "/");
    return new Response(null, { status: 303, headers });
  }
  headers.set("Content-Type", "application/json");
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
}

function authConfigResponse() {
  return authJson({ sign_in_ready: false, unified_broker: true }, 200);
}

// Without a configured provider sign-in is honestly unavailable: browser
// navigation redirects home (never a dead OAuth link or a fabricated session),
// and programmatic/fetch calls receive 409 JSON.
function signInUnavailable(request) {
  if (!wantsBrowserNavigation(request)) return authJson({ error: "google_auth_not_configured" }, 409);
  return new Response(null, {
    status: 303,
    headers: {
      Location: new URL(request.url).origin + "/?sign_in=google_auth_not_configured",
      "Cache-Control": "no-store",
    },
  });
}

// ---------------------------------------------------------------------------
// Stripe fulfillment shared by /api/pay/webhook (verifies STRIPE_WEBHOOK_SECRET
// itself) and /api/pay/relay (verified by handleShipsiteRelay before calling).
// fulfillStripeEvent receives an ALREADY VERIFIED Stripe event: it never checks
// Stripe-Signature or OWNER_RELAY_SECRET. Returns {received:true} only after the
// DB batch commits; throws on database failure so callers answer 5xx.
// ---------------------------------------------------------------------------
const fulfillmentReady = new WeakMap();

const ORDER_COLS = `(id, user_id, user_sub, buyer_email, customer_id, tier, tier_id, price_id, currency, amount_cents,
  amount_paid_usd, stripe_session_id, payment_intent_id, subscription_id, invoice_id, livemode, status, paid_at,
  current_period_end, refunded_at, refund_id, project_id, created_at, updated_at)`;

async function ensureFulfillmentTables(db) {
  if (!db) throw new Error("fulfillment_db_missing");
  let pending = fulfillmentReady.get(db);
  if (!pending) {
    pending = db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        user_sub TEXT,
        buyer_email TEXT,
        customer_id TEXT,
        tier TEXT,
        tier_id TEXT,
        price_id TEXT,
        currency TEXT,
        amount_cents INTEGER,
        amount_paid_usd REAL,
        stripe_session_id TEXT,
        payment_intent_id TEXT,
        subscription_id TEXT,
        invoice_id TEXT,
        livemode INTEGER,
        status TEXT NOT NULL DEFAULT 'pending',
        paid_at INTEGER,
        current_period_end INTEGER,
        refunded_at INTEGER,
        refund_id TEXT,
        project_id TEXT,
        created_at INTEGER,
        updated_at INTEGER
      )`),
      db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_stripe_session ON orders(stripe_session_id)"),
      db.prepare("CREATE INDEX IF NOT EXISTS idx_orders_payment_intent ON orders(payment_intent_id)"),
      db.prepare("CREATE INDEX IF NOT EXISTS idx_orders_subscription ON orders(subscription_id)"),
      db.prepare("CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id)"),
      // Layout read by lib/shipsite-auth.mjs accountTier (byOrder branch).
      db.prepare(`CREATE TABLE IF NOT EXISTS plans (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        order_id TEXT NOT NULL UNIQUE,
        tier TEXT NOT NULL,
        tier_id TEXT NOT NULL,
        expires_at INTEGER,
        source TEXT NOT NULL,
        status TEXT,
        updated_at INTEGER
      )`),
      db.prepare("CREATE INDEX IF NOT EXISTS idx_plans_user ON plans(user_id)"),
      db.prepare(`CREATE TABLE IF NOT EXISTS shipsite_payment_events (
        event_id TEXT PRIMARY KEY,
        event_type TEXT NOT NULL,
        processed_at_ms INTEGER NOT NULL
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS payment_refunds (
        refund_id TEXT PRIMARY KEY,
        order_id TEXT,
        payment_intent_id TEXT,
        amount INTEGER,
        currency TEXT,
        status TEXT,
        created_at INTEGER
      )`),
    ]).then(() => undefined, (error) => { fulfillmentReady.delete(db); throw error; });
    fulfillmentReady.set(db, pending);
  }
  return pending;
}

function nonEmptyString(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function metaOf(obj) {
  const m = obj && obj.metadata;
  return m && typeof m === "object" && !Array.isArray(m) ? m : {};
}

function projectTagMatches(obj, projectId) {
  const tagged = metaOf(obj).shipsite_project_id;
  return tagged == null || tagged === "" || !projectId || String(tagged) === String(projectId);
}

async function findLocalOrder(db, keys) {
  const clauses = [
    ["id", keys.orderId], ["stripe_session_id", keys.sessionId], ["payment_intent_id", keys.paymentIntentId],
    ["subscription_id", keys.subscriptionId], ["invoice_id", keys.invoiceId],
  ].filter(([, v]) => v);
  for (const [col, value] of clauses) {
    try {
      const row = await db.prepare(`SELECT * FROM orders WHERE ${col}=? ORDER BY created_at DESC LIMIT 1`).bind(String(value)).first();
      if (row) return row;
    } catch { throw new Error("fulfillment_lookup_failed"); }
  }
  return null;
}

function eventDedupeStmt(db, event) {
  return db.prepare("INSERT OR IGNORE INTO shipsite_payment_events (event_id,event_type,processed_at_ms) VALUES (?,?,?)")
    .bind(String(event.id || `evt_local_${Date.now()}`), String(event.type || "").slice(0, 120), Date.now());
}

function sessionPeriodMs(session, subscriptionId, now) {
  const fromSub = Number(session?.subscription_details?.current_period_end);
  if (Number.isFinite(fromSub) && fromSub > 0) return Math.round(fromSub * 1000);
  const interval = metaOf(session).interval || session?.line_items?.data?.[0]?.price?.recurring?.interval;
  if (subscriptionId || session?.mode === "subscription") {
    return now + (interval === "year" ? 370 : 32) * 86400000;
  }
  return now + 365 * 86400000;
}

async function fulfillCheckoutSession(event, env, session) {
  const db = env.DB;
  const projectId = String(env.SHIPSITE_PROJECT_ID || "");
  const now = Date.now();
  const meta = metaOf(session);
  if (!projectTagMatches(session, projectId)) return { received: true, ignored: true };

  const metaOrderId = nonEmptyString(meta.order_id) || nonEmptyString(meta.shipsite_order_id) || nonEmptyString(session.client_reference_id);
  const existing = await findLocalOrder(db, { sessionId: session.id, orderId: metaOrderId && !String(metaOrderId).startsWith("cs_") ? metaOrderId : null });
  const livemode = event.livemode === true ? 1 : 0;
  const currency = String(session.currency || existing?.currency || "usd").toLowerCase();

  if (session.payment_status !== "paid") {
    // Unpaid / asynchronous payment still in flight: stays pending, no grant.
    const orderId = existing?.id || `ord_${(await sha256Hex(session.id)).slice(0, 24)}`;
    if (!existing || (existing.status !== "paid" && existing.status !== "refunded")) {
      await db.batch([
        db.prepare(
          `INSERT INTO orders (id,user_sub,buyer_email,customer_id,tier,tier_id,currency,amount_cents,stripe_session_id,subscription_id,payment_intent_id,livemode,status,project_id,created_at,updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET stripe_session_id=COALESCE(excluded.stripe_session_id,orders.stripe_session_id), updated_at=excluded.updated_at`,
        ).bind(orderId, nonEmptyString(meta.user_sub), nonEmptyString(session.customer_details?.email) || nonEmptyString(session.customer_email) || existing?.buyer_email || null,
          nonEmptyString(session.customer), nonEmptyString(meta.shipsite_tier_id) || existing?.tier_id || null, nonEmptyString(meta.shipsite_tier_id) || existing?.tier_id || null,
          currency, Number.isInteger(session.amount_total) ? session.amount_total : existing?.amount_cents ?? null, session.id,
          nonEmptyString(session.subscription) || existing?.subscription_id || null, nonEmptyString(session.payment_intent) || existing?.payment_intent_id || null,
          livemode, "pending", projectId || null, existing?.created_at || now, now),
        eventDedupeStmt(db, event),
      ]);
    }
    return { received: true, pending: true };
  }

  if (existing && Number(existing.livemode) !== livemode) return { received: true, ignored: true };
  if (existing && meta.shipsite_tier_id && existing.tier_id && String(meta.shipsite_tier_id) !== String(existing.tier_id)) {
    return { received: true, ignored: true };
  }
  if (existing && session.currency && existing.currency && currency !== String(existing.currency).toLowerCase()) {
    return { received: true, ignored: true };
  }
  if (existing && existing.amount_cents != null && Number.isInteger(session.amount_total) && session.amount_total !== Number(existing.amount_cents)) {
    return { received: true, ignored: true };
  }

  const tierId = nonEmptyString(meta.shipsite_tier_id) || nonEmptyString(existing?.tier_id) || nonEmptyString(meta.tier_id);
  if (!tierId) return { received: true, ignored: true };

  const subscriptionId = nonEmptyString(session.subscription) || existing?.subscription_id || null;
  const paymentIntentId = nonEmptyString(session.payment_intent) || existing?.payment_intent_id || null;
  const amountCents = Number.isInteger(session.amount_total) ? session.amount_total : (existing?.amount_cents ?? 0);
  const email = (nonEmptyString(session.customer_details?.email) || nonEmptyString(session.customer_email) || existing?.buyer_email || "").toLowerCase();

  let userSub = nonEmptyString(meta.user_sub) || nonEmptyString(meta.shipsite_user_sub) || nonEmptyString(existing?.user_sub);
  if (!userSub && email) {
    try {
      const sess = await db.prepare("SELECT user_sub FROM shipsite_sessions WHERE lower(user_email)=? AND user_sub IS NOT NULL ORDER BY expires_at DESC LIMIT 1").bind(email).first();
      if (sess?.user_sub) userSub = String(sess.user_sub);
    } catch { /* sessions table optional for guest checkout */ }
  }
  const userId = userSub ? (userSub.startsWith("usr_") ? userSub : `usr_${userSub}`) : (existing?.user_id || `guest_${(await sha256Hex(email || session.id)).slice(0, 24)}`);
  const cleanSub = userSub ? userSub.replace(/^usr_/, "") : null;

  if (existing?.status === "refunded") {
    await eventDedupeStmt(db, event).run();
    return { received: true, duplicate: true };
  }

  const orderId = existing?.id || (metaOrderId && !String(metaOrderId).startsWith("cs_") ? String(metaOrderId) : `ord_${(await sha256Hex(session.id)).slice(0, 24)}`);
  const periodEnd = existing?.current_period_end && existing.current_period_end > now
    ? existing.current_period_end : sessionPeriodMs(session, subscriptionId, now);
  const priceId = nonEmptyString(session.price_id) || nonEmptyString(meta.price_id) || nonEmptyString(session.line_items?.data?.[0]?.price?.id) || existing?.price_id || null;

  await db.batch([
    db.prepare(
      `INSERT INTO orders ${ORDER_COLS}
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         user_id=excluded.user_id, user_sub=excluded.user_sub, buyer_email=COALESCE(excluded.buyer_email,orders.buyer_email),
         customer_id=COALESCE(excluded.customer_id,orders.customer_id), tier=excluded.tier, tier_id=excluded.tier_id,
         price_id=COALESCE(excluded.price_id,orders.price_id), currency=excluded.currency, amount_cents=excluded.amount_cents,
         amount_paid_usd=excluded.amount_paid_usd, stripe_session_id=COALESCE(excluded.stripe_session_id,orders.stripe_session_id),
         payment_intent_id=COALESCE(excluded.payment_intent_id,orders.payment_intent_id),
         subscription_id=COALESCE(excluded.subscription_id,orders.subscription_id),
         livemode=excluded.livemode, status='paid', paid_at=COALESCE(orders.paid_at,excluded.paid_at),
         current_period_end=excluded.current_period_end, project_id=excluded.project_id, updated_at=excluded.updated_at`,
    ).bind(orderId, userId, cleanSub, email || null, nonEmptyString(session.customer) || existing?.customer_id || null,
      tierId, tierId, priceId, currency, amountCents, currency === "usd" ? amountCents / 100 : null, session.id,
      paymentIntentId, subscriptionId, existing?.invoice_id || null, livemode, "paid", now, periodEnd, null, null, projectId || null,
      existing?.created_at || now, now),
    db.prepare(
      `INSERT INTO plans (id,user_id,order_id,tier,tier_id,expires_at,source,status,updated_at)
       VALUES (?,?,?,?,?,?, 'stripe_verified', 'active', ?)
       ON CONFLICT(order_id) DO UPDATE SET user_id=excluded.user_id, tier=excluded.tier, tier_id=excluded.tier_id,
         expires_at=excluded.expires_at, source='stripe_verified', status='active', updated_at=excluded.updated_at`,
    ).bind(`plan_${orderId}`, userId, orderId, tierId, tierId, periodEnd, now),
    eventDedupeStmt(db, event),
  ]);
  return { received: true };
}

async function fulfillInvoicePaid(event, env, invoice) {
  const db = env.DB;
  const meta = metaOf(invoice);
  if (!projectTagMatches(invoice, env.SHIPSITE_PROJECT_ID)) return { received: true, ignored: true };
  const subMeta = metaOf(invoice.subscription_details || invoice.parent?.subscription_details || {});
  const subscriptionId = nonEmptyString(invoice.subscription) || nonEmptyString(subMeta.id) || null;
  const metaOrderId = nonEmptyString(meta.order_id) || nonEmptyString(subMeta.metadata?.order_id);
  const existing = await findLocalOrder(db, {
    orderId: metaOrderId, subscriptionId,
    paymentIntentId: nonEmptyString(invoice.payment_intent), invoiceId: nonEmptyString(invoice.id),
  });
  if (!existing) return { received: true, ignored: true };

  const now = Date.now();
  const lineEnd = Number(invoice.lines?.data?.[0]?.period?.end);
  const stmts = [];
  if (invoice.billing_reason === "subscription_cycle") {
    const nextEnd = Number.isFinite(lineEnd) && lineEnd > 0 ? Math.round(lineEnd * 1000) : Number(existing.current_period_end || now) + 32 * 86400000;
    if (existing.status !== "refunded" && existing.status !== "canceled") {
      stmts.push(db.prepare("UPDATE orders SET current_period_end=?, invoice_id=COALESCE(?,invoice_id), updated_at=? WHERE id=?")
        .bind(nextEnd, nonEmptyString(invoice.id), now, existing.id));
      stmts.push(db.prepare("UPDATE plans SET expires_at=?, status='active', updated_at=? WHERE order_id=? AND source='stripe_verified'")
        .bind(nextEnd, now, existing.id));
    }
  } else if (invoice.id) {
    stmts.push(db.prepare("UPDATE orders SET invoice_id=?, updated_at=? WHERE id=?").bind(invoice.id, now, existing.id));
  }
  if (!stmts.length) return { received: true };
  stmts.push(eventDedupeStmt(db, event));
  await db.batch(stmts);
  return { received: true };
}

async function fulfillSubscriptionEvent(event, env, sub) {
  const db = env.DB;
  const meta = metaOf(sub);
  if (!projectTagMatches(sub, env.SHIPSITE_PROJECT_ID)) return { received: true, ignored: true };
  const metaOrderId = nonEmptyString(meta.order_id) || nonEmptyString(sub.client_reference_id);
  const existing = await findLocalOrder(db, {
    subscriptionId: nonEmptyString(sub.id), orderId: metaOrderId && !String(metaOrderId).startsWith("cs_") ? metaOrderId : null,
  });
  if (!existing) return { received: true, ignored: true };

  const now = Date.now();
  const deleted = event.type === "customer.subscription.deleted" || sub.status === "canceled";
  const price = sub.items?.data?.[0]?.price;
  const tierFromPrice = nonEmptyString(metaOf(price).shipsite_tier_id) || existing.tier_id;
  const periodSec = Number(sub.current_period_end) || Number(sub.items?.data?.[0]?.current_period_end) || Number(sub.cancel_at) || 0;
  const periodEnd = periodSec > 0 ? Math.round(periodSec * 1000) : (existing.current_period_end || now + 32 * 86400000);
  const stmts = [];

  if (deleted) {
    stmts.push(db.prepare("UPDATE orders SET status='canceled', subscription_id=COALESCE(?,subscription_id), updated_at=? WHERE id=?")
      .bind(nonEmptyString(sub.id), now, existing.id));
    stmts.push(db.prepare("DELETE FROM plans WHERE order_id=?").bind(existing.id));
  } else if (["unpaid", "incomplete_expired", "paused"].includes(String(sub.status))) {
    stmts.push(db.prepare("UPDATE orders SET status='unpaid', current_period_end=?, updated_at=? WHERE id=?")
      .bind(periodEnd, now, existing.id));
    stmts.push(db.prepare("DELETE FROM plans WHERE order_id=?").bind(existing.id));
  } else {
    // active / trialing / past_due keep access until the paid period ends; a
    // cancel_at_period_end flag keeps access until that same end time.
    stmts.push(db.prepare("UPDATE orders SET tier=?, tier_id=?, price_id=COALESCE(?,price_id), subscription_id=COALESCE(?,subscription_id), current_period_end=?, updated_at=? WHERE id=?")
      .bind(tierFromPrice, tierFromPrice, nonEmptyString(price?.id), nonEmptyString(sub.id), periodEnd, now, existing.id));
    if (existing.status === "paid" && existing.currency === "usd" && Number(existing.amount_paid_usd) > 0) {
      stmts.push(db.prepare(
        `INSERT INTO plans (id,user_id,order_id,tier,tier_id,expires_at,source,status,updated_at)
         VALUES (?,?,?,?,?,?, 'stripe_verified', 'active', ?)
         ON CONFLICT(order_id) DO UPDATE SET tier=excluded.tier, tier_id=excluded.tier_id, expires_at=excluded.expires_at, status='active', updated_at=excluded.updated_at`,
      ).bind(`plan_${existing.id}`, existing.user_id, existing.id, tierFromPrice, tierFromPrice, periodEnd, now));
    }
  }
  stmts.push(eventDedupeStmt(db, event));
  await db.batch(stmts);
  return { received: true };
}

async function fulfillRefundEvent(event, env, obj) {
  const db = env.DB;
  if (!projectTagMatches(obj, env.SHIPSITE_PROJECT_ID)) return { received: true, ignored: true };
  const isCharge = event.type === "charge.refunded";
  const meta = metaOf(obj);
  const paymentIntentId = nonEmptyString(obj.payment_intent);
  const metaOrderId = nonEmptyString(meta.order_id) || nonEmptyString(meta.shipsite_order_id);
  const invoiceId = nonEmptyString(obj.invoice);
  const chargeAmount = Number(obj.amount);
  const chargeRefundedAmount = Number(obj.amount_refunded);
  const chargeFullRefund = isCharge && (obj.refunded === true || (Number.isFinite(chargeAmount) && chargeAmount > 0 && Number(chargeRefundedAmount) >= chargeAmount));

  const rawList = isCharge && Array.isArray(obj.refunds?.data) && obj.refunds.data.length
    ? obj.refunds.data
    : [obj];
  const now = Date.now();
  const stmts = [];

  for (const entry of rawList) {
    const refundId = nonEmptyString(entry.id) || (isCharge ? `${obj.id}_${entry.amount || 0}` : null);
    if (!refundId) continue;
    const status = String(entry.status || (isCharge ? "succeeded" : "pending"));
    if (status === "failed" || status === "canceled" || status === "requires_action") continue;
    if (!isCharge && status !== "succeeded") continue; // pending refunds do not revoke

    const seen = await db.prepare("SELECT refund_id FROM payment_refunds WHERE refund_id=?").bind(refundId).first();
    if (seen) continue;

    const pi = nonEmptyString(entry.payment_intent) || paymentIntentId;
    let order = await findLocalOrder(db, { orderId: metaOrderId, paymentIntentId: pi, invoiceId });
    if (!order && entry.metadata?.order_id) order = await findLocalOrder(db, { orderId: entry.metadata.order_id });
    if (order && pi && order.payment_intent_id && String(order.payment_intent_id) !== String(pi)) order = null;

    const entryAmount = Number.isFinite(Number(entry.amount)) ? Number(entry.amount) : (Number(obj.amount_refunded) || 0);
    if (!order) {
      // Logged, never silently dropped.
      console.error("stripe_refund_unmatched_order", refundId, pi || "", obj.id || "");
      stmts.push(db.prepare(
        "INSERT OR IGNORE INTO payment_refunds (refund_id,order_id,payment_intent_id,amount,currency,status,created_at) VALUES (?,NULL,?,?,?,?,?)",
      ).bind(refundId, pi, entryAmount, String(entry.currency || obj.currency || "usd").toLowerCase(), "unmatched", now));
      continue;
    }

    let full = chargeFullRefund;
    if (!full && Number(order.amount_cents) > 0) {
      const prior = await db.prepare("SELECT COALESCE(SUM(amount),0) AS total FROM payment_refunds WHERE order_id=?").bind(order.id).first();
      full = Number(prior?.total || 0) + entryAmount >= Number(order.amount_cents);
    }
    stmts.push(db.prepare(
      "INSERT OR IGNORE INTO payment_refunds (refund_id,order_id,payment_intent_id,amount,currency,status,created_at) VALUES (?,?,?,?,?,?,?)",
    ).bind(refundId, order.id, pi, entryAmount, String(entry.currency || obj.currency || order.currency || "usd").toLowerCase(), "succeeded", now));
    if (full) {
      stmts.push(db.prepare("UPDATE orders SET status='refunded', refunded_at=?, refund_id=?, updated_at=? WHERE id=?")
        .bind(now, refundId, now, order.id));
      stmts.push(db.prepare("DELETE FROM plans WHERE order_id=?").bind(order.id));
    }
  }

  stmts.push(eventDedupeStmt(db, event));
  await db.batch(stmts);
  return { received: true };
}

async function fulfillStripeEvent(event, env) {
  if (!event || typeof event !== "object" || Array.isArray(event)) throw new Error("invalid_event");
  if (!env?.DB) throw new Error("fulfillment_db_missing");
  await ensureFulfillmentTables(env.DB);

  if (event.id) {
    const seen = await env.DB.prepare("SELECT event_id FROM shipsite_payment_events WHERE event_id=? LIMIT 1").bind(String(event.id)).first();
    if (seen) return { received: true, duplicate: true };
  }

  const type = String(event.type || "");
  const object = event.data?.object;
  if (!object || typeof object !== "object") return { received: true, ignored: true };

  if (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") {
    return fulfillCheckoutSession(event, env, object);
  }
  if (type === "invoice.paid") return fulfillInvoicePaid(event, env, object);
  if (type === "customer.subscription.created" || type === "customer.subscription.updated" || type === "customer.subscription.deleted") {
    return fulfillSubscriptionEvent(event, env, object);
  }
  if (type === "charge.refunded" || type === "refund.created" || type === "refund.updated") {
    return fulfillRefundEvent(event, env, object);
  }
  // Unrelated notifications are acknowledged without side effects.
  return { received: true };
}

async function handlePayWebhook(request, env) {
  if (request.method !== "POST") return authJson({ error: "method_not_allowed" }, 405);
  const secret = typeof env.STRIPE_WEBHOOK_SECRET === "string" ? env.STRIPE_WEBHOOK_SECRET : "";
  if (secret.length < 32) return authJson({ error: "webhook_secret_not_configured" }, 503);
  const raw = await request.text();
  if (!(await verifyRelaySignature(request.headers.get("stripe-signature"), raw, secret))) {
    return authJson({ error: "invalid_signature" }, 401);
  }
  let event;
  try { event = JSON.parse(raw); } catch { return authJson({ error: "invalid_json" }, 400); }
  if (!event || typeof event !== "object" || Array.isArray(event)) return authJson({ error: "invalid_json" }, 400);
  try {
    const result = await fulfillStripeEvent(event, env);
    return authJson(result && result.received === true ? result : { received: true }, 200);
  } catch (error) {
    console.error("stripe_webhook_fulfillment_failed", error && error.message);
    return authJson({ error: "fulfillment_failed" }, 500);
  }
}

async function handlePayPlan(request, env) {
  if (request.method !== "GET") return authJson({ error: "method_not_allowed" }, 405);
  const row = await sessionRowFor(request, env);
  if (!row) return authJson({ plan: "free", tier: "free", subscription: false, signedIn: false }, 200);
  const { plan, subscription } = await planForSessionRow(env, row);
  return authJson({ plan, tier: plan, subscription, signedIn: true }, 200);
}

// Pure offline-checkout mapping used by local harness tests; no network and
// never enables public sales (pricing release_authority.public_sales is false).
function resolveCheckoutSpec(plans, request) {
  const list = Array.isArray(plans) ? plans : [];
  const tierId = String(request?.tierId || "");
  const plan = list.find((p) => p && (p.tier_id === tierId || p.id === tierId));
  if (!plan) { const e = new Error("unknown_plan"); e.code = "unknown_plan"; throw e; }
  const interval = String(request?.interval || plan.interval || plan.period || "");
  const planIntervals = Array.isArray(plan.intervals) ? plan.intervals.map(String) : [String(plan.interval || plan.period || "")];
  if (!interval || (request?.interval && !planIntervals.includes(String(request.interval)))) {
    const e = new Error("wrong_interval"); e.code = "wrong_interval"; throw e;
  }
  const priceMap = plan.prices && typeof plan.prices === "object" ? plan.prices : {};
  const priceId = String(request?.priceId || priceMap[interval] || plan.price_id || "");
  if (!priceId) { const e = new Error("missing_price"); e.code = "missing_price"; throw e; }
  return { tierId: String(plan.tier_id || plan.id), interval, priceId, mode: interval === "month" || interval === "year" ? "subscription" : "payment" };
}

function buildCheckoutSessionParams(spec, { projectId, orderId, origin, customerEmail }) {
  const params = new URLSearchParams();
  params.set("mode", spec.mode);
  params.set("line_items[0][price]", spec.priceId);
  params.set("line_items[0][quantity]", "1");
  params.set("client_reference_id", orderId);
  params.set("success_url", `${origin}/?checkout=success`);
  params.set("cancel_url", `${origin}/?checkout=cancel`);
  if (customerEmail) params.set("customer_email", customerEmail);
  const metaPairs = [["shipsite_project_id", projectId], ["order_id", orderId], ["shipsite_tier_id", spec.tierId]];
  for (const [k, v] of metaPairs) params.set(`metadata[${k}]`, v);
  const holder = spec.mode === "subscription" ? "subscription_data" : "payment_intent_data";
  for (const [k, v] of metaPairs) params.set(`${holder}[metadata][${k}]`, v);
  return params;
}


export default {
  async fetch(request, env, ctx) {
    const pathname = new URL(request.url).pathname;
    // Platform auth + payment relay first: when the bridge bindings exist the
    // modules own these routes; unbound they return null and the site's own
    // fallbacks below answer (instant rollback by removing the bindings).
    const authResponse = await handleShipsiteAuth(request, env, { projectId: env.SHIPSITE_PROJECT_ID });
    if (authResponse) return authResponse;
    const relayResponse = await handleShipsiteRelay(request, env, { projectId: env.SHIPSITE_PROJECT_ID, fulfill: (event, e) => fulfillStripeEvent(event, e) });
    if (relayResponse) return relayResponse;
    if (pathname === "/api/_site/contact") return handleContact(request, env);
    if (pathname === "/api/_site/events") return handleEvents(request, env);
    if (pathname === "/api/auth/config") return authConfigResponse(request);
    if (pathname === "/api/auth/me") return fallbackAuthMe(request, env);
    if (pathname === "/api/auth/logout") return fallbackAuthLogout(request, env);
    if (pathname === "/api/auth/google/start" || pathname === "/api/auth/google/callback") return signInUnavailable(request);
    if (pathname === "/api/pay/webhook") return handlePayWebhook(request, env);
    if (pathname === "/api/pay/checkout") return authJson({ error: "sales_paused" }, 403);
    const secureUrl = httpsRedirectFor(request.url);
    if (secureUrl) return new Response(null, { status: httpsRedirectStatus(request.method), headers: { Location: secureUrl, "Cache-Control": "public, max-age=3600" } });
    const canonical = publicHostRedirect(request, env);
    if (canonical) return Response.redirect(canonical, 308);
    const response = await retainedStyle(request, await env.ASSETS.fetch(request), env, ctx);
    const headers = new Headers(response.headers);
    const cacheControl = cacheControlFor(new URL(request.url).pathname, response.status);
    if (cacheControl) headers.set("Cache-Control", cacheControl);
    // The assets layer answers a miss (404) with no Content-Type header at
    // all. Paired with the nosniff header this worker always sets, firefox
    // reports any such script/style miss as `blocked due to MIME type ("")
    // mismatch` — which reads like a serving bug and buried a propagation
    // 404 behind a MIME mystery (run_2873ca24-9c0-infra, 2026-08-12). A body
    // without a declared type is served as plain text, so the block message
    // names an honest type and the 404 stays diagnosable as a 404.
    if (!headers.has("Content-Type")) headers.set("Content-Type", "text/plain; charset=utf-8");
    const preview = env.SHIPSITE_ENVIRONMENT === "preview";
    headers.set("Content-Security-Policy", `base-uri 'self'; object-src 'none'; frame-src 'self' https://www.youtube-nocookie.com; frame-ancestors ${preview ? "https://shipsite.ai https://www.shipsite.ai" : "'none'"}; form-action 'self' https://accounts.google.com https://connect.stripe.com`);
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
    headers.set("X-Content-Type-Options", "nosniff");
    if (!preview) headers.set("X-Frame-Options", "DENY");
    else headers.delete("X-Frame-Options");
    headers.set("Referrer-Policy", referrerPolicyFor(request.url));
    headers.set("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
    if (env.CF_VERSION_METADATA?.id) headers.set("X-Shipsite-Worker-Version", env.CF_VERSION_METADATA.id);
    const enforceScriptSrc = String(env.CSP_SCRIPT_SRC ?? "").toLowerCase() === "enforce";
    if (enforceScriptSrc && (headers.get("Content-Type") ?? "").toLowerCase().includes("text/html")) {
      const manifest = await loadCspManifest(env, request.url);
      // Unknown paths serve the exported 404 page, so its hashes are the
      // right ones for every 404 response regardless of the requested path.
      const routeKey = response.status === 404 ? "/404" : cspRouteKey(new URL(request.url).pathname);
      const hashes = manifest?.routes?.[routeKey];
      if (Array.isArray(hashes)) {
        const hosts = Array.isArray(manifest.hosts) ? manifest.hosts : [];
        const scriptSrc = ["script-src 'self' 'wasm-unsafe-eval' blob:", ...hosts, ...hashes.map((hash) => `'${hash}'`)].join(" ");
        headers.set("Content-Security-Policy", `${headers.get("Content-Security-Policy")}; ${scriptSrc}; worker-src 'self' blob:`);
      } else if (manifest) {
        console.warn(`csp-route-unmapped:${routeKey} — withholding script-src (fail-open)`);
      }
    }
    const policy = headers.get("Content-Security-Policy") ?? "";
    if (/(^|;)\s*(connect-src|script-src|default-src)\s/i.test(policy) && (headers.get("Content-Type") ?? "").toLowerCase().includes("text/html")) {
      const manifest = await loadCspManifest(env, request.url);
      headers.set("Content-Security-Policy", withMeasurementHosts(policy, Array.isArray(manifest?.hosts) ? manifest.hosts : []));
    }
    const status = permanentRedirectStatus(response.status);
    return new Response(response.body, { status, statusText: status === response.status ? response.statusText : "Permanent Redirect", headers });
  },
};
