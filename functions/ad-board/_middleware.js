/* Gate /ad-board on preview deploys. BOARD_PASSWORD is a Pages secret, not in git. */

const COOKIE = "board";

export async function onRequest(context) {
  const password = context.env.BOARD_PASSWORD;
  if (!password) return locked();

  const token = await digest(password);
  if (context.request.method === "POST") {
    const given = await readPassword(context.request);
    if (given !== null && same(given, password)) return admit(token);
    return gate("That password is wrong.");
  }

  const cookie = readCookie(context.request.headers.get("cookie") || "");
  if (cookie && same(cookie, token)) return context.next();
  return gate("");
}

function admit(token) {
  return new Response(null, {
    status: 303,
    headers: {
      location: "/ad-board/",
      "set-cookie": `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/ad-board; Max-Age=604800`,
      "cache-control": "no-store",
    },
  });
}

function gate(error) {
  const note = error ? `<p class="err">${escapeHtml(error)}</p>` : "";
  return new Response(
    `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex,nofollow">
  <title>El Fortín · board</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #1c130e; color: #efe6d2; font: 500 1.05rem/1.4 Georgia, serif; }
    form { width: min(22rem, calc(100% - 2rem)); }
    h1 { font: 600 1.4rem/1.1 "Helvetica Neue", Arial, sans-serif; margin: 0 0 .4rem; }
    p { margin: 0 0 1rem; }
    .err { color: #d4b57a; }
    label { display: block; font: 500 .8rem/1 "Helvetica Neue", Arial, sans-serif; letter-spacing: .06em; text-transform: uppercase; margin-bottom: .4rem; }
    input { width: 100%; box-sizing: border-box; padding: .7rem .8rem; border: 0; background: #efe6d2; color: #1c130e; font: 500 1rem/1.2 "Helvetica Neue", Arial, sans-serif; }
    button { margin-top: .75rem; border: 0; background: #d4b57a; color: #1c130e; font: 650 .95rem/1 "Helvetica Neue", Arial, sans-serif; padding: .75rem 1rem; cursor: pointer; }
  </style>
</head>
<body>
  <form method="post" action="/ad-board/">
    <h1>El Fortín</h1>
    <p>Internal ad board.</p>
    ${note}
    <label for="password">Password</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
    <button type="submit">Open</button>
  </form>
</body>
</html>`,
    {
      status: error ? 401 : 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-robots-tag": "noindex, nofollow",
      },
    },
  );
}

function locked() {
  return new Response("This board is not open.", {
    status: 503,
    headers: { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" },
  });
}

async function readPassword(request) {
  const type = request.headers.get("content-type") || "";
  if (!type.includes("application/x-www-form-urlencoded") && !type.includes("multipart/form-data")) {
    return null;
  }
  const form = await request.formData();
  const value = form.get("password");
  return typeof value === "string" ? value : null;
}

function readCookie(header) {
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE) return rest.join("=");
  }
  return "";
}

async function digest(password) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`elfortin-board:${password}`));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function escapeHtml(value) {
  return value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
}
