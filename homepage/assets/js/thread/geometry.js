// Turns a list of route steps into one SVG path, and reports how far along
// that path each named mark and node sits.
//
// A step is either a point  { x, y, radius?, mark?, node? }
// or a full loop            { loop: { cx, cy, r }, mark? }
// A loop starts and ends at its lowest point and is entered travelling left.

const DEFAULT_CORNER_RADIUS = 22;
const MIN_SEGMENT = 0.5;
const STRAIGHT_TOLERANCE = 0.001;

const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

const direction = (from, to) => {
  const length = distance(from, to);
  return { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
};

const format = (value) => Math.round(value * 100) / 100;

/** Drops points that sit on top of the previous one, keeping their marks and nodes. */
function mergeCoincidentPoints(steps) {
  const merged = [];
  for (const step of steps) {
    const last = merged[merged.length - 1];
    const isDuplicate = last && !step.loop && !last.loop && distance(last, step) < MIN_SEGMENT;
    if (isDuplicate) {
      merged[merged.length - 1] = { ...last, ...step, x: last.x, y: last.y };
    } else {
      merged.push(step);
    }
  }
  return merged;
}

/** The rounded corner at `corner`, or null when the route runs straight through it. */
function fillet(previous, corner, next, radius) {
  const incoming = direction(previous, corner);
  const outgoing = direction(corner, next);
  const cross = incoming.x * outgoing.y - incoming.y * outgoing.x;
  const dot = incoming.x * outgoing.x + incoming.y * outgoing.y;
  const turn = Math.atan2(Math.abs(cross), dot);
  if (radius <= 0 || turn < STRAIGHT_TOLERANCE) return null;

  const halfTurnTangent = Math.tan(turn / 2);
  const reach = Math.min(
    radius * halfTurnTangent,
    distance(previous, corner) / 2,
    distance(corner, next) / 2,
  );
  const arcRadius = reach / halfTurnTangent;

  return {
    start: { x: corner.x - incoming.x * reach, y: corner.y - incoming.y * reach },
    end: { x: corner.x + outgoing.x * reach, y: corner.y + outgoing.y * reach },
    radius: arcRadius,
    length: arcRadius * turn,
    sweep: cross > 0 ? 1 : 0,
  };
}

/** A pen that writes path commands and keeps count of the distance travelled. */
class Pen {
  constructor() {
    this.commands = [];
    this.length = 0;
    this.position = null;
  }

  moveTo(point) {
    this.commands.push(`M${format(point.x)} ${format(point.y)}`);
    this.position = point;
  }

  lineTo(point) {
    this.length += distance(this.position, point);
    this.commands.push(`L${format(point.x)} ${format(point.y)}`);
    this.position = point;
  }

  arcTo(point, radius, sweep, arcLength, largeArc = 0) {
    const r = format(radius);
    this.length += arcLength;
    this.commands.push(`A${r} ${r} 0 ${largeArc} ${sweep} ${format(point.x)} ${format(point.y)}`);
    this.position = point;
  }

  /** A full clockwise circle from its lowest point, drawn as two half turns. */
  loop({ cx, cy, r }) {
    const top = { x: cx, y: cy - r };
    const bottom = { x: cx, y: cy + r };
    this.arcTo(top, r, 1, Math.PI * r);
    this.arcTo(bottom, r, 1, Math.PI * r);
  }

  toString() {
    return this.commands.join('');
  }
}

const neighbourPoint = (steps, index, stride) => {
  for (let i = index + stride; i >= 0 && i < steps.length; i += stride) {
    if (!steps[i].loop) return steps[i];
  }
  return null;
};

export function buildPath(rawSteps) {
  const steps = mergeCoincidentPoints(rawSteps);
  const pen = new Pen();
  const marks = new Map();
  const nodes = [];

  steps.forEach((step, index) => {
    if (step.loop) {
      pen.loop(step.loop);
    } else {
      const previous = neighbourPoint(steps, index, -1);
      const next = neighbourPoint(steps, index, 1);
      const corner = previous && next
        ? fillet(previous, step, next, step.radius ?? DEFAULT_CORNER_RADIUS)
        : null;

      if (!previous) {
        pen.moveTo(step);
      } else if (corner) {
        pen.lineTo(corner.start);
        pen.arcTo(corner.end, corner.radius, corner.sweep, corner.length);
      } else {
        pen.lineTo(step);
      }
    }

    if (step.mark) marks.set(step.mark, pen.length);
    if (step.node) nodes.push({ name: step.node, x: step.x, y: step.y, length: pen.length });
  });

  return { d: pen.toString(), length: pen.length, marks, nodes };
}
