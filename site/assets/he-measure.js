/* Hebrew landing only. Measurement always runs. The notice is informational:
   הבנתי dismisses it for the tab. No opt-in, no opt-out, no settings. */
(() => {
  'use strict';
  const endpoint = '/api/he-measure';
  const privateFetch = { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', mode: 'same-origin', redirect: 'error' };
  const noticeKey = 'ef_he_notice_closed';

  let ready = false;
  let israel = false;
  window.__EF_PAGE__.legacyAnalyticsAllowed = () => ready;

  function campaignVariant() {
    const query = new URLSearchParams(location.search);
    const creative = query.get('utm_content');
    return query.get('utm_source') === 'meta' && query.get('utm_medium') === 'paid_social' &&
      query.get('utm_campaign') === 'ef-meta-he-il' &&
      ['return8', 'uriel', 'market44', 'hebrewcall', 'beforescroll', 'ownership'].includes(creative)
      ? creative : 'other';
  }
  const variant = campaignVariant();

  /* Anonymous totals only land for Israeli edge connections; the API refuses others. */
  function count(event, detail) {
    if (!ready || !israel) return;
    fetch(endpoint, { ...privateFetch, method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event, detail, variant })
    }).catch(() => {});
  }

  function inView(element) {
    const rect = element.getBoundingClientRect();
    return rect.height > 0 && rect.top < innerHeight && rect.bottom > 0;
  }
  const unseen = ['top', 'figures', 'project', 'apartments', 'menu', 'floor', 'guestbook']
    .map(id => ({ id, section: document.getElementById(id) })).filter(item => item.section);
  const buckets = [25, 50, 75, 100];
  let countedView = false;
  function measureViewport() {
    if (!ready || !israel) return;
    if (!countedView) {
      countedView = true;
      count('page_view', '');
    }
    if (document.hidden) return;
    for (let i = unseen.length - 1; i >= 0; i--) {
      if (inView(unseen[i].section)) {
        count('section_seen', unseen[i].id);
        unseen.splice(i, 1);
      }
    }
    const distance = document.documentElement.scrollHeight - innerHeight;
    const depth = distance > 0 ? (Math.ceil(window.scrollY) / distance) * 100 : 100;
    while (buckets.length && depth >= buckets[0]) count('scroll_depth', String(buckets.shift()));
  }

  let legacyLoading = false;
  let legacyHandoffs = [];
  function startLegacy() {
    if (!ready || legacyLoading || window.EFAnalytics) return;
    legacyLoading = true;
    const script = document.createElement('script');
    script.src = 'assets/analytics.js?v=he-managed';
    script.onload = () => {
      legacyLoading = false;
      if (window.EFAnalytics && legacyHandoffs.length) {
        for (const channel of legacyHandoffs) {
          window.EFAnalytics.track('handoff_opened', { channel, cta_id: 'direct_' + channel });
        }
        window.EFAnalytics.flush();
      }
      legacyHandoffs = [];
    };
    script.onerror = () => { legacyLoading = false; legacyHandoffs = []; };
    document.head.appendChild(script);
  }

  const production = location.origin === 'https://invest.elfortincapital.com';
  const pixelId = String((window.__EF_CONFIG__ || {}).metaPixelId || '');
  const metaAllowed = () => ready && production && /^\d+$/.test(pixelId);
  let pixelStatus = 'idle', pixelActive = false, pixelInitialized = false;
  let metaViewSent = false;
  const contactEvent = channel => ['track', 'Contact', { channel }];
  let metaPending = [];
  function sendToMeta(command) {
    if (!metaAllowed()) return false;
    if (pixelStatus === 'ready' && pixelActive) window.fbq(...command);
    else if (pixelStatus === 'loading') metaPending.push(command);
    else return false;
    return true;
  }
  function syncPixel() {
    if (!metaAllowed()) return;
    if (pixelStatus === 'idle') {
      pixelStatus = 'loading';
      const fbq = window.fbq = function () {
        if (fbq.callMethod) fbq.callMethod.apply(fbq, arguments);
        else fbq.queue.push(arguments);
      };
      window._fbq = fbq;
      fbq.push = fbq;
      fbq.loaded = true;
      fbq.version = '2.0';
      fbq.queue = [];
      const script = document.createElement('script');
      script.async = true;
      script.referrerPolicy = 'no-referrer';
      script.src = 'https://connect.facebook.net/en_US/fbevents.js';
      script.onload = () => {
        pixelStatus = typeof fbq.callMethod === 'function' ? 'ready' : 'failed';
        if (pixelStatus === 'ready' && metaAllowed()) activatePixel();
        else metaPending = [];
      };
      script.onerror = () => { pixelStatus = 'failed'; metaPending = []; };
      document.head.appendChild(script);
    }
    if (pixelActive) return;
    pixelActive = true;
    if (pixelStatus === 'ready') activatePixel();
  }
  function activatePixel() {
    const fbq = window.fbq;
    if (!pixelInitialized) {
      fbq('set', 'autoConfig', false, pixelId);
      fbq('init', pixelId);
      pixelInitialized = true;
    }
    if (!metaViewSent) { fbq('track', 'PageView'); metaViewSent = true; }
    for (const command of metaPending) fbq(...command);
    metaPending = [];
  }

  const prices = document.getElementById('menu');
  let pricesReported = false;
  function reportPricesSeen() {
    if (pricesReported || !prices || document.hidden || !inView(prices)) return;
    pricesReported = sendToMeta(['track', 'ViewContent', { content_name: 'prices' }]);
  }

  const cookie = name => (document.cookie.split('; ').find(pair => pair.startsWith(name + '=')) || '')
    .slice(name.length + 1);
  window.EFMeta = {
    leadSignals: () => metaAllowed()
      ? { eventId: crypto.randomUUID(), fbp: cookie('_fbp'), fbc: cookie('_fbc') } : null,
    leadStored: eventId => { sendToMeta(['track', 'Lead', {}, { eventID: eventId }]); },
  };

  let earlyHandoffs = [];
  function handoff(event) {
    if (event.defaultPrevented) return;
    const link = event.target.closest && event.target.closest('a[data-cta-channel][href]');
    if (!link) return;
    const channel = link.dataset.ctaChannel;
    if (!(channel === 'email' && link.protocol === 'mailto:') &&
        !(channel === 'whatsapp' && link.protocol === 'https:' && link.hostname === 'wa.me') &&
        !(channel === 'calendar' && link.protocol === 'https:' && link.hostname === 'calendar.app.google')) return;
    sendToMeta(contactEvent(channel));
    if (!ready) {
      earlyHandoffs.push(channel);
    } else {
      count('handoff_opened', channel);
      if (legacyLoading && !window.EFAnalytics) legacyHandoffs.push(channel);
    }
  }
  document.addEventListener('click', handoff);

  const byId = id => document.getElementById(id);
  const notice = byId('he-notice');
  const basic = byId('he-basic-notice');
  let dismissed = false;
  let closedInTab = false;
  try { closedInTab = sessionStorage.getItem(noticeKey) === '1'; } catch { /* Optional display preference. */ }

  function refreshNotice() {
    const review = location.hash === '#privacy-notice';
    const showBasic = !dismissed && (!ready || (review && closedInTab));
    basic.hidden = !showBasic;
    notice.hidden = Boolean(dismissed || !basic.open || showBasic || (closedInTab && !review));
  }

  window.addEventListener('hashchange', () => {
    if (location.hash === '#privacy-notice') {
      dismissed = false;
      basic.open = true;
      refreshNotice();
    }
  });
  byId('he-notice-ok').onclick = () => {
    dismissed = true;
    closedInTab = true;
    try { sessionStorage.setItem(noticeKey, '1'); } catch { /* Still closed for this view. */ }
    refreshNotice();
  };

  function startMeasuring() {
    if (ready) return;
    ready = true;
    refreshNotice();
    startLegacy();
    measureViewport();
    syncPixel();
    reportPricesSeen();
    for (const channel of earlyHandoffs) {
      count('handoff_opened', channel);
      if (legacyLoading && !window.EFAnalytics) legacyHandoffs.push(channel);
      if (metaAllowed() && pixelStatus === 'loading') metaPending.push(contactEvent(channel));
    }
    earlyHandoffs = [];
  }

  function viewportChanged() {
    measureViewport();
    reportPricesSeen();
  }
  window.addEventListener('scroll', viewportChanged, { passive: true });
  window.addEventListener('resize', viewportChanged);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) viewportChanged(); });

  refreshNotice();
  const timeout = setTimeout(() => startMeasuring(), 3000);
  (async () => {
    try {
      const res = await fetch(endpoint, { ...privateFetch, method: 'GET' });
      if (res.ok) {
        const region = await res.json();
        israel = region.noticeOnly === true;
      }
    } catch { /* Counters stay off; Meta and detailed analytics still start. */ }
    clearTimeout(timeout);
    startMeasuring();
  })();
})();
