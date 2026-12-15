/**
 * The replay player. Lists the recorded visits, then scrolls the page the way
 * one of them scrolled it.
 */

import { depthAt, frameIndexAt } from './tape.mjs';

/* The tape stores how far down the page they were, not the size of their
   screen. These stand in for the three device classes the page records. */
const DEVICES = {
  mobile: { width: 390, height: 760 },
  tablet: { width: 820, height: 1090 },
  desktop: { width: 1280, height: 760 },
};

const SOURCES = {
  local: 'Visits recorded on this machine',
  live: 'Visits on the live site',
};

const NO_VISITS = {
  local: 'No visit recorded on this machine yet. Open the page on the local server, scroll it, then press Refresh visits.',
  live: 'No taped visit yet. Visits are taped once the recorder is on the live site.',
};

/* The page's own notices would cover what the visitor was reading, and its
   smooth scrolling would lag behind the tape. */
const QUIET_PAGE = `
  .he-privacy, #ef-consent { display: none !important; }
  html { scroll-behavior: auto !important; }
`;

/* A browser that was in the background must not jump the tape forward. */
const LONGEST_STEP_MS = 100;
const STAGE_PADDING = 32;

const find = (name) => document.querySelector(`[data-${name}]`);
const ui = {
  source: find('source'),
  refresh: find('refresh'),
  visits: find('visits'),
  status: find('status'),
  stage: find('stage'),
  fit: find('fit'),
  page: find('page'),
  notes: find('notes'),
  facts: find('facts'),
  play: find('play'),
  speed: find('speed'),
  clock: find('clock'),
  scrub: find('scrub'),
  stops: find('stops'),
  story: find('story'),
};

const state = {
  source: 'live',
  visits: [],
  open: null,
  tape: null,
  sections: [],
  section: undefined,
  clock: 0,
  playing: false,
  speed: 1,
  steppedAt: 0,
};

/* ---------- words ---------- */

const opened = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function clockTime(ms) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function stayed(ms) {
  return ms < 1000 ? 'under 1 s' : `${Math.round(ms / 1000)} s`;
}

function sectionTitle(id) {
  return state.sections.find((section) => section.id === id)?.title || id || 'the page';
}

/* Visit data arrives from URL parameters anyone can write, so it only ever
   becomes text. */
function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function showStatus(text) {
  ui.status.textContent = text;
  ui.status.hidden = !text;
}

async function readJson(url) {
  const response = await fetch(url);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'The request failed.');
  return body;
}

/* ---------- the list of visits ---------- */

function isOpen(visit) {
  return (
    state.open?.visit_id === visit.visit_id && state.open?.page_id === visit.page_id
  );
}

function visitButton(visit) {
  const button = node('button', 'visit');
  button.type = 'button';
  button.setAttribute('aria-current', String(isOpen(visit)));
  button.append(
    node('span', 'visit__ad', visit.ad || 'No ad named'),
    node(
      'span',
      'visit__detail',
      `${opened.format(new Date(visit.started_at))} · ${visit.device || 'unknown device'}`
    ),
    node(
      'span',
      'visit__detail',
      `${visit.read_seconds ?? 0} s on screen · ${visit.deepest ?? 0}% down`
    )
  );
  button.addEventListener('click', () => openVisit(visit));

  const item = node('li');
  item.append(button);
  return item;
}

function showVisits() {
  ui.visits.replaceChildren(...state.visits.map(visitButton));
  showStatus(state.visits.length ? '' : NO_VISITS[state.source]);
}

async function loadVisits() {
  showStatus('Reading visits…');
  try {
    const { source, visits } = await readJson('/replay/visits');
    state.source = source;
    state.visits = visits;
    ui.source.textContent = SOURCES[source];
    showVisits();
    if (!state.open && visits.length) await openVisit(visits[0]);
  } catch (err) {
    showStatus(err.message);
  }
}

/* ---------- the page ---------- */

function pageDocument() {
  return ui.page.contentWindow.document;
}

function fitDevice() {
  const device = DEVICES[state.open?.device] || DEVICES.mobile;
  const room = ui.stage.getBoundingClientRect();
  const scale = Math.min(
    1,
    (room.width - STAGE_PADDING) / device.width,
    (room.height - STAGE_PADDING) / device.height
  );
  ui.fit.style.width = `${device.width * scale}px`;
  ui.fit.style.height = `${device.height * scale}px`;
  ui.page.style.width = `${device.width}px`;
  ui.page.style.height = `${device.height}px`;
  ui.page.style.transform = `scale(${scale})`;
}

function quietPage() {
  const style = pageDocument().createElement('style');
  style.textContent = QUIET_PAGE;
  pageDocument().head.append(style);
}

function loadPage(url) {
  return new Promise((resolve) => {
    ui.page.addEventListener(
      'load',
      () => {
        quietPage();
        resolve();
      },
      { once: true }
    );
    /* A new address each time, so the page starts again from its top. */
    ui.page.src = `${url}?replay=${Date.now()}`;
  });
}

/* The page names its own sections, in the order they are read. */
function pageSections() {
  return [...pageDocument().querySelectorAll('[data-section-id]')].map((section) => {
    const id = section.getAttribute('data-section-id');
    /* innerText, so a heading broken over two lines keeps the space between them. */
    const heading = section.querySelector('h1, h2');
    return { id, title: heading?.innerText.replace(/\s+/g, ' ').trim() || id };
  });
}

function scrollPage(depth) {
  const view = ui.page.contentWindow;
  const range = view.document.documentElement.scrollHeight - view.innerHeight;
  view.scrollTo({ top: (depth / 100) * range, behavior: 'instant' });
}

