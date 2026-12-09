import { declaredBodyTooBig, isOurSite, json } from "../../shared/request.js";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };
const MAX_BODY_BYTES = 512;
const TOO_LARGE = Symbol("too_large");

const DETAILS = new Map([
  ["page_view", [""]],
  ["handoff_opened", ["whatsapp", "calendar", "email"]],
  ["section_seen", ["top", "figures", "project", "apartments", "menu", "floor", "guestbook"]],
  ["scroll_depth", ["25", "50", "75", "100"]],
]);
const VARIANTS = ["return8", "uriel", "market44", "hebrewcall", "beforescroll", "ownership", "other"];

const INCREMENT = `
  INSERT INTO he_measure_counts (day, event, detail, variant, count)
  VALUES (date('now'), ?, ?, ?, 1)
  ON CONFLICT (day, event, detail, variant) DO UPDATE SET count = count + 1
`;

function reply(status, body, headers) {
  return json(status, body, { ...PRIVATE_HEADERS, ...headers });
}

function privacyOptOut(request) {
  return ["Sec-GPC", "DNT"].some((name) =>
    request.headers.get(name)?.split(/\s*,\s*/).includes("1")
  );
}

function noticeOnly(request) {
  // Only Cloudflare's request metadata is authoritative, never a country header.
  return request.cf?.country === "IL" && !privacyOptOut(request);
}

export function onRequestGet({ request }) {
  if (privacyOptOut(request)) return reply(200, {
    noticeOnly: false, privacyOptOut: true, isIsrael: request.cf?.country === "IL",
  });
  return reply(200, { noticeOnly: noticeOnly(request) });
}

function sameOrigin(request) {
  // Require the exact origin before the shared host check, so its Referer
  // fallback and its acceptance of sibling hosts cannot authorize a POST.
  return request.headers.get("Origin") === new URL(request.url).origin && isOurSite(request);
}

async function readMeasurement(request) {
  if (declaredBodyTooBig(request, MAX_BODY_BYTES)) return TOO_LARGE;
  if (!request.body) return null;

  const reader = request.body.getReader();
  const bytes = new Uint8Array(MAX_BODY_BYTES);
  let used = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (used + value.byteLength > bytes.length) {
        await reader.cancel();
        return TOO_LARGE;
      }
      bytes.set(value, used);
      used += value.byteLength;
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, used)));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function valid(payload) {
  return payload !== null && typeof payload === "object" && !Array.isArray(payload)
    && Object.keys(payload).length === 3
    && DETAILS.get(payload.event)?.includes(payload.detail)
    && VARIANTS.includes(payload.variant);
}

export async function onRequestPost({ request, env }) {
  if (!noticeOnly(request) || !sameOrigin(request)) return reply(403, { error: "forbidden" });
  const mediaType = request.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/json") return reply(415, { error: "expected_json" });

  const payload = await readMeasurement(request);
  if (payload === TOO_LARGE) return reply(413, { error: "too_large" });
  if (!valid(payload)) return reply(400, { error: "bad_request" });

  try {
    await env.DB.prepare(INCREMENT).bind(payload.event, payload.detail, payload.variant).run();
    return new Response(null, { status: 204, headers: PRIVATE_HEADERS });
  } catch {
    return reply(503, { error: "store_unavailable" });
  }
}

export function onRequest() {
  return reply(405, { error: "method_not_allowed" }, { Allow: "GET, POST" });
}
