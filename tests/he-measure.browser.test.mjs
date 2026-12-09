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
const metaKey = 'ef_he_meta_consent_v1', legacyKey = 'ef_analytics_consent';
const aggregateKey = 'ef_he_aggregate_consent', detailKey = 'ef_he_detail_consent';
const measurementKeys = [legacyKey, aggregateKey, detailKey, metaKey, 'ef_il_pixel_preference'];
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
    body = `let pixelEnabled = true;
    fbq.callMethod = (...args) => {
      audit.pixel.push(args);
      if (args[0] === 'consent') pixelEnabled = args[1] === 'grant';
      if (pixelEnabled && args[0].startsWith('track')) {
        audit.deliveredPixel.push(args);
        document.cookie = '_fbp=fixture; Path=/; Secure; Domain=elfortincapital.com';
        document.cookie = '_fbc=fixture; Path=/; Secure';
      }
    }; for (const args of fbq.queue.splice(0)) fbq.callMethod(...args);`;
  } else if (url.origin === page.origin && url.pathname.startsWith('/assets/')) {
    status = 204; // No binary assets needed for these tests.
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

async function fixture(t, { origin = prod, query = campaign, stored = {}, signal, delayPixel, delayLegacy, onWire, noScripts } = {}) {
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
    if (!window.name) {
      for (const [k,v] of Object.entries(${JSON.stringify(stored)})) localStorage.setItem(k,v);
      window.name = 'seeded';
    }
    ${signal ? `Object.defineProperty(navigator, '${signal}', { value: ${signal === 'doNotTrack' ? "'1'" : 'true'} });` : ''}
    const nativeFetch = window.fetch;
    window.fetch = async (url, opts = {}) => {
      audit.fetches.push({url, ...opts, body: opts.body && JSON.parse(opts.body)});
      if (${!!onWire}) return nativeFetch(url, opts);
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
    // See whether production handlers prevented navigation, then suppress it for the fixture.
    window.addEventListener('click', e => {
      if (!e.target.closest('a')) return;
      if (!e.defaultPrevented && e.target.closest('[data-cta-channel]')) audit.handoffs++;
      e.preventDefault();
    });
    window.tap = ch => document.querySelector('[data-cta-channel="'+ch+'"]').click();
    window.settings = () => document.querySelector('footer [data-consent-settings]').click();
    window.save = () => document.getElementById('he-save').click();
    window.posts = () => audit.fetches.filter(x => x.method === 'POST').map(x => x.body);
    window.measurementChoices = () => Object.fromEntries(${JSON.stringify(measurementKeys)}
      .filter(k => localStorage.getItem(k) !== null).map(k => [k,localStorage.getItem(k)]));
    window.checkedOptions = () => ['he-first','he-detail','he-meta'].map(id => document.getElementById(id).checked);
  ` });
  await cmd('Page.navigate', { url: origin + '/index-he' + query });
  const ready = `(${!!onWire || !!noScripts} || typeof resolveGeo === 'function') && [...document.scripts].some(s => s.src.includes('/desk.js')) && document.readyState !== 'loading'`;
  await until(ready);
  const reload = async (beforeReload = '') => {
    await run(`window.leavingTestDocument = true; ${beforeReload}; location.reload()`);
    await until(`!window.leavingTestDocument && (${ready})`);
  };
  return { ...page, run, until, reload };
}

test('IL with only a saved aggregate opt-in: anonymous allowlist, fast clicks, visibility, scroll and opt-out', async t => {
  const { run, until, urls } = await fixture(t, { stored:{ [aggregateKey]:'accepted' } });
  await run(`tap('whatsapp'); document.querySelector('[data-cta="view_investment"]').click()`);
  assert.deepEqual(await run('posts()'), []);
  await run('resolveGeo(true)');
  await until(`posts().some(x => x.event==='handoff_opened')`);
  await run(`tap('calendar'); tap('email'); window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'})`);
  await until(`posts().some(x => x.event==='scroll_depth' && x.detail==='100')`);
  const requests = await run('audit.fetches');
  for (const req of requests) {
    assert.equal(req.url, '/api/he-measure');
    assert.equal(req.credentials, 'omit');
    assert.equal(req.referrerPolicy, 'no-referrer');
    assert.equal(req.cache, 'no-store');
    if (req.body) {
      assert.deepEqual(Object.keys(req.body).sort(), ['detail','event','variant']);
      assert.equal(req.body.variant, 'return8');
    }
  }
  const details = event => requests.filter(x => x.body?.event === event).map(x => x.body.detail);
  assert.deepEqual(details('page_view'), ['']);
  assert.deepEqual(details('handoff_opened'), ['whatsapp','calendar','email']);
  assert.deepEqual(details('scroll_depth'), ['25','50','75','100']);
  assert.ok(details('section_seen').includes('top'));
  assert.equal(new Set(details('section_seen')).size, details('section_seen').length);
  assert.deepEqual(await run('measurementChoices()'), { [aggregateKey]:'accepted' });
  assert.equal(await run('sessionStorage.length'), 0);
  assert.equal(await run('document.cookie'), '');
  await run(`settings(); document.getElementById('he-first').click(); save(); tap('email')`);
  assert.equal((await run('posts()')).length, requests.length - 1);
  assert.equal(await run('audit.handoffs'), 4);
  assert.ok(!urls.some(url => /facebook|analytics\.js|googletagmanager/.test(url)));
});

test('new IL visitor: trusted policy starts all three collectors; only anonymous totals replay pre-lookup handoffs', async t => {
  const { run, until, urls, releaseLegacy, releasePixel } = await fixture(t, {
    stored:{ unrelated_setting:'on' }, delayLegacy:true, delayPixel:true,
  });
  await run(`tap('email')`);
  assert.deepEqual(await run('posts()'), []);
  assert.deepEqual(await run('[typeof window.fbq, typeof window.EFAnalytics]'), ['undefined','undefined']);
  assert.ok(!urls.some(url => /facebook|analytics\.js/.test(url)));
  await run(`resolveGeo(true)`);
  await until(`posts().some(x=>x.event==='page_view') && !document.getElementById('he-notice').hidden`);
  await run(`tap('calendar')`); // Eligible now, but both SDKs are still downloading.
  releaseLegacy(); releasePixel();
  await until(`!!window.EFAnalytics && audit.deliveredPixel.some(x=>x[1]==='PageView')`);
  await run(`tap('whatsapp'); EFAnalytics.flush()`);
  await until(`audit.legacy.some(x=>x.channel==='whatsapp')`);
  assert.deepEqual(await run(`posts().filter(x=>x.event==='handoff_opened').map(x=>x.detail)`), ['email','calendar','whatsapp']);
  assert.deepEqual(await run(`audit.legacy.filter(x=>x.event==='handoff_opened').map(x=>x.channel)`), ['calendar','whatsapp']);
  assert.equal(await run(`audit.legacy.filter(x=>x.event==='page_view').length`), 1);
  assert.deepEqual(await run('audit.deliveredPixel'), [
    ['track','PageView'], ['trackCustom','ContactIntent',{channel:'calendar'}], ['trackCustom','ContactIntent',{channel:'whatsapp'}],
  ]);
  const pixelId = await run('window.__EF_CONFIG__.metaPixelId');
  assert.match(pixelId, /^\d+$/);
  assert.deepEqual(await run(`audit.pixel.filter(x=>['set','init'].includes(x[0]))`), [
    ['set','autoConfig',false,pixelId], ['init',pixelId],
  ]);
  assert.deepEqual(await run('measurementChoices()'), {});
  assert.ok(!urls.some(url => url.includes('googletagmanager')));
});

test('IL close button dismisses only this session; it does not grant consent locally or outside IL', async t => {
  const { run, until, reload } = await fixture(t);
  await run('resolveGeo(true)');
  await until(`!!window.EFAnalytics && audit.deliveredPixel.length > 0`);
  assert.deepEqual(await run(`[...document.querySelectorAll('#he-notice button, #he-notice a')].filter(el=>el.getClientRects().length)
    .map(el=>[el.tagName,el.textContent.trim()])`), [['BUTTON','סגירה'],['A','מדיניות פרטיות']]);
  assert.equal(await run(`new URL(document.querySelector('#he-il-notice a').href).pathname`), '/privacy-policy-he.html');
  const before = await run('Object.entries(sessionStorage)');
  const localBefore = await run('Object.fromEntries(Object.entries(localStorage))');
  await run(`document.getElementById('he-il-close').click(); tap('email')`);
  assert.equal(await run(`document.getElementById('he-notice').hidden`), true);
  assert.notDeepEqual(await run('Object.entries(sessionStorage)'), before);
  assert.deepEqual(await run('Object.fromEntries(Object.entries(localStorage))'), localBefore);
  assert.deepEqual(await run('measurementChoices()'), {});
  assert.deepEqual(await run('audit.deliveredPixel'), [['track','PageView'],['trackCustom','ContactIntent',{channel:'email'}]]);
  await reload();
  await run('resolveGeo(true)');
  await until(`!!window.EFAnalytics && audit.deliveredPixel.length > 0`);
  assert.equal(await run(`document.getElementById('he-notice').hidden`), true);
  await reload();
  await run(`resolveGeo(false); settings()`);
  await until(`!document.getElementById('he-first').disabled`);
  assert.deepEqual(await run('checkedOptions()'), [false,false,false]);
  assert.equal(await run(`typeof fbq + ':' + typeof EFAnalytics`), 'undefined:undefined');
});

test('privacy policy settings link shows effective defaults after lookup without recording consent', async t => {
  const { run, until } = await fixture(t, { query:'#privacy-settings' });
  await run(`resolveGeo(true)`);
  await until(`document.getElementById('he-settings').open && !document.getElementById('he-detail-option').hidden`);
  assert.deepEqual(await run('checkedOptions()'), [true,true,true]);
  assert.deepEqual(await run('measurementChoices()'), {});
});

test('notice is visible while policy loads, and closing it is not consent', async t => {
  const { run, until } = await fixture(t);
  assert.equal(await run(`document.querySelector('#he-basic-notice summary').getClientRects().length`), 1);
  await run(`document.querySelector('#he-basic-notice summary').click(); resolveGeo(true);`);
  await until(`posts().some(x=>x.event==='page_view')`);
  assert.equal(await run(`document.querySelector('#he-notice').hidden`), true);
  assert.deepEqual(await run('measurementChoices()'), {});
  await run(`location.hash = 'privacy-notice'`);
  await until(`document.querySelector('#he-il-close').getClientRects().length > 0`);
  await until(`!!window.EFAnalytics && audit.deliveredPixel.length > 0`);
});

test('without page JavaScript the native Hebrew notice can be read and dismissed', async t => {
  const { run } = await fixture(t, { noScripts:true });
  assert.equal(await run(`document.querySelector('#he-basic-notice a').getClientRects().length`), 1);
  assert.equal(await run(`new URL(document.querySelector('#he-basic-notice a').href).pathname`), '/privacy-policy-he.html');
  await run(`document.querySelector('#he-basic-notice summary').click()`);
  assert.equal(await run(`document.getElementById('he-basic-notice').open`), false);
  assert.deepEqual(await run('[audit.fetches, audit.pixel, audit.legacy]'), [[],[],[]]);
});

test('direct notice link shows saved choices without replacing a refusal', async t => {
  const { run, until } = await fixture(t, { stored:{[metaKey]:'rejected'}, query:'#privacy-notice' });
  await run(`resolveGeo(true)`);
  await until(`document.querySelector('#he-basic-copy').textContent.includes('נשמרו')`);
  assert.equal(await run(`document.querySelector('#he-basic-notice a').getClientRects().length`), 1);
  await run(`document.querySelector('#he-basic-notice summary').click()`);
  assert.equal(await run(`localStorage.getItem('${metaKey}')`), 'rejected');
  assert.equal(await run(`typeof fbq`), 'undefined');
});

for (const opts of [{ stored: { [legacyKey]: 'rejected', [aggregateKey]: 'accepted', [detailKey]:'accepted' } },
                    ...['doNotTrack','globalPrivacyControl'].flatMap(signal => [
                      {signal}, {signal, stored:Object.fromEntries(measurementKeys.map(key=>[key,'accepted']))},
                    ])]) {
  test(`IL denial: ${opts.signal || 'legacy rejection'} (${opts.stored ? 'saved choices' : 'no choices'})`, async t => {
    const { run, until, urls } = await fixture(t, opts);
    await run(`tap('whatsapp'); resolveGeo(true);`);
    await until(`document.getElementById('he-summary').textContent.length > 0`);
    if (opts.signal) {
      assert.equal(await run(`document.querySelector('#he-basic-notice a').getClientRects().length`), 1);
      assert.equal(await run(`document.querySelector('#he-basic-copy').textContent.includes('כבויה')`), true);
      await run(`document.querySelector('#he-basic-notice summary').click()`);
      assert.equal(await run(`document.querySelector('#he-basic-notice').open`), false);
    }
    await run(`tap('calendar'); settings()`);
    assert.deepEqual(await run('posts()'), []);
    assert.deepEqual(await run('checkedOptions()'), [false,false,false]);
    assert.equal(await run('audit.handoffs'), 2);
    assert.ok(!urls.some(url => /facebook|analytics\.js|googletagmanager/.test(url)));
  });
}

for (const [stored, expected] of [
  [{ [legacyKey]:'accepted' }, [true,false,false]],
  [{ [detailKey]:'accepted' }, [true,true,false]],
  [{ [detailKey]:'rejected' }, [true,false,false]],
  [{ [metaKey]:'accepted' }, [true,false,true]],
  [{ [metaKey]:'rejected' }, [true,false,false]],
  [{ [aggregateKey]:'rejected' }, [false,false,false]],
  [{ [aggregateKey]:'rejected', [detailKey]:'accepted', [metaKey]:'accepted' }, [false,true,true]],
]) {
  test(`IL preserves existing measurement choices: ${JSON.stringify(stored)}`, async t => {
    const { run, until } = await fixture(t, { stored });
    const [aggregate, detail, meta] = expected;
    await run(`resolveGeo(true)`);
    await run(`settings()`);
    await until(`!document.getElementById('he-detail-option').hidden`);
    assert.deepEqual(await run('checkedOptions()'), expected);
    if (detail) await until(`!!window.EFAnalytics`);
    if (meta) await until(`audit.deliveredPixel.length > 0`);
    await run(`tap('email'); window.EFAnalytics?.flush()`);
    if (detail) await until(`audit.legacy.some(x=>x.event==='handoff_opened')`);
    assert.equal(await run(`posts().some(x=>x.event==='handoff_opened')`), aggregate);
    assert.equal(await run(`!!document.querySelector('script[src*="/analytics.js"]')`), detail);
    assert.equal(await run(`!!document.querySelector('script[src*="fbevents.js"]')`), meta);
    assert.deepEqual(await run('audit.deliveredPixel'), meta
      ? [['track','PageView'],['trackCustom','ContactIntent',{channel:'email'}]] : []);
    assert.deepEqual(await run('measurementChoices()'), stored);
  });
}

test('a privacy signal visible only at the edge suppresses even previously accepted collectors', async t => {
  const { run, until, urls } = await fixture(t, { stored:{ [legacyKey]:'accepted', [metaKey]:'accepted' } });
  await run(`tap('calendar'); resolveGeo({noticeOnly:false, privacyOptOut:true})`);
  await run('settings()');
  await until(`!document.getElementById('he-signal').hidden`);
  await run(`tap('email')`);
  assert.deepEqual(await run('checkedOptions()'), [false,false,false]);
  assert.deepEqual(await run('[posts(), audit.legacy, audit.deliveredPixel]'), [[],[],[]]);
  assert.ok(!urls.some(url => /facebook|analytics\.js/.test(url)));
});

for (const [label, geo] of [['outside IL',false],['missing country policy',undefined],['not boolean true','true'],
                            ['HTTP error with an IL body','http-error'],['network error','error']]) {
  test(`${label}: dismissing without opt-in never starts tracking`, async t => {
    const { run, until, urls } = await fixture(t);
    await run(`tap('calendar'); resolveGeo(${JSON.stringify(geo)})`);
    await until(`document.getElementById('he-dismiss').getClientRects().length > 0`);
    await run(`document.getElementById('he-dismiss').click(); tap('whatsapp'); settings()`);
    assert.deepEqual(await run('checkedOptions()'), [false,false,false]);
    assert.deepEqual(await run('[posts(), audit.legacy, audit.deliveredPixel]'), [[],[],[]]);
    assert.ok(!urls.some(url => /facebook|analytics\.js/.test(url)));
    assert.deepEqual(await run('measurementChoices()'), {});
  });
}

test('a late IL response cannot change a lookup that timed out to opt-in', async t => {
  const { run, until, urls } = await fixture(t);
  await run(`tap('email')`);
  await until(`document.getElementById('he-dismiss').getClientRects().length > 0`);
  await run(`resolveGeo(true)`);
  await run(`settings(); tap('whatsapp')`);
  assert.deepEqual(await run('checkedOptions()'), [false,false,false]);
  assert.deepEqual(await run('[posts(), audit.legacy, audit.deliveredPixel]'), [[],[],[]]);
  assert.ok(!urls.some(url => /facebook|analytics\.js/.test(url)));
});

test('withdrawing the default Pixel revokes immediately while anonymous and detailed tracking continue', async t => {
  const { run, until } = await fixture(t);
  await run(`resolveGeo(true)`);
  await until(`!!window.EFAnalytics && audit.deliveredPixel.length > 0`);
  await run(`tap('calendar'); settings(); document.getElementById('he-meta').click(); save(); tap('email')`);
  await until(`audit.legacy.some(x=>x.event==='handoff_opened' && x.channel==='email')`);
  assert.deepEqual(await run(`audit.pixel.at(-1)`), ['consent','revoke']);
  assert.deepEqual(await run('audit.deliveredPixel'), [['track','PageView'],['trackCustom','ContactIntent',{channel:'calendar'}]]);
  assert.deepEqual(await run(`posts().filter(x=>x.event==='handoff_opened').map(x=>x.detail)`), ['calendar','email']);
  assert.equal(await run('document.cookie'), '');
  await run('settings()');
  assert.deepEqual(await run('checkedOptions()'), [true,true,false]);
});

test('withdrawing all IL defaults survives reload, clears identifiers and stops all three collectors', async t => {
  const { run, until, reload } = await fixture(t);
  await run('resolveGeo(true)');
  await until(`!!window.EFAnalytics && audit.deliveredPixel.length === 1`);
  assert.match(await run('document.cookie'), /_fbp=/);
  assert.ok(await run(`sessionStorage.getItem('ef_visit_id')`));
  await run('settings()');
  assert.deepEqual(await run('checkedOptions()'), [true,true,true]);
  await reload(`for (const id of ['he-first','he-detail','he-meta']) document.getElementById(id).click(); save()`);
  await run('resolveGeo(true)');
  await run(`settings(); tap('email')`);
  assert.deepEqual(await run('checkedOptions()'), [false,false,false]);
  assert.deepEqual(await run('[posts(), audit.legacy, audit.deliveredPixel]'), [[],[],[]]);
  assert.equal(await run(`typeof fbq + ':' + typeof EFAnalytics`), 'undefined:undefined');
  assert.deepEqual(await run(`[document.cookie, localStorage.getItem('ef_attr'), sessionStorage.getItem('ef_visit_id')]`), ['',null,null]);
  assert.equal(await run('audit.handoffs'), 1);
});

test('saving another IL preference neither grants global Meta consent nor overrides a later explicit refusal', async t => {
  const { run, until, reload } = await fixture(t);
  await run('resolveGeo(true)');
  await until(`!!window.EFAnalytics && audit.deliveredPixel.length > 0`);
  await run(`settings()`);
  assert.deepEqual(await run('checkedOptions()'), [true,true,true]);
  await reload(`document.getElementById('he-first').click(); save()`);
  assert.notEqual(await run(`localStorage.getItem('${metaKey}')`), 'accepted');
  assert.notEqual(await run(`localStorage.getItem('${legacyKey}')`), 'accepted');
  await run(`tap('email'); resolveGeo(false)`);
  await run(`settings(); tap('whatsapp')`);
  assert.deepEqual(await run('checkedOptions()'), [false,false,false]);
  assert.deepEqual(await run('[posts(), audit.legacy, audit.deliveredPixel]'), [[],[],[]]);
  assert.equal(await run(`typeof fbq + ':' + typeof EFAnalytics`), 'undefined:undefined');
  await run(`document.getElementById('he-cancel').click()`);
  await until(`document.getElementById('he-meta-no').getClientRects().length > 0`);
  await reload(`document.getElementById('he-meta-no').click()`);
  await run(`resolveGeo(true)`);
  await run('settings()');
  assert.deepEqual(await run(`[localStorage.getItem('${metaKey}'), document.getElementById('he-meta').checked,
    !!document.querySelector('script[src*="fbevents.js"]')]`), ['rejected',false,false]);
});

test('outside Israel a new visitor may explicitly enable only Meta without replaying earlier handoffs', async t => {
  const { run, until } = await fixture(t);
  await run(`tap('email'); resolveGeo(false)`);
  await until(`document.getElementById('he-meta-yes').getClientRects().length > 0`);
  await run(`tap('calendar'); document.getElementById('he-meta-yes').click()`);
  await until(`audit.deliveredPixel.length > 0`);
  await run(`tap('whatsapp')`);
  assert.ok(await run(`audit.pixel.some(x=>x[0]==='consent' && x[1]==='grant')`));
  assert.deepEqual(await run('audit.deliveredPixel'), [['track','PageView'],['trackCustom','ContactIntent',{channel:'whatsapp'}]]);
  assert.equal(await run(`localStorage.getItem('${metaKey}')`), 'accepted');
  assert.equal(await run('typeof EFAnalytics'), 'undefined');
  assert.deepEqual(await run('posts()'), []);
});

test('unknown/error: first-party opt-in works without Google, duplicate consent UI or pre-consent replay', async t => {
  const { run, until, urls } = await fixture(t);
  await run(`tap('email'); resolveGeo('error')`);
  await until(`!document.getElementById('he-notice').hidden`);
  assert.ok(!urls.some(url => /analytics\.js/.test(url)));
  await run(`settings(); document.getElementById('he-first').click(); save()`);
  await until('!!window.EFAnalytics');
  await run(`tap('calendar')`);
  await until(`audit.legacy.some(x => x.event==='handoff_opened')`);
  assert.deepEqual(await run(`audit.legacy.filter(x => x.event==='handoff_opened').map(x=>x.channel)`), ['calendar']);
  assert.equal(await run(`audit.legacy.filter(x=>x.event==='page_view').length`), 1);
  assert.deepEqual(await run('posts()'), []);
  await run('settings()');
  assert.equal(await run(`!!document.getElementById('ef-consent')`), false);
  assert.ok(!urls.some(url => /facebook|googletagmanager/.test(url)));
});

test('prior site consent replays early non-IL handoffs once, never implies Pixel consent', async t => {
  const { run, until, urls, releaseLegacy } = await fixture(t, { stored: { [legacyKey]: 'accepted' }, delayLegacy: true });
  await run(`tap('whatsapp'); resolveGeo(false)`);
  await until(`Array.from(document.scripts).some(s=>s.src.includes('analytics.js'))`);
  await run(`tap('calendar')`);
  releaseLegacy();
  await until(`audit.legacy.filter(x=>x.event==='handoff_opened').length===2`);
  await run(`tap('email')`);
  await until(`audit.legacy.filter(x=>x.event==='handoff_opened').length===3`);
  assert.deepEqual(await run(`audit.legacy.filter(x=>x.event==='handoff_opened').map(x=>x.channel)`), ['whatsapp','calendar','email']);
  assert.ok(!urls.some(url => /facebook|googletagmanager/.test(url)));
});

test('withdrawing while legacy loads drops early handoffs and skips collector setup', async t => {
  const { run, until, releaseLegacy } = await fixture(t, { stored:{ [legacyKey]:'accepted' }, delayLegacy:true });
  await run(`tap('whatsapp'); resolveGeo(false)`);
  await until(`Array.from(document.scripts).some(s=>s.src.includes('analytics.js'))`);
  await run(`settings(); document.getElementById('he-first').click(); save(); tap('email')`);
  const loaded = run(`new Promise(resolve=>document.querySelector('script[src*="analytics.js"]').addEventListener('load',()=>resolve(true)))`);
  releaseLegacy();
  await loaded;
  assert.equal(await run('typeof EFAnalytics'), 'undefined');
  assert.equal(await run(`sessionStorage.getItem('ef_visit_id')`), null);
  assert.deepEqual(await run('audit.legacy'), []);
  assert.equal(await run('audit.handoffs'), 2);
});

test('explicit Pixel starts manual-only; withdrawal clears pending events and both cookie scopes', async t => {
  const { run, until, releasePixel, urls } = await fixture(t, { delayPixel: true, stored: { [legacyKey]: 'accepted' } });
  await run(`tap('email'); resolveGeo(true)`);
  await until('posts().length > 0');
  assert.ok(!urls.some(url => url.includes('facebook')));
  const toggle = `settings(); document.getElementById('he-meta').click(); save()`;
  await run(toggle);
  await until(`typeof fbq === 'function'`);
  await run(`tap('whatsapp'); ${toggle}; tap('email')`);
  releasePixel();
  await until(`typeof fbq.callMethod==='function'`);
  assert.ok((await run('audit.pixel')).every(x => x[0]==='consent' && x[1]==='revoke'));
  await run(toggle);
  await run(`document.querySelector('[data-cta="masthead_talk"]').click(); tap('calendar');`);
  let calls = await run('audit.pixel');
  assert.deepEqual(calls.filter(x=>x[0]==='track'), [['track','PageView']]);
  assert.deepEqual(calls.filter(x=>x[0]==='trackCustom'), [['trackCustom','ContactIntent',{channel:'calendar'}]]);
  const pixelId = await run('window.__EF_CONFIG__.metaPixelId');
  assert.deepEqual(calls.filter(x=>x[0]==='set' || x[0]==='init'),
    [['set','autoConfig',false,pixelId],['init',pixelId]]);
  assert.ok(calls.some(x=>x[0]==='consent' && x[1]==='grant'));
  assert.deepEqual(await run('audit.deliveredPixel'), [['track','PageView'],['trackCustom','ContactIntent',{channel:'calendar'}]]);
  assert.match(await run('document.cookie'), /_fbp=/);
  await run(`${toggle}; tap('whatsapp')`);
  calls = await run('audit.pixel');
  assert.deepEqual(calls.at(-1), ['consent','revoke']);
  assert.equal(await run('document.cookie'), '');
  assert.equal(await run(`localStorage.getItem('${legacyKey}')`), 'accepted');
  assert.equal(await run('audit.handoffs'), 5);
});

test('saved explicit Pixel consent: PageView then only post-consent handoffs, including before policy/SDK readiness', async t => {
  const { run, until, releasePixel } = await fixture(t, { delayPixel:true, stored:{ [metaKey]:'accepted' } });
  await run(`tap('whatsapp'); resolveGeo(false)`);
  await until(`!!document.querySelector('script[src*="fbevents.js"]')`);
  await run(`tap('email')`);
  releasePixel();
  await until(`audit.deliveredPixel.filter(x=>x[0]==='trackCustom').length===2`);
  await run(`tap('calendar')`);
  assert.deepEqual(await run('audit.deliveredPixel'), [
    ['track','PageView'], ['trackCustom','ContactIntent',{channel:'whatsapp'}],
    ['trackCustom','ContactIntent',{channel:'email'}], ['trackCustom','ContactIntent',{channel:'calendar'}],
  ]);
  assert.deepEqual(await run('posts()'), []);
});

test('preview never loads Pixel; spoofed campaign is other', async t => {
  const { run, until, urls } = await fixture(t, { origin:'https://preview.example', stored:{ [metaKey]:'accepted' },
    query:campaign.replace('paid_social','email') });
  await run(`resolveGeo(true); tap('email')`);
  await until('posts().length > 0');
  assert.ok((await run('posts()')).every(x=>x.variant==='other'));
  assert.ok(!urls.some(url=>url.includes('facebook')));
});

test('wire: actual browser POST origin, no URL referrer or cookies', {timeout: 10000}, async t => {
  let resolveHandoff;
  const received = new Promise(resolve => { resolveHandoff = resolve; });
  const server = createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    if (data && JSON.parse(data).event === 'handoff_opened') resolveHandoff(req.headers);
    res.writeHead(200, { 'Content-Type':'application/json', 'Cache-Control':'private, no-store' });
    res.end(JSON.stringify({noticeOnly:true}));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const { run, until } = await fixture(t, { onWire:true, origin });
  await until('posts().length > 0');
  await run(`document.cookie='fixture=private; Path=/'; tap('calendar')`);
  assert.match(await run('document.cookie'), /fixture=private/);
  const headers = await received;
  assert.equal(headers.origin, origin);
  assert.equal(headers.referer, undefined);
  assert.equal(headers.cookie, undefined);
});
