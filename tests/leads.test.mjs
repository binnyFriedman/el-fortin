// node --test tests/leads.test.mjs
// The real handler against an in-memory copy of the schema. Meta and the
// notification webhook are intercepted; nothing leaves this process.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { onRequestPost } from "../functions/api/leads.js";
import { internationalDigits } from "../shared/meta-conversions.js";

const origin = "https://invest.elfortincapital.com";
const page = `${origin}/index-he?utm_source=meta`;
const eventId = "3f2b8c1e-9a4d-4e6f-8b7a-0c1d2e3f4a5b";
const fbp = "fb.1.1765350000000.1098115397";
const fbc = "fb.1.1765350000000.AbCd_Ef-123";
const callback = { name: "דנה לוי", phone: "054-123 4567", source: "short", page };
const consented = { ...callback, email: "Dana@Example.com", meta_event_id: eventId, fbp, fbc };
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const schema = ["0001_site_leads.sql", "0003_site_leads_country.sql"]
  .map((file) => readFileSync(new URL(`../schema/${file}`, import.meta.url), "utf8"));

/* Just enough of D1 to run the handler's own SQL with its own parameters. */
function database(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  for (const migration of schema) db.exec(migration);
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    run: async () => db.prepare(sql).run(...values),
    all: () => ({ results: db.prepare(sql).all(...values) }),
  });
  const DB = {
    prepare: (sql) => statement(sql),
    batch: async (statements) => statements.map((each) => each.all()),
  };
  return { db, DB };
}

async function submit(t, payload, { env = {}, headers = {}, country = "IL" } = {}) {
  const { db, DB } = database(t);
  const metaCalls = [], webhookCalls = [];
  t.mock.method(console, "warn", () => {}); // "no webhook configured" is expected here.
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (new URL(url).hostname === "graph.facebook.com") {
      metaCalls.push({ url: new URL(url), body: JSON.parse(options.body) });
    } else {
      webhookCalls.push({ url, form: new URLSearchParams(options.body) });
    }
    return new Response("{}", { status: 200 });
  });
  const request = new Request(`${origin}/api/leads`, {
    method: "POST",
    headers: {
      Origin: origin, "Content-Type": "application/json",
      "CF-Connecting-IP": "192.0.2.7", "User-Agent": "TestBrowser/1.0", ...headers,
    },
    body: JSON.stringify(payload),
  });
  Object.defineProperty(request, "cf", { value: { country } });
  const background = [];
  const response = await onRequestPost({
    request, env: { DB, ...env }, waitUntil: (work) => background.push(work),
  });
  await Promise.all(background);
  return { response, metaCalls, webhookCalls, rows: db.prepare("SELECT * FROM site_leads").all() };
}

test("the callback form stores a lead with a name and a phone, without an email", async (t) => {
  const { response, rows, metaCalls } = await submit(t, callback);
  assert.equal(response.status, 201);
  assert.equal(rows.length, 1);
  assert.deepEqual(
    { name: rows[0].name, phone: rows[0].phone, email: rows[0].email, page: rows[0].page },
    { name: callback.name, phone: callback.phone, email: "", page }
  );
  assert.deepEqual(metaCalls, []);
});

test("Uriel's note carries a WhatsApp link he can tap for a local Israeli number, and no empty mailto", async (t) => {
  const webhook = "https://hook.example/lead";
  const { webhookCalls, rows } = await submit(t, callback, { env: { MAKE_WEBHOOK_URL: webhook } });
  assert.equal(webhookCalls.length, 1);
  const { url, form } = webhookCalls[0];
  assert.equal(url, webhook);
  assert.equal(form.get("reply_whatsapp_url"), "https://wa.me/972541234567");
  assert.equal(form.get("reply_email_url"), "");
  assert.equal(form.get("phone"), callback.phone);
  assert.equal(rows[0].notified, 1);
});

test("an email is optional, but a wrong one is still refused", async (t) => {
  for (const invalid of [{ email: "dana@" }, { phone: "123" }, { name: " " }]) {
    const { response, rows } = await submit(t, { ...callback, ...invalid });
    assert.equal(response.status, 422);
    assert.deepEqual(rows, []);
  }
});

test("the meeting sign-up stores a lead with an email and no phone, and Uriel gets a mailto without a WhatsApp link", async (t) => {
  const { phone: _, ...signUp } = { ...callback, email: "Dana@Example.com" };
  const { response, rows, webhookCalls } = await submit(t, signUp, { env: { MAKE_WEBHOOK_URL: "https://hook.example/lead" } });
  assert.equal(response.status, 201);
  assert.deepEqual({ email: rows[0].email, phone: rows[0].phone }, { email: "dana@example.com", phone: "" });
  const { form } = webhookCalls[0];
  assert.match(form.get("reply_email_url"), /^mailto:dana@example\.com\?/);
  assert.equal(form.get("reply_whatsapp_url"), "");
  assert.doesNotMatch(form.get("summary"), /not enough digits/);
});

