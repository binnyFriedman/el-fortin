/* Meta Conversions API: the server's copy of the Lead event the browser pixel
   sends from the Hebrew page. Meta matches the two on event_name + event_id
   and keeps one, so a lead is counted once even when both arrive, and still
   counted when the browser copy is blocked.

   Contact details leave here only as SHA-256 hashes, the form Meta requires. */

/* The pixel id has one home, shared with the browser. Loading that file
   defines globalThis.__EF_CONFIG__. */
import "../site/assets/ef-config.js";
import { line } from "./request.js";

const PIXEL_ID = String(globalThis.__EF_CONFIG__?.metaPixelId || "");
const GRAPH_API_VERSION = "v27.0";

/* The browser makes the event id with crypto.randomUUID(). */
const EVENT_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/* _fbp / _fbc cookies as the pixel writes them: fb.<subdomain index>.<time>.<value> */
const BROWSER_ID = /^fb\.\d\.\d+\.[\w.-]+$/;
const BROWSER_ID_MAX = 500;

/* Countries where visitors type a local number ("054…") and the ads run.
   Anywhere else the number has to arrive international to be usable. */
const DIALLING_CODES = { IL: "972" };

/* What the page sent about this visitor's Meta measurement, or null when it
   sent nothing. The page only sends it while the visitor permits Meta. */
export function metaSignals(payload) {
  const eventId = line(payload.meta_event_id, 36);
  if (!EVENT_ID.test(eventId)) return null;
  return {
    eventId,
    fbp: browserId(payload.fbp),
    fbc: browserId(payload.fbc),
  };
}

function browserId(value) {
  const id = line(value, BROWSER_ID_MAX);
  return BROWSER_ID.test(id) ? id : "";
}

/* Digits with the country code and nothing else, or "" when the country code
   cannot be known. A wrong guess would hash to a stranger's number. */
export function internationalDigits(phone, country) {
  const typed = String(phone || "").trim();
  const digits = typed.replace(/\D/g, "");
  if (typed.startsWith("+")) return digits;
  if (digits.startsWith("00")) return digits.slice(2);

  const code = DIALLING_CODES[country];
  if (!code) return "";
  if (digits.startsWith(code)) return digits;
  return digits.startsWith("0") ? code + digits.slice(1) : "";
}

/* A browser that asks not to be tracked is not reported from the server either. */
function privacyOptOut(request) {
  return ["Sec-GPC", "DNT"].some((name) =>
    request.headers.get(name)?.split(/\s*,\s*/).includes("1")
  );
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/* Meta's customer-information fields. Empty ones are left out entirely. */
async function userData(request, lead, signals) {
  const country = request.cf?.country || "";
  const hashed = {
    em: lead.email,
    ph: internationalDigits(lead.phone, country),
    fn: lead.name.split(" ")[0].toLowerCase(),
    country: country.toLowerCase(),
  };
  const plain = {
    client_ip_address: request.headers.get("CF-Connecting-IP"),
    client_user_agent: request.headers.get("User-Agent"),
    fbp: signals.fbp,
    fbc: signals.fbc,
  };

  const data = {};
  for (const [field, value] of Object.entries(hashed)) {
    if (value) data[field] = [await sha256(value)];
  }
  for (const [field, value] of Object.entries(plain)) {
    if (value) data[field] = value;
  }
  return data;
}

/* Call after the lead is stored, and off the response path: a slow or failing
   Meta must never cost the visitor their confirmation. */
export async function reportLeadToMeta({ env, request, lead, signals }) {
  if (!signals || !env.META_CAPI_TOKEN || !PIXEL_ID || privacyOptOut(request)) return;

  const body = {
    data: [
      {
        event_name: "Lead",
        event_time: Math.floor(Date.parse(lead.created_at) / 1000),
        event_id: signals.eventId,
        action_source: "website",
        event_source_url: lead.page,
        user_data: await userData(request, lead, signals),
      },
    ],
  };
  /* Set only while checking the integration: Events Manager → Test events. */
  if (env.META_TEST_EVENT_CODE) body.test_event_code = env.META_TEST_EVENT_CODE;

  const endpoint =
    `https://graph.facebook.com/${GRAPH_API_VERSION}/${PIXEL_ID}/events` +
    `?access_token=${encodeURIComponent(env.META_CAPI_TOKEN)}`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`Meta responded ${response.status}`);
  } catch (err) {
    /* The lead itself is safe in D1. Never log the endpoint: it carries the token. */
    console.error("Meta lead report failed", lead.id, err.message);
  }
}
