/* Hebrew landing only. Anonymous counters, consented site analytics and
   advertising have separate destinations and separate permission checks. */
(() => {
  'use strict';
  const endpoint = '/api/he-measure';
  const privateFetch = { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', mode: 'same-origin', redirect: 'error' };
  const keys = { legacy: 'ef_analytics_consent', anonymous: 'ef_he_aggregate_consent', detail: 'ef_he_detail_consent', meta: 'ef_he_meta_consent_v1', ilMeta: 'ef_il_pixel_preference' };
  const noticeKey = 'ef_il_notice_closed';
  const choices = {};
  function readChoices() {
    for (const [name, key] of Object.entries(keys)) {
      try { choices[name] = localStorage.getItem(key); } catch { /* Use this document's choice. */ }
    }
  }
  function choose(name, enabled) {
    choices[name] = enabled ? 'accepted' : 'rejected';
    try { localStorage.setItem(keys[name], choices[name]); } catch { /* In-memory only. */ }
  }
  let edgeOptOut = false;
  function privacySignal() {
    return edgeOptOut || navigator.globalPrivacyControl === true ||
      [navigator.doNotTrack, window.doNotTrack, navigator.msDoNotTrack].some(value => value === '1' || value === 'yes');
  }
  readChoices();
  let policy = 'pending';
  // Never override a site-wide rejection automatically, even if an older
  // anonymous preference says yes. An explicit exception is for this view only.
  let anonymousForThisView = false;
  const anonymousChoice = () => choices.legacy === 'rejected' ? anonymousForThisView : choices.anonymous !== 'rejected';
  function chooseAnonymous(enabled) {
    anonymousForThisView = enabled && choices.legacy === 'rejected';
    if (!anonymousForThisView) choose('anonymous', enabled);
  }
  const anonymousAllowed = () => policy === 'anonymous' && !privacySignal() && anonymousChoice();
  // Only genuinely new visitors get regional defaults. A missing category
  // in an older saved choice was off; migration must not turn it on.
  const freshVisitor = () => !Object.values(choices).some(Boolean);
  const detailChoice = () => choices.legacy !== 'rejected' &&
    (choices.detail === 'accepted' || (policy === 'anonymous' && freshVisitor()));
  const legacyAllowed = () => !privacySignal() && (policy === 'anonymous' ? detailChoice() :
    policy === 'opt-in' && choices.legacy === 'accepted');
  window.__EF_PAGE__.legacyAnalyticsAllowed = legacyAllowed;

  function campaignVariant() {
    const query = new URLSearchParams(location.search);
    const creative = query.get('utm_content');
    return query.get('utm_source') === 'meta' && query.get('utm_medium') === 'paid_social' &&
      query.get('utm_campaign') === 'ef-meta-he-il' &&
      ['return8', 'uriel', 'market44', 'hebrewcall', 'beforescroll', 'ownership'].includes(creative)
      ? creative : 'other';
  }
  const variant = campaignVariant();
  function count(event, detail) {
    if (!anonymousAllowed()) return;
    fetch(endpoint, { ...privateFetch, method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event, detail, variant })
    }).catch(() => {});
  }
  const unseen = ['top', 'figures', 'project', 'apartments', 'menu', 'floor', 'guestbook']
    .map(id => ({ id, section: document.getElementById(id) })).filter(item => item.section);
  const buckets = [25, 50, 75, 100];
  let countedView = false;
  function measureViewport() {
    if (!anonymousAllowed()) return;
    if (!countedView) {
      countedView = true;
      count('page_view', '');
    }
    if (document.hidden) return;
    // Visible even on phones where a tall section never fits entirely on screen.
    for (let i = unseen.length - 1; i >= 0; i--) {
      const rect = unseen[i].section.getBoundingClientRect();
      if (rect.height && rect.top < innerHeight && rect.bottom > 0) {
        count('section_seen', unseen[i].id);
        unseen.splice(i, 1);
      }
    }
    const distance = document.documentElement.scrollHeight - innerHeight;
    const depth = distance > 0 ? (Math.ceil(window.scrollY) / distance) * 100 : 100;
    while (buckets.length && depth >= buckets[0]) count('scroll_depth', String(buckets.shift()));
  }

  // The detailed collector never starts on anonymous counts alone.
  let legacyLoading = false;
  let legacyHandoffs = [];
  function startLegacy() {
    if (!legacyAllowed() || legacyLoading || window.EFAnalytics) return;
    legacyLoading = true;
    const script = document.createElement('script');
    script.src = 'assets/analytics.js?v=he-managed';
    script.onload = () => {
      legacyLoading = false;
      if (legacyAllowed() && window.EFAnalytics && legacyHandoffs.length) {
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
  function clearLegacyData() {
    try { localStorage.removeItem('ef_attr'); } catch { /* Storage can be disabled. */ }
    try { sessionStorage.removeItem('ef_visit_id'); } catch { /* Ditto. */ }
  }

  const production = location.origin === 'https://invest.elfortincapital.com';
  const pixelId = String((window.__EF_CONFIG__ || {}).metaPixelId || '');
  function metaChoice() {
    if (policy !== 'anonymous') return choices.meta === 'accepted' && !(policy === 'pending' && choices.ilMeta);
    if (choices.ilMeta) return choices.ilMeta === 'accepted';
    return choices.meta === 'accepted' || freshVisitor();
  }
  const metaAllowed = () => policy !== 'pending' && production && /^\d+$/.test(pixelId) && metaChoice() && !privacySignal();
  let pixelStatus = 'idle', pixelActive = false, pixelInitialized = false;
  let pixelRevoked = false;
  let metaViewSent = false;
  let metaHandoffs = [];
  function clearMetaCookies() {
    if (!production) return;
    for (const name of ['_fbp', '_fbc']) {
      for (const scope of ['', '; Domain=invest.elfortincapital.com', '; Domain=elfortincapital.com']) {
        document.cookie = name + '=; Path=/; Max-Age=0; Secure' + scope;
      }
    }
  }
  function syncPixel() {
    if (!metaAllowed()) {
      metaHandoffs = [];
      if (pixelActive) {
        window.fbq('consent', 'revoke');
        pixelRevoked = true;
        clearMetaCookies();
      }
      pixelActive = false;
      return;
    }
    if (pixelStatus === 'idle') {
      pixelStatus = 'loading';
      // The SDK expects the standard fbq stub. Only a revoke enters its queue.
      // Keep tracking commands here until load so withdrawal can discard them.
      const fbq = window.fbq = function () {
        if (fbq.callMethod) fbq.callMethod.apply(fbq, arguments);
        else fbq.queue.push(arguments);
      };
      window._fbq = fbq;
      fbq.push = fbq;
      fbq.loaded = true;
      fbq.version = '2.0';
      fbq.queue = [];
      if (!freshVisitor()) {
        fbq('consent', 'revoke');
        pixelRevoked = true;
      }
      const script = document.createElement('script');
      script.async = true;
      script.referrerPolicy = 'no-referrer';
      script.src = 'https://connect.facebook.net/en_US/fbevents.js';
      script.onload = () => {
        pixelStatus = typeof fbq.callMethod === 'function' ? 'ready' : 'failed';
        if (pixelStatus === 'ready' && metaAllowed()) activatePixel();
        else metaHandoffs = [];
      };
      script.onerror = () => { pixelStatus = 'failed'; metaHandoffs = []; };
      document.head.appendChild(script);
    }
    if (pixelActive) return;
    pixelActive = true;
    if (pixelStatus === 'ready') activatePixel();
  }
  function activatePixel() {
    const fbq = window.fbq;
    if (!pixelInitialized) {
      fbq('set', 'autoConfig', false, pixelId); // Manual events only; no button or page metadata.
      fbq('init', pixelId);
      pixelInitialized = true;
    }
    // The regional default is not an affirmative consent event.
    if (pixelRevoked) { fbq('consent', 'grant'); pixelRevoked = false; }
    if (!metaViewSent) { fbq('track', 'PageView'); metaViewSent = true; }
    for (const channel of metaHandoffs) fbq('trackCustom', 'ContactIntent', { channel });
    metaHandoffs = [];
  }

  let earlyHandoffs = [];
  function handoff(event) {
    if (event.defaultPrevented || privacySignal()) return;
    const link = event.target.closest && event.target.closest('a[data-cta-channel][href]');
    if (!link) return;
    const channel = link.dataset.ctaChannel;
    if (!(channel === 'email' && link.protocol === 'mailto:') &&
        !(channel === 'whatsapp' && link.protocol === 'https:' && link.hostname === 'wa.me') &&
        !(channel === 'calendar' && link.protocol === 'https:' && link.hostname === 'calendar.app.google')) return;
    if (metaAllowed()) {
      if (pixelStatus === 'ready' && pixelActive) window.fbq('trackCustom', 'ContactIntent', { channel });
      else if (pixelStatus === 'loading') metaHandoffs.push(channel);
    }
    if (policy === 'pending') {
      const anonymous = anonymousChoice(), legacy = choices.legacy === 'accepted';
      earlyHandoffs.push({ channel, anonymous, legacy, detail: detailChoice(), meta: metaChoice() });
    } else {
      if (anonymousAllowed()) count('handoff_opened', channel);
      if (legacyAllowed() && legacyLoading && !window.EFAnalytics) legacyHandoffs.push(channel);
    }
    // Once loaded, desk.js itself calls EFAnalytics for the legacy collector.
  }
  document.addEventListener('click', handoff);

  const byId = id => document.getElementById(id);
  const notice = byId('he-notice'), settings = byId('he-settings');
  const basic = byId('he-basic-notice'), basicCopy = byId('he-basic-copy');
  const loadingCopy = basicCopy.textContent;
  const first = byId('he-first'), advertising = byId('he-meta');
  let dismissed = false;
  let closedInTab = false;
  try { closedInTab = sessionStorage.getItem(noticeKey) === '1'; } catch { /* Optional display preference. */ }
  function refreshNotice() {
    const il = policy === 'anonymous', blocked = privacySignal();
    const alreadyChose = il ? !freshVisitor() : choices.legacy;
    // The static notice can be read and dismissed even without this script.
    // Displaying it (including via the direct link) never changes permission.
    const review = location.hash === '#privacy-notice';
    const informed = blocked || policy === 'pending' || (review && alreadyChose);
    basicCopy.textContent = blocked ? 'הדפדפן ביקש שלא לעקוב. המדידה באתר ובפייסבוק כבויה.' :
      review && alreadyChose ? 'העדפות הפרטיות שלכם נשמרו. אפשר לשנות אותן בהגדרות הפרטיות בתחתית העמוד.' : loadingCopy;
    basic.hidden = Boolean(dismissed || !informed);
    notice.hidden = Boolean(dismissed || !basic.open || informed || alreadyChose || (il && closedInTab && !review));
    byId('he-il-notice').hidden = !il;
    byId('he-other-notice').hidden = il;
    byId('he-summary').textContent = 'מדידת השימוש באתר ומדידת פרסום ב־Meta הן לבחירתכם בלבד.';
    byId('he-meta-offer').hidden = blocked || Boolean(choices.meta) || choices.legacy === 'rejected';
  }
  function refreshSettings() {
    const blocked = privacySignal();
    byId('he-signal').hidden = !blocked;
    byId('he-first-label').textContent = policy === 'pending' ? 'הגדרת המדידה באתר נטענת…' :
      policy === 'anonymous' && choices.legacy === 'rejected' ? 'מדידה באתר נדחתה בעבר. אפשר לאפשר ספירה אנונימית לביקור הנוכחי בלבד.' :
      policy === 'anonymous' ? 'ספירה אנונימית בעמוד הזה, ללא מזהה ביקור או עוגיות מדידה.' :
      'אנליטיקה של האתר: שמירת מזהה ביקור, מקור ההגעה ופעילות באתר לצורך מדידה.';
    first.disabled = blocked || policy === 'pending';
    first.checked = policy === 'anonymous' ? anonymousAllowed() : legacyAllowed();
    byId('he-detail-option').hidden = policy !== 'anonymous';
    byId('he-detail').disabled = blocked || choices.legacy === 'rejected';
    byId('he-detail').checked = policy === 'anonymous' && legacyAllowed();
    advertising.disabled = blocked || policy === 'pending';
    advertising.checked = !blocked && metaChoice();
  }
  function closeSettings() {
    if (typeof settings.close === 'function') settings.close();
    else settings.removeAttribute('open');
  }
  function openSettings() {
    refreshSettings();
    if (typeof settings.showModal === 'function') settings.showModal();
    else settings.setAttribute('open', '');
  }
  document.querySelectorAll('[data-consent-settings]').forEach(button => button.addEventListener('click', openSettings));
  if (location.hash === '#privacy-settings') openSettings();
  window.addEventListener('hashchange', () => {
    if (location.hash === '#privacy-notice') {
      dismissed = false;
      basic.open = true;
      refreshNotice();
    } else if (location.hash === '#privacy-settings' && !settings.open) openSettings();
  });
  byId('he-il-close').onclick = () => {
    dismissed = true;
    closedInTab = true;
    try { sessionStorage.setItem(noticeKey, '1'); } catch { /* Still closed for this view. */ }
    refreshNotice();
  };
  byId('he-dismiss').onclick = () => { dismissed = true; refreshNotice(); };
  function answerMeta(enabled) {
    if (privacySignal()) return;
    setExplicitMetaChoice(enabled);
    dismissed = true;
    applyChoices();
  }
  byId('he-meta-yes').onclick = () => answerMeta(true);
  byId('he-meta-no').onclick = () => answerMeta(false);
  function setExplicitMetaChoice(enabled) {
    choose('meta', enabled);
    if (choices.ilMeta) choose('ilMeta', enabled);
  }
  byId('he-cancel').onclick = closeSettings;
  byId('he-save').onclick = () => {
    dismissed = true;
    if (!privacySignal()) {
      if (policy === 'anonymous' && first.checked !== anonymousChoice()) chooseAnonymous(first.checked);
      if (policy === 'anonymous') {
        if (!byId('he-detail').disabled) choose('detail', byId('he-detail').checked);
        choose('ilMeta', advertising.checked);
        if (!advertising.checked && choices.meta === 'accepted') choose('meta', false);
      }
      if (policy === 'opt-in') {
        choose('legacy', first.checked);
        if (!first.checked) clearLegacyData();
      }
      if (policy === 'opt-in' && advertising.checked !== (choices.meta === 'accepted')) {
        setExplicitMetaChoice(advertising.checked);
      }
      if (!advertising.checked && !pixelActive) clearMetaCookies();
    }
    closeSettings();
    applyChoices();
  };
  function applyChoices() {
    refreshNotice();
    // The old collector retains its visit in memory. Drop unsent events before
    // reloading on withdrawal, exactly as its own consent UI does.
    if (!legacyAllowed() && window.EFAnalytics) {
      window.EFAnalytics.flush();
      clearLegacyData();
      if (!metaAllowed()) syncPixel();
      location.reload();
      return;
    }
    if (!legacyAllowed()) legacyHandoffs = [];
    startLegacy();
    measureViewport();
    syncPixel();
  }
  function restoreChoices() {
    anonymousForThisView = false;
    readChoices();
    for (const item of earlyHandoffs) {
      item.anonymous &&= anonymousChoice();
      item.legacy &&= choices.legacy === 'accepted';
      item.detail &&= detailChoice();
      item.meta &&= metaChoice();
    }
    applyChoices();
    if (settings.open) refreshSettings();
  }
  window.addEventListener('storage', event => {
    if (event.key === null || Object.values(keys).includes(event.key)) restoreChoices();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) restoreChoices(); });
  window.addEventListener('scroll', measureViewport, { passive: true });
  window.addEventListener('resize', measureViewport);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) measureViewport(); });

  function finishPolicy(il) {
    if (policy !== 'pending') return;
    policy = il ? 'anonymous' : 'opt-in';
    const policyUrl = il ? 'privacy-policy-he.html' : 'privacy-policy-en.html';
    document.querySelectorAll('[data-he-policy]').forEach(link => { link.href = policyUrl; });
    if (privacySignal()) clearMetaCookies();
    if (settings.open) refreshSettings();
    applyChoices();
    for (const item of earlyHandoffs) {
      if (anonymousAllowed() && item.anonymous) count('handoff_opened', item.channel);
      if (legacyAllowed() && (il ? item.detail : item.legacy)) legacyHandoffs.push(item.channel);
      if (metaAllowed() && item.meta && pixelStatus === 'loading') metaHandoffs.push(item.channel);
    }
    earlyHandoffs = [];
  }
  refreshNotice();
  const timeout = setTimeout(() => finishPolicy(false), 3000);
  (async () => {
    let il = false;
    try {
      const res = await fetch(endpoint, { ...privateFetch, method: 'GET' });
      if (res.ok) {
        const region = await res.json();
        edgeOptOut = region.privacyOptOut === true;
        il = region.noticeOnly === true || (edgeOptOut && region.isIsrael === true);
      }
    } catch { /* Unknown country or unavailable endpoint: opt-in only. */ }
    clearTimeout(timeout);
    finishPolicy(il);
  })();
})();
