import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { onRequest, onRequestGet, onRequestPost } from "../functions/api/he-measure.js";

const origin = "https://invest.elfortincapital.com";
const endpoint = `${origin}/api/he-measure`;
const view = { event: "page_view", detail: "", variant: "other" };
const migration = readFileSync(new URL("../schema/0004_he_measure_counts.sql", import.meta.url), "utf8");

function request(method, { cf = { country: "IL" }, headers, body, url = endpoint } = {}) {
  const fields = new Headers(method === "POST" ? { Origin: origin, "Content-Type": "application/json" } : {});
  for (const [name, value] of Object.entries(headers ?? {})) {
    if (value === null) fields.delete(name);
    else fields.set(name, value);
  }
  const req = new Request(url, {
    method, headers: fields,
    body: method !== "POST" ? undefined : body === undefined ? JSON.stringify(view) : body,
    duplex: "half",
  });
  if (cf !== null) Object.defineProperty(req, "cf", { value: cf });
  return req;
}

function check(response, status) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(response.headers.has("Set-Cookie"), false);
  assert.equal(response.headers.has("Access-Control-Allow-Origin"), false);
}

async function rejected(req, status) {
  let touchedDB = false;
  const env = { get DB() { touchedDB = true; throw Error("unexpected DB access"); } };
  check(await onRequestPost({ request: req, env }), status);
  assert.equal(touchedDB, false);
}

function database(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(migration);
  // Execute the handler's actual SQL with its actual parameters, in memory.
  const env = { DB: { prepare: (sql) => ({
    bind: (...values) => ({ run: () => db.prepare(sql).run(...values) }),
  }) } };
  return { db, env };
}

test("GET uses only the edge country; POST rechecks it independently", async () => {
  const headers = { "CF-IPCountry": "IL", "X-Forwarded-Country": "IL", "Accept-Language": "he-IL" };
  for (const cf of [null, {}, ...["US", "XX", "T1", null, "", "il"].map(country => ({ country }))]) {
    const options = { cf, headers, url: `${endpoint}?country=IL` };
    const response = onRequestGet({ request: request("GET", options) });
    check(response, 200);
    assert.deepEqual(await response.json(), { noticeOnly: false });
    const post = request("POST", options);
    await rejected(post, 403);
    assert.equal(post.bodyUsed, false);
  }
  const response = onRequestGet({ request: request("GET", {
    headers: { "CF-IPCountry": "US", DNT: "0", "Sec-GPC": "0" },
  }) });
  check(response, 200);
  assert.deepEqual(await response.json(), { noticeOnly: true });
});

test("either privacy signal blocks both paths even for an Israeli request", async () => {
  for (const headers of [{ DNT: "1" }, { "Sec-GPC": "1" }, { DNT: "0", "Sec-GPC": "1" }, { DNT: "0, 1" }]) {
    const response = onRequestGet({ request: request("GET", { headers }) });
    check(response, 200);
    assert.deepEqual(await response.json(), { noticeOnly: false, privacyOptOut: true, isIsrael: true });
    const post = request("POST", { headers });
    await rejected(post, 403);
    assert.equal(post.bodyUsed, false);
  }
});

test("POST requires an exact, allowed Origin; neither a Referer nor a forwarded host suffices", async () => {
  for (const claimed of [null, "null", "https://arbitrary.test", "https://el-fortin.pages.dev",
    "https://sub.invest.elfortincapital.com", `${origin}:8443`, `${origin}/`, origin.replace("https:", "http:")]) {
    const post = request("POST", { headers: { Origin: claimed, Referer: `${origin}/index-he`, "X-Forwarded-Host": new URL(origin).host } });
    await rejected(post, 403);
    assert.equal(post.bodyUsed, false);
  }
  await rejected(request("POST", { url: "https://arbitrary.test/api/he-measure", headers: { Origin: "https://arbitrary.test" } }), 403);
});

test("only the three approved properties and exact string values are accepted", async () => {
  for (const payload of [null, "", [], {}, { ...view, visit_id: "id" }, { ...view, day: "2026-03-04" },
    { event: "page_view", variant: "other" }, { event: "page_view", detail: "" }, { detail: "", variant: "other" },
    { ...view, variant: " other " }, { ...view, variant: null }, { ...view, variant: "OTHER" },
    { ...view, event: "__proto__" }, { ...view, event: "active_dwell" }, { ...view, event: ["page_view"] },
    { ...view, detail: "email" }, { ...view, event: "handoff_opened", detail: "sms" },
    { ...view, event: "section_seen", detail: "promise" }, { ...view, event: "scroll_depth", detail: 25 },
    { ...view, event: "scroll_depth", detail: "99" }]) {
    await rejected(request("POST", { body: JSON.stringify(payload) }), 400);
  }
  for (const body of [null, "{", new Uint8Array([0xff])]) await rejected(request("POST", { body }), 400);
  for (const type of [null, "text/plain", "application/jsonp"]) {
    await rejected(request("POST", { headers: { "Content-Type": type } }), 415);
  }
});

