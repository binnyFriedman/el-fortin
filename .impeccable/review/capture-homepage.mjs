// Dev-only: photographs the El Fortín homepage in headless Chrome, so every layout can be
// reviewed side by side. Serves homepage/ itself; nothing else needs to be running.
//
// Usage: node .impeccable/review/capture-homepage.mjs [profile ...]
//   no arguments captures every profile. Output: .impeccable/review/homepage/<profile>/ plus
//   one contact sheet per profile, .impeccable/review/homepage/<profile>.png

import { execFile, spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9333;
const SITE_ROOT = path.resolve('homepage');
const OUT = path.resolve('.impeccable/review/homepage');

/**
 * `walk` profiles scroll freely, so they are photographed one screen after another.
 * `stops` profiles page one spread per screen, so they are photographed at each stop.
 * Phone heights are the visible area of a real browser with its toolbars showing, not the device height.
 */
const PROFILES = {
  desktop: { width: 1440, height: 900, plan: 'stops' },
  laptop: { width: 1280, height: 720, plan: 'stops' },
  'small-desktop': { width: 1024, height: 700, plan: 'stops' },
  'reduced-motion': { width: 1440, height: 900, plan: 'stops', reducedMotion: true },
  phone: { width: 390, height: 664, plan: 'walk', touch: true },
  'small-phone': { width: 360, height: 600, plan: 'walk', touch: true },
  tablet: { width: 768, height: 1024, plan: 'walk', touch: true },
};

const SETTLE = { stop: 2600, step: 1500 };
/** The door of spread 05 is photographed mid-swing too, at these moments after arrival. */
const DOOR_FRAMES = [500, 900, 1300, 2600];
const WALK_OVERLAP = 0.9;
const SHEET_COLUMNS = 6;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
};

const run = promisify(execFile);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// --- A static server for homepage/ ---

async function serveSite() {
  const server = createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://local').pathname);
    const file = path.join(SITE_ROOT, pathname.endsWith('/') ? `${pathname}index.html` : pathname);
    const isInside = file.startsWith(SITE_ROOT);
    const found = isInside && await stat(file).then((entry) => entry.isFile(), () => false);
    if (!found) {
      response.writeHead(404).end('Not found');
      return;
    }
    response.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}/index.html`, close: () => server.close() };
}

// --- A minimal Chrome DevTools Protocol session ---

async function connect() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/new?about:blank`, { method: 'PUT' });
      const target = await response.json();
      const socket = new WebSocket(target.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        socket.addEventListener('open', resolve);
        socket.addEventListener('error', reject);
      });
      return socket;
    } catch {
      await sleep(250);
    }
  }
  throw new Error('Chrome did not start');
}

function describeProblem({ method, params }) {
  if (method === 'Runtime.exceptionThrown') {
    const details = params.exceptionDetails;
    return `EXCEPTION ${details.exception?.description ?? details.text}`;
  }
  if (method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(params.type)) {
    return `${params.type.toUpperCase()} ${params.args.map((arg) => arg.value ?? arg.description).join(' ')}`;
  }
  if (method === 'Log.entryAdded' && params.entry.level === 'error' && !params.entry.url?.endsWith('/favicon.ico')) {
    return `LOG ${params.entry.text} ${params.entry.url ?? ''}`;
  }
  return null;
}

function createSession(socket) {
  let nextId = 0;
  const pending = new Map();
  const problems = new Set();

  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
      return;
    }
    const problem = describeProblem(message);
    if (problem) problems.add(problem);
  });

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, (message) => (
      message.error ? reject(new Error(`${method}: ${message.error.message}`)) : resolve(message.result)
    ));
    socket.send(JSON.stringify({ id, method, params }));
  });

  const evaluate = async (expression) => {
    const { result } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    return result.value;
  };

  return { send, evaluate, problems };
}

// --- Photographing one profile ---

async function open(session, url, profile) {
  await session.send('Emulation.setDeviceMetricsOverride', {
    width: profile.width,
    height: profile.height,
    deviceScaleFactor: 1,
    mobile: Boolean(profile.touch),
  });
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: Boolean(profile.touch) });
  await session.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: profile.reducedMotion ? 'reduce' : 'no-preference' }],
  });
  await session.send('Page.navigate', { url });

  for (let attempt = 0; attempt < 80; attempt += 1) {
    await sleep(250);
    const ready = await session.evaluate(
      `document.readyState === 'complete' && document.documentElement.hasAttribute('data-ready') && document.fonts.status === 'loaded'`,
    ).catch(() => false);
    if (ready) return;
  }
  throw new Error('The page never reported ready');
}

