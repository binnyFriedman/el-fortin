// The thread: measures the page, plans the route, and inks it as far as the reader has walked.

import { buildPath } from './geometry.js';
import { planRoute } from './route.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const NODE_RADIUS = 4.5;
const COMPACT_QUERY = '(max-width: 899px)';
/** A spread that carries the standard page margin as its padding. */
const MARGIN_REFERENCE = '#capital';

const createSvg = (name, className) => {
  const element = document.createElementNS(SVG_NS, name);
  element.setAttribute('class', className);
  return element;
};

/** An element's box measured from the top-left corner of `host`. */
function boxWithin(element, host) {
  const rect = element.getBoundingClientRect();
  const origin = host.getBoundingClientRect();
  const left = rect.left - origin.left;
  const top = rect.top - origin.top;
  return {
    left,
    top,
    right: left + rect.width,
    bottom: top + rect.height,
    width: rect.width,
    height: rect.height,
    centerX: left + rect.width / 2,
    centerY: top + rect.height / 2,
  };
}

/** Linear interpolation through sorted { at, length } stops. */
function lengthAt(stops, scrollTop) {
  if (scrollTop <= stops[0].at) return stops[0].length;
  for (let i = 1; i < stops.length; i += 1) {
    const from = stops[i - 1];
    const to = stops[i];
    if (scrollTop <= to.at) {
      const progress = (scrollTop - from.at) / Math.max(1, to.at - from.at);
      return from.length + (to.length - from.length) * progress;
    }
  }
  return stops[stops.length - 1].length;
}

export class Thread {
  /**
   * @param {object} options
   * @param {HTMLElement} options.page    the element the page line is measured against
   * @param {HTMLElement} options.stage   the pinned season stage
   * @param {() => number} options.comparePosition  where the before/after divider sits, 0 to 1
   * @param {() => boolean} options.seasonsPinned  whether the season stage is pinned right now
   * @param {boolean} options.fullyDrawn  true when motion is reduced: the whole line is simply there
   */
  constructor({ page, stage, comparePosition, seasonsPinned, fullyDrawn }) {
    this.page = page;
    this.stage = stage;
    this.comparePosition = comparePosition;
    this.seasonsPinned = seasonsPinned;
    this.fullyDrawn = fullyDrawn;
    this.hosts = {
      page: page.querySelector('[data-thread-host="page"]'),
      stage: stage.querySelector('[data-thread-host="stage"]'),
    };
    this.stretches = [];
    this.stops = [];
    this.nodes = [];
    this.totalLength = 0;
  }

  /** Everything the route needs to know about the current layout. */
  measure() {
    // An element may answer to several anchor names, space separated.
    const anchored = (name) => [...this.page.querySelectorAll(`[data-anchor~="${name}"]`)];
    const boxes = (name) => anchored(name).map((element) => boxWithin(element, this.page));
    const pageMargin = parseFloat(getComputedStyle(this.page.querySelector(MARGIN_REFERENCE)).paddingLeft);

    return {
      width: this.page.clientWidth,
      viewportHeight: window.innerHeight,
      margin: pageMargin,
      compact: window.matchMedia(COMPACT_QUERY).matches,
      comparePosition: this.comparePosition(),
      seasonsPinned: this.seasonsPinned(),
      box: (name) => boxes(name)[0],
      boxes,
      stageBox: () => boxWithin(this.stage, this.stage),
      sectionTop: (id) => boxWithin(document.getElementById(id), this.page).top,
    };
  }

  /** Re-plans the route from the current layout. Call after anything moves. */
  rebuild() {
    Object.values(this.hosts).forEach((host) => host.replaceChildren());
    this.stretches = [];
    this.stops = [];
    this.nodes = [];
    let travelled = 0;

    for (const { host, steps } of planRoute(this.measure())) {
      const path = buildPath(steps);
      const svg = this.hosts[host];
      const ahead = createSvg('path', 'thread__ahead');
      const ink = createSvg('path', 'thread__ink');
      ahead.setAttribute('d', path.d);
      ink.setAttribute('d', path.d);
      svg.append(ahead, ink);

      for (const node of path.nodes) {
        const circle = createSvg('circle', 'thread__node');
        circle.setAttribute('cx', node.x);
        circle.setAttribute('cy', node.y);
        circle.setAttribute('r', NODE_RADIUS);
        svg.append(circle);
        this.nodes.push({ element: circle, length: travelled + node.length });
      }

      for (const step of steps) {
        if (step.mark && step.restAt !== undefined) {
          this.stops.push({ at: step.restAt, length: travelled + path.marks.get(step.mark) });
        }
      }

      this.stretches.push({ ink, offset: travelled, length: path.length });
      travelled += path.length;
    }

    this.totalLength = travelled;
    this.stops.sort((a, b) => a.at - b.at);
  }

  /**
   * Inks the line for a scroll position.
   * @param {number} scrollTop
   * @param {number} intro  0 to 1, the opening draw-in on first load
   */
  draw(scrollTop, intro = 1) {
    const walked = this.fullyDrawn ? this.totalLength : lengthAt(this.stops, scrollTop) * intro;

    for (const { ink, offset, length } of this.stretches) {
      const visible = Math.min(Math.max(walked - offset, 0), length);
      ink.style.visibility = visible < 0.5 ? 'hidden' : 'visible';
      ink.style.strokeDasharray = `${visible.toFixed(1)} ${Math.ceil(length) + 2}`;
    }

    for (const node of this.nodes) {
      node.element.classList.toggle('is-walked', walked >= node.length - 1);
    }
  }
}