test("POST caps declared and streamed bytes, even without an honest Content-Length", async () => {
  const declared = request("POST", { headers: { "Content-Length": "4096" } });
  await rejected(declared, 413);
  assert.equal(declared.bodyUsed, false);
  for (const length of [null, "1"]) {
    let cancelled = false;
    const body = new ReadableStream({
      pull(controller) { controller.enqueue(new Uint8Array(200)); },
      cancel() { cancelled = true; },
    });
    await rejected(request("POST", { headers: { "Content-Length": length }, body }), 413);
    assert.equal(cancelled, true);
  }
});

test("every page section, depth, channel and variant passes both the API and schema", async (t) => {
  const { db, env } = database(t);
  const html = readFileSync(new URL("../site/index-he.html", import.meta.url), "utf8");
  const sections = [...html.matchAll(/<section\b[^>]*\bdata-section-id="([^"]+)"/g)].map(match => match[1]);
  assert.ok(sections.length > 0);
  const buckets = {
    page_view: [""], handoff_opened: ["whatsapp", "calendar", "email"],
    section_seen: sections, scroll_depth: ["25", "50", "75", "100"],
  };
  let accepted = 0;
  for (const variant of ["return8", "uriel", "market44", "hebrewcall", "beforescroll", "ownership", "other"]) {
    for (const [event, details] of Object.entries(buckets)) {
      for (const detail of details) {
        const req = request("POST", { body: JSON.stringify({ event, detail, variant }) });
        check(await onRequestPost({ request: req, env }), 204);
        accepted++;
      }
    }
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM he_measure_counts WHERE count = 1").get().n, accepted);
});

test("repeated posts increment UTC buckets and never retain request metadata", async (t) => {
  const { db, env } = database(t);
  db.exec("INSERT INTO he_measure_counts VALUES ('2001-01-01', 'page_view', '', 'other', 7)");
  const headers = {
    Cookie: "sid=private", "User-Agent": "private agent", "CF-Connecting-IP": "192.0.2.1",
    Referer: `${origin}/private-path`, "Content-Type": "application/json; charset=utf-8",
  };
  const startDay = new Date().toISOString().slice(0, 10);
  const responses = await Promise.all(Array.from({ length: 10 }, () =>
    onRequestPost({ request: request("POST", { headers }), env })
  ));
  for (const response of responses) check(response, 204);
  const endDay = new Date().toISOString().slice(0, 10);
  const rows = db.prepare("SELECT * FROM he_measure_counts ORDER BY day").all();
  assert.deepEqual({ ...rows.shift() }, { day: "2001-01-01", ...view, count: 7 });
  assert.ok(rows.length >= 1 && rows.length <= (startDay === endDay ? 1 : 2));
  assert.equal(rows.reduce((sum, row) => sum + row.count, 0), 10);
  for (const row of rows) {
    assert.ok([startDay, endDay].includes(row.day));
    assert.deepEqual({ ...row }, { day: row.day, ...view, count: row.count });
  }
  assert.deepEqual(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row => row.name), ["he_measure_counts"]);
});

test("schema rejects invalid dates, buckets, counts and duplicate keys independently of the API", (t) => {
  const { db } = database(t);
  db.exec(migration);
  const insert = db.prepare("INSERT INTO he_measure_counts VALUES (?, ?, ?, ?, ?)");
  const row = { day: "2024-02-29", ...view, count: 1 };
  for (const invalid of [{ day: null }, { day: "tomorrow" }, { day: "2023-02-29" }, { day: `${row.day}T12:00Z` },
    { event: "unknown" }, { event: null }, { detail: null }, { detail: "whatsapp" },
    { event: "handoff_opened", detail: "25" }, { event: "scroll_depth", detail: "project" },
    { event: "section_seen", detail: "email" }, { variant: "private" }, { variant: null },
    { count: null }, { count: 0 }, { count: -1 }, { count: 0.5 }, { count: "text" }]) {
    assert.throws(() => insert.run(...Object.values({ ...row, ...invalid })), /constraint/i);
  }
  insert.run(...Object.values(row));
  assert.throws(() => insert.run(...Object.values(row)), /unique/i);
});

test("unsupported methods and storage failures are private and non-cacheable", async () => {
  const method = onRequest({ request: request("OPTIONS") });
  check(method, 405);
  assert.equal(method.headers.get("Allow"), "GET, POST");
  for (const env of [{}, { DB: { prepare() { throw Error("private diagnostic"); } } }]) {
    const response = await onRequestPost({ request: request("POST"), env });
    check(response, 503);
    assert.deepEqual(await response.json(), { error: "store_unavailable" });
  }
});
