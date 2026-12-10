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
const ilMetaKey = 'ef_il_pixel_preference';
const measurementKeys = [legacyKey, aggregateKey, detailKey, metaKey, ilMetaKey];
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
  const seed = await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `
    for (const [k,v] of Object.entries(${JSON.stringify(stored)})) localStorage.setItem(k,v);
  ` });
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
    // See whether production handlers prevented navigation, then suppress it for the fixture.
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
    window.save = () => document.getElementById('he-save').click();
    window.posts = () => audit.fetches.filter(x => x.method === 'POST' && x.url === '/api/he-measure').map(x => x.body);
    window.leads = () => audit.fetches.filter(x => x.url === '/api/leads').map(x => x.body);
    window.sendCallback = fields => {
      const form = document.querySelector('[data-form]');
      for (const [name, value] of Object.entries(fields)) form.elements[name].value = value;
      form.querySelector('[data-submit]').click();
    };
    window.metaEvents = name => audit.deliveredPixel.filter(x => x[1] === name);
    window.measurementChoices = () => Object.fromEntries(${JSON.stringify(measurementKeys)}
      .filter(k => localStorage.getItem(k) !== null).map(k => [k,localStorage.getItem(k)]));
    window.checkedOptions = () => ['he-first','he-meta'].map(id => document.getElementById(id).checked);
  ` });
  await cmd('Page.navigate', { url: origin + '/index-he' + query });
  const ready = `(${!!onWire || !!noScripts} || typeof resolveGeo === 'function') && [...document.scripts].some(s => s.src.includes('/desk.js')) && document.readyState !== 'loading'`;
  await until(ready);
  // Reloads must read the visitor's latest choices, not reapply the fixture.
  await cmd('Page.removeScriptToEvaluateOnNewDocument', { identifier: seed.identifier });
  const reload = async (beforeReload = '') => {
    await run(`window.leavingTestDocument = true; ${beforeReload}; location.reload()`);
    await until(`!window.leavingTestDocument && (${ready})`);
  };
  const openSettings = async () => {
    await until(`visible('footer [data-consent-settings]')`);
    await run(`document.querySelector('footer [data-consent-settings]').click()`);
    await until(`visible('#he-settings[open]')`);
  };
  return { ...page, run, until, reload, openSettings };
}

async function assertNoSettings(run) {
  assert.doesNotMatch(await run(`document.querySelector('footer').innerText`), /הגדרות פרטיות/);
  assert.equal(await run(`visible('[data-consent-settings], a[href$="#privacy-settings"]')`), false);
  assert.equal(await run(`!!document.querySelector('#he-settings[open]')`), false);
}

test('IL with only a saved aggregate opt-in: anonymous allowlist, fast clicks, visibility and scroll', async t => {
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
  assert.equal(await run('audit.handoffs'), 3);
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
    ['track','PageView'], ['track','Contact',{channel:'calendar'}], ['track','Contact',{channel:'whatsapp'}],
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
  const { run, until, reload, openSettings } = await fixture(t);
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
  assert.deepEqual(await run('audit.deliveredPixel'), [['track','PageView'],['track','Contact',{channel:'email'}]]);
  await reload();
  await run('resolveGeo(true)');
  await until(`!!window.EFAnalytics && audit.deliveredPixel.length > 0`);
  assert.equal(await run(`document.getElementById('he-notice').hidden`), true);
  await reload();
  await run('resolveGeo(false)');
  await openSettings();
  assert.deepEqual(await run('checkedOptions()'), [false,false]);
  assert.equal(await run(`typeof fbq + ':' + typeof EFAnalytics`), 'undefined:undefined');
});

test('IL: the footer offers the policy, and neither a direct settings link nor a later hash opens settings', async t => {
  const { run, until } = await fixture(t, { query:'#privacy-settings' });
  await assertNoSettings(run);
  await run('resolveGeo(true)');
  await until(`visible('#he-il-close')`);
  await assertNoSettings(run);
  assert.equal(await run(`visible('footer a[href$="privacy-policy-he.html"]')`), true);
  await run(`document.getElementById('he-il-close').click(); goToHash('top')`);
  await run(`goToHash('privacy-settings')`);
  await assertNoSettings(run);
  assert.deepEqual(await run('measurementChoices()'), {});
});

test('outside IL: a direct settings link waits for lookup, then opens the opt-in dialog', async t => {
  const { run, until, openSettings } = await fixture(t, { query:'#privacy-settings' });
  await assertNoSettings(run);
  await run('resolveGeo(false)');
  await until(`visible('#he-settings[open]')`);
  assert.deepEqual(await run('checkedOptions()'), [false,false]);
  assert.equal(await run(`visible('footer a[href$="privacy-policy-en.html"]')`), true);
  await run(`document.getElementById('he-cancel').click()`);
  await openSettings();
  assert.equal(await run(`document.querySelectorAll('#he-settings input[type=checkbox]').length`), 2);
  await run(`document.getElementById('he-cancel').click(); goToHash('top')`);
  await run(`goToHash('privacy-settings')`);
  assert.equal(await run(`visible('#he-settings[open]')`), true);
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
  await assertNoSettings(run);
  assert.equal(await run(`document.querySelector('#he-basic-notice a').getClientRects().length`), 1);
  assert.equal(await run(`new URL(document.querySelector('#he-basic-notice a').href).pathname`), '/privacy-policy-he.html');
  await run(`document.querySelector('#he-basic-notice summary').click()`);
  assert.equal(await run(`document.getElementById('he-basic-notice').open`), false);
  assert.deepEqual(await run('[audit.fetches, audit.pixel, audit.legacy]'), [[],[],[]]);
});

test('direct IL notice link remains readable and dismissible without replacing a refusal', async t => {
  const { run, until } = await fixture(t, { stored:{[metaKey]:'rejected'}, query:'#privacy-notice' });
  await run(`resolveGeo(true)`);
  await until(`visible('#he-basic-notice a[href$="privacy-policy-he.html"], #he-il-notice a[href$="privacy-policy-he.html"]')`);
  await assertNoSettings(run);
  await run(`[...document.querySelectorAll('#he-basic-notice summary, #he-il-close')].find(el => el.checkVisibility()).click()`);
  assert.equal(await run(`visible('#he-basic-notice a, #he-il-close')`), false);
  assert.equal(await run(`localStorage.getItem('${metaKey}')`), 'rejected');
  assert.equal(await run(`typeof fbq`), 'undefined');
});

for (const opts of [{ stored: { [legacyKey]: 'rejected', [aggregateKey]: 'accepted', [detailKey]:'accepted' } },
                    ...['doNotTrack','globalPrivacyControl'].flatMap(signal => [
                      {signal}, {signal, stored:Object.fromEntries(measurementKeys.map(key=>[key,'accepted']))},
                    ])]) {
  test(`IL denial: ${opts.signal || 'legacy rejection'} (${opts.stored ? 'saved choices' : 'no choices'})`, async t => {
    const { run, urls } = await fixture(t, opts);
    await run(`tap('whatsapp'); resolveGeo(true);`);
    await run(`tap('calendar')`);
    await assertNoSettings(run);
    if (opts.signal) {
      assert.equal(await run(`visible('#he-basic-notice a')`), true);
      assert.match(await run(`document.querySelector('#he-basic-copy').innerText`), /כבויה/);
      await run(`document.querySelector('#he-basic-notice summary').click()`);
      assert.equal(await run(`visible('#he-basic-notice a')`), false);
    }
    assert.deepEqual(await run('posts()'), []);
    assert.deepEqual(await run('measurementChoices()'), opts.stored || {});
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
  [{ [ilMetaKey]:'rejected', [detailKey]:'accepted', [metaKey]:'accepted' }, [true,true,false]],
  [{ [ilMetaKey]:'accepted' }, [true,false,true]],
  [{ [aggregateKey]:'rejected' }, [false,false,false]],
  [{ [aggregateKey]:'rejected', [detailKey]:'accepted', [metaKey]:'accepted' }, [false,true,true]],
]) {
  test(`IL preserves existing measurement choices: ${JSON.stringify(stored)}`, async t => {
    const { run, until } = await fixture(t, { stored });
    const [aggregate, detail, meta] = expected;
    await run(`tap('calendar'); resolveGeo(true)`);
    await assertNoSettings(run);
    if (detail) await until(`!!window.EFAnalytics`);
    if (meta) await until(`audit.deliveredPixel.length > 0`);
    await run(`tap('email'); window.EFAnalytics?.flush()`);
    if (detail) await until(`audit.legacy.some(x=>x.event==='handoff_opened')`);
    assert.deepEqual(await run(`posts().filter(x=>x.event==='handoff_opened').map(x=>x.detail)`), aggregate ? ['calendar','email'] : []);
    assert.equal(await run(`!!document.querySelector('script[src*="/analytics.js"]')`), detail);
    assert.equal(await run(`!!document.querySelector('script[src*="fbevents.js"]')`), meta);
    const metaChannels = stored[metaKey] === 'accepted' && !stored[ilMetaKey] ? ['calendar','email'] : ['email'];
    assert.deepEqual(await run('audit.deliveredPixel'), meta
      ? [['track','PageView'], ...metaChannels.map(channel => ['track','Contact',{channel}])] : []);
    assert.deepEqual(await run('measurementChoices()'), stored);
  });
}

for (const isIsrael of [true,false]) {
  test(`edge-only privacy signal suppresses saved grants ${isIsrael ? 'inside' : 'outside'} IL`, async t => {
    const stored = Object.fromEntries(measurementKeys.map(key => [key, 'accepted']));
    const { run, until, urls } = await fixture(t, { stored, query:'#privacy-settings' });
    await run(`tap('calendar'); resolveGeo({noticeOnly:false, privacyOptOut:true, isIsrael:${isIsrael}})`);
    if (isIsrael) {
      await until(`document.querySelector('#he-basic-copy').innerText.includes('כבויה')`);
      await assertNoSettings(run);
    } else {
      await until(`visible('#he-settings[open] #he-signal')`);
      assert.deepEqual(await run('checkedOptions()'), [false,false]);
    }
    await run(`tap('email')`);
    assert.deepEqual(await run('measurementChoices()'), stored);
    assert.deepEqual(await run('[posts(), audit.legacy, audit.deliveredPixel]'), [[],[],[]]);
    assert.ok(!urls.some(url => /facebook|analytics\.js/.test(url)));
  });
}

for (const [label, geo] of [['outside IL',false],['missing country policy',undefined],['not boolean true','true'],
                            ['HTTP error with an IL body','http-error'],['network error','error']]) {
  test(`${label}: dismissing without opt-in never starts tracking`, async t => {
    const { run, until, urls, openSettings } = await fixture(t);
    await run(`tap('calendar'); resolveGeo(${JSON.stringify(geo)})`);
    await until(`document.getElementById('he-dismiss').getClientRects().length > 0`);
    await run(`document.getElementById('he-dismiss').click(); tap('whatsapp')`);
    await openSettings();
    assert.deepEqual(await run('checkedOptions()'), [false,false]);
    assert.deepEqual(await run('[posts(), audit.legacy, audit.deliveredPixel]'), [[],[],[]]);
    assert.ok(!urls.some(url => /facebook|analytics\.js/.test(url)));
    assert.deepEqual(await run('measurementChoices()'), {});
  });
}

test('a late IL response cannot change a lookup that timed out to opt-in', async t => {
  const { run, until, urls, openSettings } = await fixture(t);
  await run(`tap('email')`);
  await until(`document.getElementById('he-dismiss').getClientRects().length > 0`);
  await run(`resolveGeo(true)`);
  await openSettings();
  await run(`tap('whatsapp')`);
  assert.deepEqual(await run('checkedOptions()'), [false,false]);
  assert.deepEqual(await run('[posts(), audit.legacy, audit.deliveredPixel]'), [[],[],[]]);
  assert.ok(!urls.some(url => /facebook|analytics\.js/.test(url)));
});

test('withdrawing both opt-ins outside IL clears identifiers and survives reload', async t => {
  const { run, until, reload, openSettings } = await fixture(t, { stored:{ [legacyKey]:'accepted', [metaKey]:'accepted' } });
  await run('resolveGeo(false)');
  await until(`!!window.EFAnalytics && audit.deliveredPixel.length === 1`);
  assert.match(await run('document.cookie'), /_fbp=/);
  assert.ok(await run(`sessionStorage.getItem('ef_visit_id')`));
  await openSettings();
  assert.deepEqual(await run('checkedOptions()'), [true,true]);
  await reload(`for (const id of ['he-first','he-meta']) document.getElementById(id).click(); save()`);
  await run('resolveGeo(false)');
  await openSettings();
  await run(`tap('email')`);
  assert.deepEqual(await run('checkedOptions()'), [false,false]);
  assert.deepEqual(await run('measurementChoices()'), { [legacyKey]:'rejected', [metaKey]:'rejected' });
  assert.deepEqual(await run('[posts(), audit.legacy, audit.deliveredPixel]'), [[],[],[]]);
  assert.equal(await run(`typeof fbq + ':' + typeof EFAnalytics`), 'undefined:undefined');
  assert.deepEqual(await run(`[document.cookie, localStorage.getItem('ef_attr'), sessionStorage.getItem('ef_visit_id')]`), ['',null,null]);
  assert.equal(await run('audit.handoffs'), 1);
});

test('an old IL-only Pixel grant does not apply outside IL or override a subsequent refusal', async t => {
  const { run, until, reload, openSettings } = await fixture(t, { stored:{ [ilMetaKey]:'accepted' } });
  await run(`tap('email'); resolveGeo(false)`);
  await openSettings();
  await run(`tap('whatsapp')`);
  assert.deepEqual(await run('checkedOptions()'), [false,false]);
  assert.deepEqual(await run('[posts(), audit.legacy, audit.deliveredPixel]'), [[],[],[]]);
  assert.equal(await run(`typeof fbq + ':' + typeof EFAnalytics`), 'undefined:undefined');
  await run(`document.getElementById('he-cancel').click()`);
  await until(`document.getElementById('he-meta-no').getClientRects().length > 0`);
  await reload(`document.getElementById('he-meta-no').click()`);
  await run(`resolveGeo(true)`);
  await until(`posts().some(x=>x.event==='page_view')`);
  await assertNoSettings(run);
  assert.deepEqual(await run(`[localStorage.getItem('${metaKey}'), !!document.querySelector('script[src*="fbevents.js"]')]`),
    ['rejected',false]);
});

test('outside Israel a new visitor may explicitly enable only Meta without replaying earlier handoffs', async t => {
  const { run, until } = await fixture(t);
  await run(`tap('email'); resolveGeo(false)`);
  await until(`document.getElementById('he-meta-yes').getClientRects().length > 0`);
  await run(`tap('calendar'); document.getElementById('he-meta-yes').click()`);
  await until(`audit.deliveredPixel.length > 0`);
  await run(`tap('whatsapp')`);
  assert.ok(await run(`audit.pixel.some(x=>x[0]==='consent' && x[1]==='grant')`));
  assert.deepEqual(await run('audit.deliveredPixel'), [['track','PageView'],['track','Contact',{channel:'whatsapp'}]]);
  assert.equal(await run(`localStorage.getItem('${metaKey}')`), 'accepted');
  assert.equal(await run('typeof EFAnalytics'), 'undefined');
  assert.deepEqual(await run('posts()'), []);
});

test('unknown/error: first-party opt-in works without Google, duplicate consent UI or pre-consent replay', async t => {
  const { run, until, urls, openSettings } = await fixture(t);
  await run(`tap('email'); resolveGeo('error')`);
  await until(`!document.getElementById('he-notice').hidden`);
  assert.ok(!urls.some(url => /analytics\.js/.test(url)));
  await openSettings();
  await run(`document.getElementById('he-first').click(); save()`);
  await until('!!window.EFAnalytics');
  await run(`tap('calendar')`);
  await until(`audit.legacy.some(x => x.event==='handoff_opened')`);
  assert.deepEqual(await run(`audit.legacy.filter(x => x.event==='handoff_opened').map(x=>x.channel)`), ['calendar']);
  assert.equal(await run(`audit.legacy.filter(x=>x.event==='page_view').length`), 1);
  assert.deepEqual(await run('posts()'), []);
  await openSettings();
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
  const { run, until, releaseLegacy, openSettings } = await fixture(t, { stored:{ [legacyKey]:'accepted' }, delayLegacy:true });
  await run(`tap('whatsapp'); resolveGeo(false)`);
  await until(`Array.from(document.scripts).some(s=>s.src.includes('analytics.js'))`);
  await openSettings();
  await run(`document.getElementById('he-first').click(); save(); tap('email')`);
  const loaded = run(`new Promise(resolve=>document.querySelector('script[src*="analytics.js"]').addEventListener('load',()=>resolve(true)))`);
  releaseLegacy();
  await loaded;
  assert.equal(await run('typeof EFAnalytics'), 'undefined');
  assert.equal(await run(`sessionStorage.getItem('ef_visit_id')`), null);
  assert.deepEqual(await run('audit.legacy'), []);
  assert.equal(await run('audit.handoffs'), 2);
});

test('explicit Pixel starts manual-only; withdrawal clears pending events and both cookie scopes', async t => {
  const { run, until, releasePixel, urls, openSettings } = await fixture(t, { delayPixel: true, stored: { [legacyKey]: 'accepted' } });
  await run(`tap('email'); resolveGeo(false)`);
  await openSettings();
  assert.ok(!urls.some(url => url.includes('facebook')));
  const toggle = `document.getElementById('he-meta').click(); save()`;
  await run(toggle);
  await until(`typeof fbq === 'function'`);
  await run(`tap('whatsapp')`);
  await openSettings();
  await run(`${toggle}; tap('email')`);
  releasePixel();
  await until(`typeof fbq.callMethod==='function'`);
  assert.ok((await run('audit.pixel')).every(x => x[0]==='consent' && x[1]==='revoke'));
  await openSettings();
  await run(toggle);
  await run(`document.querySelector('[data-cta="masthead_talk"]').click(); tap('calendar');`);
  let calls = await run('audit.pixel');
  assert.deepEqual(calls.filter(x=>x[0]==='track'), [['track','PageView'],['track','Contact',{channel:'calendar'}]]);
  const pixelId = await run('window.__EF_CONFIG__.metaPixelId');
  assert.deepEqual(calls.filter(x=>x[0]==='set' || x[0]==='init'),
    [['set','autoConfig',false,pixelId],['init',pixelId]]);
  assert.ok(calls.some(x=>x[0]==='consent' && x[1]==='grant'));
  assert.deepEqual(await run('audit.deliveredPixel'), [['track','PageView'],['track','Contact',{channel:'calendar'}]]);
  assert.match(await run('document.cookie'), /_fbp=/);
  await openSettings();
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
  await until(`audit.deliveredPixel.filter(x=>x[1]==='Contact').length===2`);
  await run(`tap('calendar')`);
  assert.deepEqual(await run('audit.deliveredPixel'), [
    ['track','PageView'], ['track','Contact',{channel:'whatsapp'}],
    ['track','Contact',{channel:'email'}], ['track','Contact',{channel:'calendar'}],
  ]);
  assert.deepEqual(await run('posts()'), []);
});

test('callback form: a name and a phone suffice; Meta gets one Lead, with the id the server got, only once stored', async t => {
  const { run, until } = await fixture(t);
  await run('resolveGeo(true)');
  await until(`metaEvents('PageView').length === 1`);
  await run(`sendCallback({})`);
  assert.deepEqual(await run(`['name','phone','email'].map(field => !document.querySelector('[data-error-for="'+field+'"]').hidden)`),
    [true,true,false]);
  await run(`sendCallback({ name:'דנה', phone:'054-1234567', email:'dana@' })`);
  assert.equal(await run(`document.querySelector('[data-error-for="email"]').hidden`), false);
  assert.deepEqual(await run('leads()'), []);

  await run(`window.leadStoreDown = true; sendCallback({ email:'' })`);
  await until(`document.querySelector('[data-status]').classList.contains('is-error')`);
  assert.equal(await run(`document.querySelector('[data-status] a').hostname`), 'wa.me');
  assert.deepEqual(await run(`metaEvents('Lead')`), []);

  await run(`window.leadStoreDown = false; sendCallback({})`);
  await until(`document.getElementById('form-received').open`);
  const [lost, stored] = await run('leads()');
  assert.match(stored.meta_event_id, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.notEqual(stored.meta_event_id, lost.meta_event_id);
  const { name, phone, email, source, fbp, fbc } = stored;
  assert.deepEqual({ name, phone, email, source, fbp, fbc },
    { name:'דנה', phone:'054-1234567', email:'', source:'short', fbp:'fixture', fbc:'fixture' });
  assert.equal(new URL(stored.page).pathname, '/index-he');
  assert.deepEqual(await run(`metaEvents('Lead')`), [['track','Lead',{},{eventID:stored.meta_event_id}]]);
  assert.equal(await run(`document.querySelector('[data-form]').elements.name.value`), '');
});

test('outside IL without opt-in the callback form still works and tells Meta nothing', async t => {
  const { run, until, urls } = await fixture(t);
  await run(`resolveGeo(false)`);
  await until(`document.getElementById('he-dismiss').getClientRects().length > 0`);
  await run(`sendCallback({ name:'Dana', phone:'+49 30 1234567' })`);
  await until(`document.getElementById('form-received').open`);
  const [lead] = await run('leads()');
  assert.deepEqual(Object.keys(lead).filter(key => /meta|fb/.test(key)), []);
  assert.equal(await run(`typeof fbq`), 'undefined');
  assert.ok(!urls.some(url => /facebook|analytics\.js/.test(url)));
});

test('reaching the prices tells Meta once, and only a visitor Meta may measure', async t => {
  const showPrices = `document.getElementById('menu').scrollIntoView({behavior:'instant'}); window.dispatchEvent(new Event('scroll'))`;
  const { run, until } = await fixture(t);
  await run('resolveGeo(true)');
  await until(`metaEvents('PageView').length === 1`);
  assert.deepEqual(await run(`metaEvents('ViewContent')`), []);
  await run(showPrices);
  await until(`metaEvents('ViewContent').length > 0`);
  await run(`window.scrollTo({top:0,behavior:'instant'}); ${showPrices}`);
  assert.deepEqual(await run('audit.deliveredPixel'), [['track','PageView'],['track','ViewContent',{content_name:'prices'}]]);

  const refused = await fixture(t, { stored:{ [metaKey]:'rejected' } });
  await refused.run(`resolveGeo(true)`);
  await refused.until(`posts().some(x=>x.event==='page_view')`);
  await refused.run(showPrices);
  await refused.until(`posts().some(x=>x.event==='section_seen' && x.detail==='menu')`);
  assert.equal(await refused.run(`typeof fbq`), 'undefined');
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
