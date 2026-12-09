// The before/after photograph of spread 04. The thread is its divider.
//
// Pointers drag the photograph itself, sideways, from anywhere on it; the stylesheet
// leaves up-and-down swipes to the page. A native range input sits underneath for the
// keyboard and for assistive technology.

import { clamp, tween } from './motion.js';

const SWEEP = { from: 84, to: 46, duration: 1300 };
const PRIMARY_BUTTON = 0;

/** @param {HTMLElement} root  the [data-compare] frame */
export function createCompare(root) {
  const range = root.querySelector('[data-compare-range]');
  let notify = () => {};
  let touchedByReader = false;
  /** Where the divider sits, 0 to 100. Kept here because the range input rounds to whole steps. */
  let percent = Number(range.value);
  /** While dragging: how far the divider sits from the pointer, in percent. Null when not dragging. */
  let grabOffset = null;

  const apply = (value) => {
    percent = value;
    range.value = value;
    root.style.setProperty('--pos', `${value}%`);
    range.setAttribute('aria-valuetext', `Antes ${Math.round(value)} %, después ${Math.round(100 - value)} %`);
    notify();
  };

  const percentUnder = (pointer) => {
    const { left, width } = root.getBoundingClientRect();
    return ((pointer.clientX - left) / width) * 100;
  };

  const release = () => {
    grabOffset = null;
    root.classList.remove('is-dragging');
  };

  range.addEventListener('input', () => {
    touchedByReader = true;
    apply(Number(range.value));
  });

  root.addEventListener('pointerdown', (event) => {
    if (event.button !== PRIMARY_BUTTON) return;
    touchedByReader = true;
    // A mouse press places the divider under the cursor at once. A finger may be starting
    // to scroll the page, so the divider waits and then follows the finger from where it is.
    if (event.pointerType === 'mouse') apply(clamp(percentUnder(event), 0, 100));
    grabOffset = percent - percentUnder(event);
    root.setPointerCapture(event.pointerId);
    root.classList.add('is-dragging');
  });

  root.addEventListener('pointermove', (event) => {
    if (grabOffset === null) return;
    apply(clamp(percentUnder(event) + grabOffset, 0, 100));
  });

  root.addEventListener('pointerup', release);
  root.addEventListener('pointercancel', release);

  return {
    /** Where the divider sits, 0 to 1. */
    position: () => percent / 100,

    /** Registers the one listener told whenever the divider moves. */
    onChange(listener) {
      notify = listener;
    },

    /** Starts mostly raw, ready for the sweep. */
    prepare() {
      apply(SWEEP.from);
    },

    /** Once, on arrival: the line travels across and the finished room comes into the light. */
    sweep() {
      tween(SWEEP.duration, (progress) => {
        if (touchedByReader) return false;
        apply(SWEEP.from + (SWEEP.to - SWEEP.from) * progress);
        return true;
      });
    },
  };
}