test("a lead with no way to reach the visitor is refused", async (t) => {
  const { response, rows } = await submit(t, { name: callback.name, source: "short", page });
  assert.equal(response.status, 422);
  assert.deepEqual(rows, []);
});

test("a stored lead from a consenting visitor reaches Meta once, hashed, with the browser's event id", async (t) => {
  const { response, metaCalls } = await submit(t, consented, { env: { META_CAPI_TOKEN: "secret token" } });
  assert.equal(response.status, 201);
  assert.equal(metaCalls.length, 1);

  const { url, body } = metaCalls[0];
  assert.match(url.origin + url.pathname, /^https:\/\/graph\.facebook\.com\/v\d+\.\d\/\d+\/events$/);
  assert.equal(url.searchParams.get("access_token"), "secret token");
  assert.equal(body.test_event_code, undefined);
  assert.equal(body.data.length, 1);

  const { event_time: eventTime, ...event } = body.data[0];
  assert.ok(Math.abs(eventTime - Date.now() / 1000) < 60);
  assert.deepEqual(event, {
    event_name: "Lead",
    event_id: eventId,
    action_source: "website",
    event_source_url: page,
    user_data: {
      em: [sha256("dana@example.com")],
      ph: [sha256("972541234567")],
      fn: [sha256("דנה")],
      country: [sha256("il")],
      client_ip_address: "192.0.2.7",
      client_user_agent: "TestBrowser/1.0",
      fbp,
      fbc,
    },
  });
  assert.doesNotMatch(JSON.stringify(body), /dana@|054|לוי/i);
});

test("Meta gets only what is known: no guessed phone, no malformed browser ids, and the test code when set", async (t) => {
  const payload = { ...callback, phone: "612 345 678", meta_event_id: eventId, fbp: "fixture", fbc: "<script>" };
  const env = { META_CAPI_TOKEN: "token", META_TEST_EVENT_CODE: "TEST123" };
  const { metaCalls } = await submit(t, payload, { env, country: "ES" });
  assert.equal(metaCalls.length, 1);
  assert.equal(metaCalls[0].body.test_event_code, "TEST123");
  assert.deepEqual(Object.keys(metaCalls[0].body.data[0].user_data).sort(),
    ["client_ip_address", "client_user_agent", "country", "fn"]);
});

test("nothing is sent to Meta without the page's signal or a token", async (t) => {
  const token = { META_CAPI_TOKEN: "token" };
  const { meta_event_id: _, ...noSignal } = consented;
  for (const [payload, options] of [
    [noSignal, { env: token }],
    [{ ...consented, meta_event_id: "not-a-uuid" }, { env: token }],
    [consented, {}],
  ]) {
    const { response, metaCalls, rows } = await submit(t, payload, options);
    assert.equal(response.status, 201);
    assert.equal(rows.length, 1);
    assert.deepEqual(metaCalls, []);
  }
});

test("DNT and GPC do not block the server copy of a Lead", async (t) => {
  for (const headers of [{ "Sec-GPC": "1" }, { DNT: "1" }]) {
    const { response, metaCalls, rows } = await submit(t, consented, {
      env: { META_CAPI_TOKEN: "token" }, headers,
    });
    assert.equal(response.status, 201);
    assert.equal(rows.length, 1);
    assert.equal(metaCalls.length, 1);
  }
});

test("a failing Meta never costs the lead or the visitor's confirmation", async (t) => {
  const { db, DB } = database(t);
  t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 400 }));
  t.mock.method(console, "error", () => {});
  const request = new Request(`${origin}/api/leads`, {
    method: "POST", headers: { Origin: origin }, body: JSON.stringify(consented),
  });
  const background = [];
  const response = await onRequestPost({
    request, env: { DB, META_CAPI_TOKEN: "secret token" }, waitUntil: (work) => background.push(work),
  });
  await Promise.all(background);
  assert.equal(response.status, 201);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM site_leads").get().n, 1);
  assert.doesNotMatch(JSON.stringify(console.error.mock.calls.map((call) => call.arguments)), /secret token/);
});

test("a phone is made international only when the country code is certain", () => {
  for (const [phone, country, expected] of [
    ["054-123 4567", "IL", "972541234567"],
    ["972541234567", "IL", "972541234567"],
    ["+34 626 459 818", "IL", "34626459818"],
    ["0034 626 459 818", "DE", "34626459818"],
    ["541234567", "IL", ""],
    ["0541234567", "ES", ""],
    ["0541234567", undefined, ""],
  ]) {
    assert.equal(internationalDigits(phone, country), expected, `${phone} from ${country}`);
  }
});