/* ---------- the notes beside it ---------- */

function showFacts(visit) {
  const facts = [
    ['Ad', visit.ad || 'not named'],
    ['Ad set', visit.ad_set || 'not named'],
    ['Opened', opened.format(new Date(visit.started_at))],
    ['Device', visit.device || 'unknown'],
    ['On screen', stayed((visit.read_seconds ?? 0) * 1000)],
    ['Deepest', `${visit.deepest ?? 0}% down`],
  ];
  ui.facts.replaceChildren(
    ...facts.flatMap(([name, value]) => [node('dt', '', name), node('dd', '', value)])
  );
}

/* How long a section held the screen, in words. A short section can pass
   through view without ever being the main thing on it. */
function stayedOn(ms, seen) {
  if (ms !== undefined) return stayed(ms);
  return seen ? 'seen in passing' : 'not reached';
}

function stopRow(section, ms, seen, longest) {
  const row = node('li', ms === undefined ? 'stop stop--passed' : 'stop');
  row.dataset.section = section.id;

  const name = node('span', 'stop__name', section.title);
  name.dir = 'auto';
  name.title = section.title;

  const fill = node('span');
  fill.style.width = `${((ms ?? 0) / longest) * 100}%`;
  const bar = node('span', 'stop__bar');
  bar.append(fill);

  row.append(name, node('span', 'stop__time', stayedOn(ms, seen)), bar);
  return row;
}

/* Every section of the page, reached or not: the gap is the finding. */
function showStops() {
  const times = new Map(state.tape.stops.map((stop) => [stop.section, stop.ms]));
  const seen = new Set(state.tape.seen);
  const longest = Math.max(1, ...times.values());
  ui.stops.replaceChildren(
    ...state.sections.map((section) =>
      stopRow(section, times.get(section.id), seen.has(section.id), longest)
    )
  );
}

/* One line each time the section on screen changes. */
function sectionSteps(frames) {
  const visited = new Set();
  return frames.flatMap((frame, index) => {
    if (index > 0 && frame.section === frames[index - 1].section) return [];
    const verb = index === 0 ? 'Opened at' : visited.has(frame.section) ? 'Went back to' : 'Reached';
    visited.add(frame.section);
    return [{ at: frame.at, text: `${verb} ${sectionTitle(frame.section)}` }];
  });
}

function storySteps() {
  const { frames, marks, lengthMs } = state.tape;
  const steps = [
    ...sectionSteps(frames),
    ...marks.map((mark) => ({ at: mark.at, text: mark.label })),
  ];
  if (frames.length) {
    steps.push({ at: lengthMs, text: `Last seen ${frames.at(-1).depth}% down` });
  }
  return steps.sort((a, b) => a.at - b.at);
}

function storyRow(step) {
  const text = node('span', '', step.text);
  text.dir = 'auto';
  const button = node('button', 'story__step');
  button.type = 'button';
  button.append(node('span', 'story__at', clockTime(step.at)), text);
  button.addEventListener('click', () => seek(step.at));

  const item = node('li');
  item.append(button);
  return item;
}

function showStory() {
  ui.story.replaceChildren(...storySteps().map(storyRow));
}

function markSection(id) {
  if (id === state.section) return;
  state.section = id;
  for (const row of ui.stops.children) {
    row.setAttribute('aria-current', String(row.dataset.section === id));
  }
}

/* ---------- playing ---------- */

function showMoment() {
  const { frames, lengthMs } = state.tape;
  const depth = depthAt(frames, state.clock);
  scrollPage(depth);
  ui.scrub.value = state.clock;
  ui.clock.textContent = `${clockTime(state.clock)} / ${clockTime(lengthMs)} · ${Math.round(depth)}% down`;
  markSection(frames[frameIndexAt(frames, state.clock)]?.section);
}

function seek(ms) {
  state.clock = Math.max(0, Math.min(ms, state.tape.lengthMs));
  showMoment();
}

function pause() {
  state.playing = false;
  ui.play.textContent = 'Play';
}

function step(now) {
  if (!state.playing) return;
  seek(state.clock + Math.min(now - state.steppedAt, LONGEST_STEP_MS) * state.speed);
  state.steppedAt = now;
  if (state.clock >= state.tape.lengthMs) return pause();
  requestAnimationFrame(step);
}

function play() {
  if (!state.tape || state.playing) return;
  if (state.clock >= state.tape.lengthMs) seek(0);
  state.playing = true;
  state.steppedAt = performance.now();
  ui.play.textContent = 'Pause';
  requestAnimationFrame(step);
}

async function openVisit(visit) {
  pause();
  state.open = visit;
  showVisits();
  try {
    const { pageUrl, tape } = await readJson(
      `/replay/visits/${encodeURIComponent(visit.visit_id)}/${encodeURIComponent(visit.page_id)}`
    );
    fitDevice();
    await loadPage(pageUrl);
    /* Another visit was picked while this one loaded. */
    if (state.open !== visit) return;

    state.tape = tape;
    state.sections = pageSections();
    state.section = undefined;
    ui.scrub.max = tape.lengthMs;
    showFacts(visit);
    showStops();
    showStory();
    ui.notes.hidden = false;
    seek(0);
    play();
  } catch (err) {
    showStatus(err.message);
  }
}

ui.refresh.addEventListener('click', loadVisits);
ui.play.addEventListener('click', () => (state.playing ? pause() : play()));
ui.speed.addEventListener('change', () => {
  state.speed = Number(ui.speed.value);
});
ui.scrub.addEventListener('input', () => seek(Number(ui.scrub.value)));
new ResizeObserver(fitDevice).observe(ui.stage);

loadVisits();
