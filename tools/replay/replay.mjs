#!/usr/bin/env node

/**
 * Replays a recorded visit: the page scrolls the way that visitor scrolled it.
 *
 * Usage:
 *   node tools/replay/replay.mjs             visits on the live site
 *   node tools/replay/replay.mjs --local     visits recorded by `wrangler pages dev` on this machine
 *   node tools/replay/replay.mjs --local --lan   also reachable from a phone on the same Wi‑Fi
 *   node tools/replay/replay.mjs --port 8790 --no-open
 *
 * The player and the page it scrolls are served from one local address, so the
 * player may move the page. Nothing here is deployed.
 */

import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { UnknownVisit, listVisits, loadVisit } from './visits.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SITE = resolve(HERE, '../../site');
const PLAYER = resolve(HERE, 'player');

const LOCAL = process.argv.includes('--local');
const NO_OPEN = process.argv.includes('--no-open');
const LAN = process.argv.includes('--lan');
const PORT = Number(flagValue('--port')) || 8790;
const HOST = LAN ? '0.0.0.0' : '127.0.0.1';

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/* The few files the player itself is made of. */
const PLAYER_FILES = {
  '/': resolve(PLAYER, 'index.html'),
  '/player.css': resolve(PLAYER, 'player.css'),
  '/player.js': resolve(PLAYER, 'player.js'),
  '/tape.mjs': resolve(HERE, 'tape.mjs'),
};

function flagValue(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

function send(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

function sendJson(res, status, body) {
  send(res, status, CONTENT_TYPES['.json'], JSON.stringify(body));
}

async function sendFile(res, path) {
  try {
    const body = await readFile(path);
    send(res, 200, CONTENT_TYPES[extname(path)] || 'application/octet-stream', body);
  } catch {
    send(res, 404, 'text/plain; charset=utf-8', 'Not found');
  }
}

/* A request for /site/… may only reach files inside site/. */
function siteFile(pathname) {
  const path = resolve(SITE, '.' + decodeURIComponent(pathname.slice('/site'.length)));
  return path.startsWith(SITE + sep) ? path : null;
}

/* Wrangler refreshes its login on each run. Two at once race and one fails,
   so database reads take turns. */
let lastRead = Promise.resolve();
function inTurn(read) {
  const result = lastRead.then(read, read);
  lastRead = result.catch(() => {});
  return result;
}

async function sendVisits(res) {
  const visits = await inTurn(() => listVisits({ local: LOCAL }));
  sendJson(res, 200, { source: LOCAL ? 'local' : 'live', visits });
}

async function sendVisit(res, visitId, pageId) {
  const { file, tape } = await inTurn(() => loadVisit({ visitId, pageId, local: LOCAL }));
  sendJson(res, 200, { pageUrl: '/site/' + file, tape });
}

async function route(req, res) {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (req.method !== 'GET') return send(res, 405, 'text/plain; charset=utf-8', 'Read only');

  if (PLAYER_FILES[pathname]) return sendFile(res, PLAYER_FILES[pathname]);
  if (pathname === '/replay/visits') return sendVisits(res);

  const visit = pathname.match(/^\/replay\/visits\/([^/]+)\/([^/]+)$/);
  if (visit) return sendVisit(res, visit[1], visit[2]);

  /* The page inside the player asks for /api/…, which does not exist here.
     Its measurement stays off, so watching a replay never records a visit. */
  const file = pathname.startsWith('/site/') ? siteFile(pathname) : null;
  if (file) return sendFile(res, file);
  return send(res, 404, 'text/plain; charset=utf-8', 'Not found');
}

function openBrowser(url) {
  const command =
    process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  spawn(command, args, { detached: true, stdio: 'ignore' }).unref();
}

const server = createServer((req, res) => {
  route(req, res).catch((err) => {
    if (err instanceof UnknownVisit) return sendJson(res, 404, { error: err.message });
    console.error(err);
    sendJson(res, 500, { error: 'The visits could not be read. See the terminal for the reason.' });
  });
});

/* Default: loopback only (visit data, no login). --lan opens it on the Wi‑Fi. */
server.listen(PORT, HOST, () => {
  const url = `http://localhost:${PORT}/`;
  console.log(`Replaying ${LOCAL ? 'visits recorded on this machine' : 'live visits'} at ${url}`);
  if (LAN) console.log(`On your phone, open this machine's Wi‑Fi address on port ${PORT}.`);
  if (!NO_OPEN) openBrowser(url);
});
