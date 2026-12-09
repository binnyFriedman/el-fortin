// El Fortín · group homepage. Wires the spreads together.

import { createCompare } from './compare.js';
import { createMenu } from './menu.js';
import { oncePerFrame, tween } from './motion.js';
import { createSeasons } from './seasons.js';
import { createStageStrip, watchArrivals } from './spreads.js';
import { Thread } from './thread/thread.js';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const INTRO_DURATION = 1800;

const page = document.querySelector('main');
const spreads = [...page.querySelectorAll('[data-spread]')];
const arrivals = [...page.querySelectorAll('[data-arrive]')];

// --- The thread, and everything that moves with the scroll ---

const compare = createCompare(page.querySelector('[data-compare]'));
const seasons = createSeasons(page.querySelector('[data-seasons]'));
const stageStrip = createStageStrip({
  spreads,
  strip: document.querySelector('[data-stage]'),
  menuLinks: [...document.querySelectorAll('.menu a')],
});
const thread = new Thread({
  page,
  stage: page.querySelector('[data-seasons-stage]'),
  comparePosition: compare.position,
  seasonsPinned: seasons.isPinned,
  fullyDrawn: reducedMotion,
});

/** 0 to 1: how much of the opening draw-in has played. */
let intro = reducedMotion ? 1 : 0;

const drawFrame = () => {
  const scrollTop = window.scrollY;
  thread.draw(scrollTop, intro);
  seasons.update(scrollTop);
  stageStrip.update(scrollTop);
};

const layOut = () => {
  seasons.measure(); // first: the thread's route depends on whether the seasons are pinned
  thread.rebuild();
  stageStrip.measure();
  drawFrame();
};

// The thread is the divider of the before/after photograph, so it follows the divider.
compare.onChange(() => {
  thread.rebuild();
  thread.draw(window.scrollY, intro);
});

window.addEventListener('scroll', oncePerFrame(drawFrame), { passive: true });
new ResizeObserver(oncePerFrame(layOut)).observe(page);
document.fonts.ready.then(layOut);
layOut();

// --- Arrivals: what happens once, when something reaches the middle of the screen ---

const onArrive = {
  compare: () => compare.sweep(),
};

if (reducedMotion) {
  arrivals.forEach((element) => element.classList.add('is-arrived'));
} else {
  compare.prepare();
  watchArrivals(arrivals, (element) => onArrive[element.dataset.arrive]?.());
  // The opening: the thread draws itself along the ground and in through the doorway.
  tween(INTRO_DURATION, (progress) => {
    intro = progress;
    drawFrame();
  });
}

createMenu(document.querySelector('[data-menu-toggle]'), document.getElementById('menu'));
document.documentElement.setAttribute('data-ready', '');