/** Where a paged layout comes to rest: each spread, each pinned season, and the foot of the page. */
const FIND_STOPS = `(() => {
  const top = (element) => Math.round(element.getBoundingClientRect().top + scrollY);
  const stops = [];
  for (const spread of document.querySelectorAll('[data-spread]')) {
    const seasonStops = [...spread.querySelectorAll('.after__stop')].filter((stop) => stop.offsetHeight > 0);
    if (seasonStops.length) seasonStops.forEach((stop, i) => stops.push({ name: spread.id + '-' + (i + 1), y: top(stop) }));
    else stops.push({ name: spread.id, y: top(spread) });
  }
  stops.push({ name: 'pie', y: document.documentElement.scrollHeight - innerHeight });
  return stops;
})()`;

/** Where a free-scrolling layout is photographed: one screen after another, slightly overlapping. */
const findSteps = (overlap) => `(() => {
  const last = document.documentElement.scrollHeight - innerHeight;
  const steps = [];
  for (let y = 0; y < last; y += Math.round(innerHeight * ${overlap})) steps.push({ name: 'y' + y, y });
  steps.push({ name: 'y' + last, y: last });
  return steps;
})()`;

/** Anything sticking out past the right edge of the screen, and the document's real width. */
const FIND_OVERFLOW = `(() => {
  const wide = [...document.querySelectorAll('main *, footer *, header *')]
    .filter((element) => !element.closest('.seasons, svg') && element.getBoundingClientRect().right > innerWidth + 1)
    .slice(0, 8).map((element) => element.className || element.tagName);
  return { scrollWidth: document.documentElement.scrollWidth, innerWidth, pageHeight: document.documentElement.scrollHeight, wide };
})()`;

async function photograph(session, directory, name) {
  const { data } = await session.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(path.join(directory, `${name}.png`), Buffer.from(data, 'base64'));
}

async function captureProfile(session, url, name, profile) {
  const directory = path.join(OUT, name);
  await mkdir(directory, { recursive: true });
  await open(session, url, profile);
  await sleep(2600); // the thread's opening draw-in

  const places = await session.evaluate(profile.plan === 'stops' ? FIND_STOPS : findSteps(WALK_OVERLAP));
  const settle = profile.plan === 'stops' ? SETTLE.stop : SETTLE.step;

  for (const [index, place] of places.entries()) {
    const label = `${String(index + 1).padStart(2, '0')}-${place.name}`;
    await session.evaluate(`window.scrollTo({ top: ${place.y}, behavior: 'instant' })`);

    if (place.name === 'llaves') {
      let waited = 0;
      for (const moment of DOOR_FRAMES) {
        await sleep(moment - waited);
        waited = moment;
        await photograph(session, directory, `${label}-${moment}ms`);
      }
    } else {
      await sleep(settle);
      await photograph(session, directory, label);
    }
  }

  console.log(name, JSON.stringify(await session.evaluate(FIND_OVERFLOW)));
  await buildSheet(directory, profile);
}

async function buildSheet(directory, profile) {
  const frames = (await readdir(directory)).filter((file) => file.endsWith('.png')).sort();
  const scale = Math.min(1, 480 / profile.width);
  const tile = `${Math.round(profile.width * scale)}x${Math.round(profile.height * scale)}+8+8`;
  await run('magick', [
    'montage', ...frames.map((file) => path.join(directory, file)),
    '-tile', `${SHEET_COLUMNS}x`, '-geometry', tile, '-background', '#666', `${directory}.png`,
  ]);
}

// --- Run ---

const requested = process.argv.slice(2);
const names = requested.length ? requested : Object.keys(PROFILES);
const unknown = names.filter((name) => !PROFILES[name]);
if (unknown.length) throw new Error(`Unknown profile: ${unknown.join(', ')}. Known: ${Object.keys(PROFILES).join(', ')}`);

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const site = await serveSite();
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, '--user-data-dir=/tmp/ef-homepage-chrome',
  '--hide-scrollbars', '--no-first-run', 'about:blank',
], { stdio: 'ignore' });

try {
  const session = createSession(await connect());
  await session.send('Page.enable');
  await session.send('Runtime.enable');
  await session.send('Log.enable');
  for (const name of names) await captureProfile(session, site.url, name, PROFILES[name]);
  console.log(session.problems.size ? `PAGE PROBLEMS:\n${[...session.problems].join('\n')}` : 'PAGE PROBLEMS: none');
} finally {
  chrome.kill();
  site.close();
}
