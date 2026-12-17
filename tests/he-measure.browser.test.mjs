// node --test tests/he-measure.browser.test.mjs (or set CHROME_BIN).
// Real DOM, desk.js and analytics.js; every network request is intercepted.
// No live Pixel, contact navigation, analytics service, lead, or ad account.
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const prod = 'https://invest.elfortincapital.com';
const campaign = '?utm_source=meta&utm_medium=paid_social&utm_campaign=ef-meta-he-il&utm_content=return8&fbclid=never-copy';
const site = new URL('../site/', import.meta.url);
let chrome, profile, nextId = 0;
const pending = new Map(), pages = new Map();
function send(method, params = {}, sessionId) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });
}
async function route({ request, requestId }, session) {
  const page = pages.get(session);
  const url = new URL(request.url);
  page.urls.push(request.url);
  let body = '', type = 'text/plain', status = 200;
  const headers = [];
  if (page.onWire && url.origin === page.origin && url.hostname === '127.0.0.1' && url.pathname === '/api/he-measure') {
    return send('Fetch.continueRequest', { requestId }, session);
  } else if (url.origin === page.origin && url.pathname === '/index-he') {
    type = 'text/html; charset=utf-8';
    if (page.noScripts) headers.push({ name:'Content-Security-Policy', value:"script-src 'none'" });
    body = await readFile(new URL('index-he.html', site), 'utf8');
  } else if (url.origin === page.origin && /^\/assets\/[\w-]+\.(js|css)$/.test(url.pathname)) {
    type = url.pathname.endsWith('.js') ? 'text/javascript' : 'text/css';
    body = await readFile(new URL(url.pathname.slice(1), site), 'utf8');
    if (url.pathname.endsWith('/analytics.js') && page.delayLegacy) await page.legacyGate;
  } else if (url.href === 'https://connect.facebook.net/en_US/fbevents.js') {
    if (page.delayPixel) await page.pixelGate;
    type = 'text/javascript';
    body = `fbq.callMethod = (...args) => {
      audit.pixel.push(args);
      if (args[0].startsWith('track')) {
        audit.deliveredPixel.push(args);
        document.cookie = '_fbp=fixture; Path=/; Secure; Domain=elfortincapital.com';
        document.cookie = '_fbc=fixture; Path=/; Secure';
      }
    }; for (const args of fbq.queue.splice(0)) fbq.callMethod(...args);`;
  } else if (url.origin === page.origin && url.pathname.startsWith('/assets/')) {
    status = 204;
  } else {
    page.unexpected.push(request.url);
    status = 403;
  }
  await send('Fetch.fulfillRequest', { requestId, responseCode: status,
    responseHeaders: [...headers, { name: 'Content-Type', value: type }, { name: 'Cache-Control', value: 'no-store' }],
    body: Buffer.from(body).toString('base64') }, session);
}
before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'ef-he-chrome-'));
  const binary = process.env.CHROME_BIN || (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'chromium');
  chrome = spawn(binary, ['--headless', '--remote-debugging-pipe', '--disable-background-networking',
    '--disable-extensions', '--no-first-run', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    '--user-data-dir=' + profile, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  let buffer = '';
  chrome.stdio[4].setEncoding('utf8').on('data', chunk => {
    buffer += chunk;
    while (buffer.includes('\0')) {
      const end = buffer.indexOf('\0'), msg = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      if (msg.id) {
        const waiter = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) waiter.reject(new Error(msg.error.message)); else waiter.resolve(msg.result);
      } else if (msg.method === 'Fetch.requestPaused') {
        route(msg.params, msg.sessionId).catch(error => pages.get(msg.sessionId)?.errors.push(error.message));
      } else if (msg.method === 'Runtime.exceptionThrown') {
        pages.get(msg.sessionId)?.errors.push(msg.params.exceptionDetails.exception?.description);
      }
    }
  });
  await send('Browser.getVersion');
});
after(async () => {
  if (chrome && chrome.exitCode === null) {
    const exited = new Promise(resolve => chrome.once('exit', resolve));
    chrome.kill();
    await exited;
  }
  if (profile) await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

async function fixture(t, { origin = prod, query = campaign, signal, delayPixel, delayLegacy, onWire, noScripts } = {}) {
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const page = { origin, onWire, delayPixel, delayLegacy, noScripts, urls: [], unexpected: [], errors: [] };
  page.pixelGate = new Promise(resolve => { page.releasePixel = resolve; });
  page.legacyGate = new Promise(resolve => { page.releaseLegacy = resolve; });
  pages.set(sessionId, page);
  const cmd = (name, args) => send(name, args, sessionId);
  const run = async expression => {
    const result = await cmd('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description);
    return result.result.value;
  };
  const until = async expression => {
    const end = Date.now() + 5000;
    while (!(await run(expression))) {
      if (Date.now() > end) throw new Error(`Not reached: ${expression}; ${page.errors.join('; ')}`);
      await delay(15);
    }
  };
  t.after(async () => {
    page.releasePixel(); page.releaseLegacy();
    await send('Target.disposeBrowserContext', { browserContextId });
    pages.delete(sessionId);
    assert.deepEqual(page.unexpected, []);
    assert.deepEqual(page.errors, []);
  });
  await cmd('Page.enable');
  await cmd('Runtime.enable');
  await cmd('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `
    const audit = window.audit = { fetches: [], pixel: [], deliveredPixel: [], legacy: [], handoffs: 0 };
    ${signal ? `Object.defineProperty(navigator, '${signal}', { value: ${signal === 'doNotTrack' ? "'1'" : 'true'} });` : ''}
    const nativeFetch = window.fetch;
    window.fetch = async (url, opts = {}) => {
      audit.fetches.push({url, ...opts, body: opts.body && JSON.parse(opts.body)});
      if (${!!onWire}) return nativeFetch(url, opts);
      if (url === '/api/leads') return {ok: !window.leadStoreDown};
      if (url !== '/api/he-measure') throw new Error('Unexpected fetch: ' + url);
      if (opts.method === 'POST') return {ok:true};
      const geo = await new Promise(resolve => { window.resolveGeo = resolve; });
      if (geo === 'error') throw new Error('offline');
      if (geo === 'http-error') return {ok:false, json:async () => ({ noticeOnly:true })};
      return {ok:true, json:async () => typeof geo === 'object' && geo !== null ? geo : { noticeOnly:geo }};
    };
    navigator.sendBeacon = (url, body) => {
      if (url !== '/api/events') throw new Error('Unexpected beacon: ' + url);
      body.text().then(text => audit.legacy.push(...JSON.parse(text).events)); return true;
    };
    window.addEventListener('click', e => {
      if (!e.target.closest('a')) return;
      if (!e.defaultPrevented && e.target.closest('[data-cta-channel]')) audit.handoffs++;
      e.preventDefault();
    });
    window.tap = ch => document.querySelector('[data-cta-channel="'+ch+'"]').click();
    window.visible = selector => [...document.querySelectorAll(selector)].some(el => el.checkVisibility());
    window.goToHash = hash => new Promise(resolve => {
      window.addEventListener('hashchange', () => resolve(true), { once:true });
      location.hash = hash;
    });
    window.posts = () => audit.fetches.filter(x => x.method === 'POST' && x.url === '/api/he-measure').map(x => x.body);
    window.leads = () => audit.fetches.filter(x => x.url === '/api/leads').map(x => x.body);
    window.sendCallback = fields => {
      const form = document.querySelector('[data-form]');
      for (const [name, value] of Object.entries(fields)) form.elements[name].value = value;
      form.querySelector('[data-submit]').click();
    };
    window.metaEvents = name => audit.deliveredPixel.filter(x => x[1] === name);
  ` });
  await cmd('Page.navigate', { url: origin + '/index-he' + query });
  const ready = `(${!!onWire || !!noScripts} || typeof resolveGeo === 'function') && [...document.scripts].some(s => s.src.includes('/desk.js')) && document.readyState !== 'loading'`;
  await until(ready);
  const reload = async () => {
    await run(`window.leavingTestDocument = true; location.reload()`);
    await until(`!window.leavingTestDocument && (${ready})`);
  };
  return { ...page, run, until, reload };
}

async function assertNoticeOnly(run) {
  assert.equal(await run(`!!document.getElementById('he-settings')`), false);
  assert.equal(await run(`!!document.getElementById('he-other-notice')`), false);
  assert.equal(await run(`!!document.querySelector('[data-consent-settings]')`), false);
  assert.doesNotMatch(await run(`document.querySelector('footer').innerText`), /הגדרות/);
  assert.equal(await run(`!!document.getElementById('he-meta-yes')`), false);
  assert.equal(await run(`!!document.getElementById('he-meta-no')`), false);
}

test('notice is only הבנתי plus the privacy link; no choices', async t => {
  const { run, until } = await fixture(t);
  await run('resolveGeo(true)');
  await until(`visible('#he-notice-ok')`);
  await assertNoticeOnly(run);
  assert.deepEqual(await run(`[...document.querySelectorAll('#he-notice button, #he-notice a')].filter(el=>el.getClientRects().length)
    .map(el=>[el.tagName,el.textContent.trim()])`), [['BUTTON','הבנתי'],['A','מדיניות פרטיות']]);
  assert.match(await run(`document.querySelector('#he-notice p').innerText`), /עוגיות לצרכי מדידה/);
  assert.equal(await run(`new URL(document.querySelector('#he-notice a').href).pathname`), '/privacy-policy-he.html');
});

test('IL: measurement starts with the notice; הבנתי only dismisses it for the tab', async t => {
  const { run, until, reload } = await fixture(t);
  await run('resolveGeo(true)');
  await until(`posts().some(x=>x.event==='page_view') && audit.deliveredPixel.some(x=>x[1]==='PageView')`);
  await run(`tap('calendar'); tap('whatsapp'); window.EFAnalytics.flush()`);
  await until(`audit.legacy.some(x=>x.channel==='whatsapp')`);
  assert.deepEqual(await run(`posts().filter(x=>x.event==='handoff_opened').map(x=>x.detail)`), ['calendar','whatsapp']);
  assert.deepEqual(await run('audit.deliveredPixel'), [
    ['track','PageView'],
    ['track','Contact',{channel:'calendar'}],
    ['track','Contact',{channel:'whatsapp'}],
  ]);
  const before = await run('Object.entries(sessionStorage)');
  await run(`document.getElementById('he-notice-ok').click()`);
  assert.equal(await run(`document.getElementById('he-notice').hidden`), true);
  assert.notDeepEqual(await run('Object.entries(sessionStorage)'), before);
  await reload();
  await run('resolveGeo(true)');
  await until(`audit.deliveredPixel.some(x=>x[1]==='PageView')`);
  assert.equal(await run(`document.getElementById('he-notice').hidden`), true);
});

test('outside IL: Meta and detailed analytics still run; anonymous counters stay off', async t => {
  const { run, until } = await fixture(t);
  await run('resolveGeo(false)');
  await until(`audit.deliveredPixel.some(x=>x[1]==='PageView') && !!window.EFAnalytics`);
  await assertNoticeOnly(run);
  await run(`tap('email'); window.EFAnalytics.flush()`);
  await until(`audit.legacy.some(x=>x.channel==='email')`);
  assert.deepEqual(await run('posts()'), []);
  assert.deepEqual(await run('audit.deliveredPixel'), [
    ['track','PageView'], ['track','Contact',{channel:'email'}],
  ]);
});

test('a measured visit leaves a tape: where it opened, each move, and when each one happened', async t => {
  const { run, until } = await fixture(t);
  const scrollToShare = share => run(`window.scrollTo({top:(document.documentElement.scrollHeight-innerHeight)*${share},behavior:'instant'})`);
  await run('resolveGeo(true)');
  // The opening frame leaves with the page view, before anything moves.
  await until(`audit.legacy.some(x=>x.event==='replay_point')`);
  await scrollToShare(0.5);
  await delay(400);
  await scrollToShare(1);
  await delay(400);
  await run(`window.dispatchEvent(new Event('pagehide'))`);
  await until(`audit.legacy.filter(x=>x.event==='replay_point' && x.depth===100).length === 2`);
  const tape = await run(`audit.legacy.filter(x=>x.event==='replay_point')`);
  assert.deepEqual(tape.map(frame => frame.depth), [0, 50, 100, 100]);
  assert.deepEqual([tape[0].section_id, tape.at(-1).section_id], ['top', 'guestbook']);
  // Frames are sent in batches; each still carries the moment it was taken.
  const stamps = tape.map(frame => Date.parse(frame.occurred_at));
  assert.ok(stamps.every((at, i) => i === 0 || at > stamps[i - 1]));
  assert.ok(tape.every(frame => Number.isInteger(frame.seconds) && frame.utm_content === 'return8'));
  assert.equal(new Set(tape.map(frame => frame.visit_id)).size, 1);
});

test('the tape stops after its reading-time cap; later scrolls add nothing', async t => {
  const { run, until } = await fixture(t);
  // Short cap so the test does not wait the real three minutes.
  await run('window.__EF_PAGE__.tapeMaxMs = 700');
  await run('resolveGeo(true)');
  await until(`audit.legacy.some(x=>x.event==='replay_point')`);
  await delay(800);
  // The next sample notices the cap, writes a last frame, and stops.
  await run(`window.scrollTo({top:(document.documentElement.scrollHeight-innerHeight)*0.3,behavior:'instant'})`);
  await until(`audit.legacy.filter(x=>x.event==='replay_point').length >= 2`);
  const before = await run(`audit.legacy.filter(x=>x.event==='replay_point').length`);
  await run(`window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'})`);
  await delay(500);
  await run(`window.dispatchEvent(new Event('pagehide'))`);
  await delay(100);
  const after = await run(`audit.legacy.filter(x=>x.event==='replay_point')`);
  assert.equal(after.length, before);
  assert.ok(after.every(frame => frame.seconds <= 1));
});

test('DNT and GPC do not change the notice or stop measurement', async t => {
  for (const signal of ['doNotTrack', 'globalPrivacyControl']) {
    const { run, until } = await fixture(t, { signal });
    await run('resolveGeo(true)');
    await until(`posts().some(x=>x.event==='page_view') && audit.deliveredPixel.some(x=>x[1]==='PageView')`);
    await assertNoticeOnly(run);
    assert.equal(await run(`document.body.innerText.includes('כבויה')`), false);
  }
});

test('without page JavaScript the native notice can be read and dismissed', async t => {
  const { run } = await fixture(t, { noScripts:true });
  await assertNoticeOnly(run);
  assert.equal(await run(`document.querySelector('#he-basic-notice a').getClientRects().length`), 1);
  assert.equal(await run(`new URL(document.querySelector('#he-basic-notice a').href).pathname`), '/privacy-policy-he.html');
  assert.match(await run(`document.querySelector('#he-basic-copy').innerText`), /עוגיות לצרכי מדידה/);
  await run(`document.querySelector('#he-basic-notice summary').click()`);
  assert.equal(await run(`document.getElementById('he-basic-notice').open`), false);
  assert.deepEqual(await run('[audit.fetches, audit.pixel, audit.legacy]'), [[],[],[]]);
});

test('lookup failure still measures Meta and detailed analytics', async t => {
  for (const geo of [undefined, 'true', 'http-error', 'error']) {
    const { run, until } = await fixture(t);
    await run(`resolveGeo(${JSON.stringify(geo)})`);
    await until(`audit.deliveredPixel.some(x=>x[1]==='PageView') && !!window.EFAnalytics`);
    assert.deepEqual(await run('posts()'), []);
    await assertNoticeOnly(run);
  }
});

test('a late IL response cannot change a lookup that timed out', async t => {
  const { run, until } = await fixture(t);
  await until(`audit.deliveredPixel.some(x=>x[1]==='PageView')`);
  assert.deepEqual(await run('posts()'), []);
  await run('resolveGeo(true)');
  await delay(50);
  assert.deepEqual(await run('posts()'), []);
});

test('pre-ready taps are counted once measurement starts', async t => {
  const { run, until, releaseLegacy, releasePixel } = await fixture(t, { delayLegacy:true, delayPixel:true });
  await run(`tap('email')`);
  await run(`resolveGeo(true)`);
  await until(`posts().some(x=>x.event==='page_view')`);
  await run(`tap('calendar')`);
  releaseLegacy(); releasePixel();
  await until(`!!window.EFAnalytics && audit.deliveredPixel.filter(x=>x[1]==='Contact').length >= 2`);
  await run(`tap('whatsapp'); EFAnalytics.flush()`);
  await until(`audit.legacy.some(x=>x.channel==='whatsapp')`);
  assert.deepEqual(await run(`posts().filter(x=>x.event==='handoff_opened').map(x=>x.detail)`), ['email','calendar','whatsapp']);
  assert.deepEqual(await run(`audit.legacy.filter(x=>x.event==='handoff_opened').map(x=>x.channel).sort()`),
    ['calendar','email','whatsapp']);
  assert.deepEqual(await run('audit.deliveredPixel'), [
    ['track','PageView'],
    ['track','Contact',{channel:'email'}],
    ['track','Contact',{channel:'calendar'}],
    ['track','Contact',{channel:'whatsapp'}],
  ]);
});

test('callback form: Lead fires once stored, with matching event id', async t => {
  const { run, until } = await fixture(t);
  await run('resolveGeo(true)');
  await until(`metaEvents('PageView').length === 1`);
  await run(`sendCallback({ name:'דנה', email:'dana@example.com' })`);
  await until(`document.getElementById('form-received').open`);
  const [stored] = await run('leads()');
  assert.match(stored.meta_event_id, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.deepEqual(await run(`metaEvents('Lead')`), [['track','Lead',{},{eventID:stored.meta_event_id}]]);
});

test('outside IL the callback form still reports Lead to Meta', async t => {
  const { run, until } = await fixture(t);
  await run('resolveGeo(false)');
  await until(`metaEvents('PageView').length === 1`);
  await run(`sendCallback({ name:'Dana', email:'dana@example.com', phone:'+49 30 1234567' })`);
  await until(`document.getElementById('form-received').open`);
  const [lead] = await run('leads()');
  assert.match(lead.meta_event_id, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.deepEqual(await run(`metaEvents('Lead')`), [['track','Lead',{},{eventID:lead.meta_event_id}]]);
});

test('reaching the prices tells Meta once', async t => {
  const showPrices = `document.getElementById('menu').scrollIntoView({behavior:'instant'}); window.dispatchEvent(new Event('scroll'))`;
  const { run, until } = await fixture(t);
  await run('resolveGeo(true)');
  await until(`metaEvents('PageView').length === 1`);
  await run(showPrices);
  await until(`metaEvents('ViewContent').length > 0`);
  await run(`window.scrollTo({top:0,behavior:'instant'}); ${showPrices}`);
  assert.deepEqual(await run('audit.deliveredPixel'), [['track','PageView'],['track','ViewContent',{content_name:'prices'}]]);
});

test('preview never loads Pixel; spoofed campaign is other', async t => {
  const { run, until, urls } = await fixture(t, { origin:'https://preview.example',
    query:campaign.replace('paid_social','email') });
  await run(`resolveGeo(true); tap('email')`);
  await until('posts().length > 0');
  assert.ok((await run('posts()')).every(x=>x.variant==='other'));
  assert.ok(!urls.some(url=>url.includes('facebook')));
});

test('wire: actual browser POST origin, no URL referrer or cookies', async t => {
  const posts = [];
  const server = await new Promise(resolve => {
    createServer((req, res) => {
      if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ noticeOnly: true }));
        return;
      }
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => {
        posts.push({
          origin: req.headers.origin || null,
          referer: req.headers.referer || null,
          cookie: req.headers.cookie || null,
          body: Buffer.concat(chunks).toString(),
        });
        res.writeHead(204); res.end();
      });
    }).listen(0, '127.0.0.1', function () { resolve(this); });
  });
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  await fixture(t, { origin, onWire: true, query: campaign });
  const end = Date.now() + 5000;
  while (!posts.some(p => JSON.parse(p.body).event === 'page_view') && Date.now() < end) await delay(15);
  const pageView = posts.find(p => JSON.parse(p.body).event === 'page_view');
  assert.ok(pageView);
  assert.equal(pageView.origin, origin);
  assert.equal(pageView.referer, null);
  assert.equal(pageView.cookie, null);
  assert.deepEqual(JSON.parse(pageView.body), { event: 'page_view', detail: '', variant: 'return8' });
});
