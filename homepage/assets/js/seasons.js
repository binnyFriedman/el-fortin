// Spread 06: the same window across four seasons, as one strip of photographs.
//
// The stylesheet decides how the strip moves, and this module follows it:
//   pinned    the stage sticks and scrolling down the page turns the calendar sideways
//   by hand   the strip is an ordinary sideways scroller that the reader swipes
// Either way, the season in front is marked `is-current`.

import { clamp, oncePerFrame } from './motion.js';

export function createSeasons(section) {
  const stage = section.querySelector('[data-seasons-stage]');
  const viewport = section.querySelector('[data-seasons-viewport]');
  const strip = section.querySelector('[data-seasons-strip]');
  const pages = [...strip.children];
  const lastIndex = pages.length - 1;

  let pinned = false;
  let sectionTop = 0;
  /** How far the page scrolls to turn one season, when pinned. */
  let turnLength = 1;
  /** How far the strip travels from one season to the next. */
  let pageStep = 1;
  let current = 0;

  const showCurrent = (index) => {
    if (index === current) return;
    pages[current].classList.remove('is-current');
    pages[index].classList.add('is-current');
    current = index;
  };

  const followHand = () => {
    if (pinned) return;
    showCurrent(clamp(Math.round(viewport.scrollLeft / pageStep), 0, lastIndex));
  };

  viewport.addEventListener('scroll', oncePerFrame(followHand), { passive: true });

  return {
    isPinned: () => pinned,

    measure() {
      pinned = getComputedStyle(stage).position === 'sticky';
      sectionTop = section.getBoundingClientRect().top + window.scrollY;
      turnLength = Math.max(1, (section.offsetHeight - stage.offsetHeight) / lastIndex);
      pageStep = Math.max(1, pages[1].offsetLeft - pages[0].offsetLeft);

      if (pinned) {
        // The window no longer scrolls on its own, so it is not a keyboard stop either.
        viewport.scrollLeft = 0;
        viewport.removeAttribute('tabindex');
      } else {
        strip.style.removeProperty('--shift');
        viewport.tabIndex = 0;
        followHand();
      }
    },

    /** Pinned only: turns the calendar to match how far down the section the page is. */
    update(scrollTop) {
      if (!pinned) return;
      const turned = clamp((scrollTop - sectionTop) / turnLength, 0, lastIndex);
      strip.style.setProperty('--shift', (turned * pageStep).toFixed(1));
      showCurrent(Math.round(turned));
    },
  };
}
