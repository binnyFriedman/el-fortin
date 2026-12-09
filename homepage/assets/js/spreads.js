// Knows where the reader is: marks things as arrived when they reach the middle of
// the screen, and keeps the "01 / 07" stage strip and the menu in step with the scroll.

/** Something has arrived once any part of it is inside the middle band of the screen. */
const ARRIVAL_BAND = '-35% 0px -35% 0px';
const SPREAD_COUNT_FORMAT = { minimumIntegerDigits: 2 };

/** Adds `is-arrived` to each element the first time it arrives, and tells `onArrive`. */
export function watchArrivals(elements, onArrive) {
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-arrived');
      observer.unobserve(entry.target);
      onArrive(entry.target);
    }
  }, { rootMargin: ARRIVAL_BAND });

  elements.forEach((element) => observer.observe(element));
}

/** Keeps the stage strip and the menu pointing at the spread under the middle of the screen. */
export function createStageStrip({ spreads, strip, menuLinks }) {
  const count = strip.querySelector('[data-stage-current]');
  const ticks = [...strip.querySelectorAll('.stage__ticks i')];
  const format = new Intl.NumberFormat('es', SPREAD_COUNT_FORMAT);
  let tops = [];
  let current = -1;

  const show = (index) => {
    current = index;
    count.textContent = format.format(index + 1);
    ticks.forEach((tick, i) => {
      tick.classList.toggle('is-walked', i < index);
      tick.classList.toggle('is-current', i === index);
    });
    const currentId = spreads[index].id;
    menuLinks.forEach((link) => {
      const isCurrent = link.hash === `#${currentId}`;
      if (isCurrent) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
  };

  return {
    measure() {
      tops = spreads.map((spread) => spread.getBoundingClientRect().top + window.scrollY);
    },
    update(scrollTop) {
      const middle = scrollTop + window.innerHeight / 2;
      const index = Math.max(0, tops.findLastIndex((top) => top <= middle));
      if (index !== current) show(index);
    },
  };
}
