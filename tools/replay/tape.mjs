/**
 * Turns the stored events of one visit into a tape the player can run, and
 * answers where the page was at any moment of it.
 *
 * Pure: no database and no clock. The player imports this file in the browser.
 */

/* A frame's reading time is whole seconds, so a gap can honestly run this much
   past it. Anything longer was a hidden tab, and is cut from the tape. */
const ROUNDING_SLACK_MS = 1000;

/* A frame is written when a move is noticed, so the move ended at that frame.
   The page holds still until this long before it. */
const GLIDE_MS = 400;

/* Returns the line to show for an event, or null when it adds nothing. */
const MARK_LABELS = {
  handoff_opened: (row) => `Opened ${row.channel || 'a contact link'}`,
  door_opened: (row) => `Opened ${row.door_id || 'a panel'}`,
  unit_selected: (row) => `Chose ${row.unit_id || 'an apartment'}`,
  fear_selected: (row) => `Picked a question: ${row.fear_id || 'unnamed'}`,
  form_started: () => 'Started the form',
  form_submitted: () => 'Sent the form',
  form_failed: () => 'The form failed to send',
  /* A contact tap is stored again as a handoff. One line is enough. */
  cta_opened: (row) => (row.channel ? null : `Tapped ${row.cta_id || 'a button'}`),
};

function wallTime(row) {
  return Date.parse(row.occurred_at);
}

/* How long the tape runs between two frames: the real gap, without the part
   where the tab was hidden. */
function playGap(before, after) {
  const wall = Math.max(0, wallTime(after) - wallTime(before));
  const read = Math.max(0, (after.seconds ?? 0) - (before.seconds ?? 0)) * 1000;
  return Math.min(wall, read + ROUNDING_SLACK_MS);
}

function timeFrames(rows) {
  let at = 0;
  return rows.map((row, index) => {
    if (index > 0) at += playGap(rows[index - 1], row);
    return { at, wall: wallTime(row), depth: row.depth ?? 0, section: row.section_id ?? null };
  });
}

/* Where an event that is not a frame falls on the tape. */
function playTimeOf(frames, wall) {
  let index = -1;
  while (index + 1 < frames.length && frames[index + 1].wall <= wall) index += 1;
  if (index < 0) return 0;
  const frame = frames[index];
  const next = frames[index + 1];
  const gap = next ? next.at - frame.at : 0;
  return frame.at + Math.min(wall - frame.wall, gap);
}

function marksOf(rows, frames) {
  return rows.flatMap((row) => {
    const label = MARK_LABELS[row.event]?.(row);
    return label ? [{ at: playTimeOf(frames, wallTime(row)), label }] : [];
  });
}

/* Time on screen per section, in the order the visit reached them. The last
   frame adds nothing: nobody recorded how long they stayed after it. */
function stopsOf(frames) {
  const stayed = new Map();
  frames.forEach((frame, index) => {
    const next = frames[index + 1];
    const ms = next ? next.at - frame.at : 0;
    stayed.set(frame.section, (stayed.get(frame.section) ?? 0) + ms);
  });
  return [...stayed].map(([section, ms]) => ({ section, ms }));
}

/* Sections the page itself counted as seen: at least half on screen. A short
   section can be seen without ever being the main thing on screen, so it
   appears here and not among the stops. */
function seenOf(rows) {
  const seen = rows
    .filter((row) => row.event === 'section_seen' && row.section_id)
    .map((row) => row.section_id);
  return [...new Set(seen)];
}

/**
 * @param {object[]} rows every site_events row of one visit on one page
 * @returns {{ frames: {at:number, depth:number, section:string|null}[],
 *             marks: {at:number, label:string}[],
 *             stops: {section:string|null, ms:number}[],
 *             seen: string[],
 *             lengthMs: number }}
 */
export function buildTape(rows) {
  const ordered = [...rows].sort((a, b) => wallTime(a) - wallTime(b));
  const frames = timeFrames(ordered.filter((row) => row.event === 'replay_point'));
  return {
    frames: frames.map(({ at, depth, section }) => ({ at, depth, section })),
    marks: marksOf(ordered, frames),
    stops: stopsOf(frames),
    seen: seenOf(ordered),
    lengthMs: frames.length ? frames.at(-1).at : 0,
  };
}

/** Index of the frame the tape is on at `ms`. */
export function frameIndexAt(frames, ms) {
  let index = 0;
  while (index + 1 < frames.length && frames[index + 1].at <= ms) index += 1;
  return index;
}

/** How far down the page (0–100) the visitor was at `ms`. */
export function depthAt(frames, ms) {
  if (!frames.length) return 0;
  const index = frameIndexAt(frames, ms);
  const here = frames[index];
  const next = frames[index + 1];
  if (!next) return here.depth;

  const glide = Math.min(GLIDE_MS, next.at - here.at);
  const into = ms - (next.at - glide);
  if (glide <= 0 || into <= 0) return here.depth;
  return here.depth + (next.depth - here.depth) * (into / glide);
}
