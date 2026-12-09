// The route the thread walks, spread by spread.
//
// Every leg reads the live position of the things it has to reach and returns
// steps for geometry.js. Nothing here is a fixed coordinate, so the same route
// holds at any viewport. The thread keeps to two lanes, half a margin in from
// each page edge, and only leaves them to do work: underline, weave, divide,
// loop, and finally crenellate.
//
// A step with `mark` and `restAt` is a place the ink comes to rest: when the
// page is scrolled to `restAt`, the thread is drawn exactly as far as `mark`.

/**
 * Where the keys sit inside the arched plate of spread 05, as fractions of its box.
 * The loop's lowest point is y + radius = 65% down the door; the caption beside the door
 * (.keys__figure .plate-caption--vertical in home.css) is placed just above that line.
 */
const KEYS_IN_DOOR = { x: 0.572, y: 0.505, radius: 0.145 };

/** On small screens a mark is reached when it sits this far down the viewport. */
const COMPACT_REST_LINE = 0.7;

/** Pinned seasons: how far along the season line the ink has travelled at each of the first three stops. */
const SEASON_PROGRESS = [0.36, 0.58, 0.8];

/** How far past the right edge of the page the thread runs when it leaves the frame. */
const OFFSTAGE = 80;

function createContext(site) {
  const lanes = { left: site.margin / 2, right: site.width - site.margin / 2 };
  // Lane changes happen just under a spread's top edge, clear of the masthead.
  const laneChange = site.compact ? 72 : 96;
  const restAt = (sectionId, y) => (
    site.compact
      ? Math.max(0, y - site.viewportHeight * COMPACT_REST_LINE)
      : site.sectionTop(sectionId)
  );
  return { ...site, lanes, laneChange, restAt };
}

/** 01 · Starts beside the sub line, runs along the ground and in through the doorway. */
function coverLeg(ctx) {
  const cover = ctx.box('cover');
  const door = ctx.box('cover-door');
  const groundY = cover.bottom - (ctx.compact ? 40 : 56);
  const startX = ctx.box('cover-sub').left;
  const restY = cover.bottom - 14;

  return [
    { x: startX, y: groundY, node: 'start' },
    { x: door.centerX, y: groundY },
    { x: door.centerX, y: restY, mark: 'portada', restAt: ctx.restAt('portada', restY) },
  ];
}

/** 02 · Comes down beside the text and underlines the quote. */
function ideaLeg(ctx) {
  const { lanes } = ctx;
  const entryX = ctx.box('cover-door').centerX;
  const crossingY = ctx.sectionTop('capital') + ctx.laneChange;
  const underlineY = ctx.box('idea-quote').bottom + (ctx.compact ? 18 : 24);
  const rest = { mark: 'capital', restAt: ctx.restAt('capital', underlineY) };

  if (ctx.compact) {
    return [
      { x: entryX, y: crossingY },
      { x: lanes.right, y: crossingY },
      { x: lanes.right, y: underlineY },
      { x: lanes.left + 44, y: underlineY, ...rest },
      { x: lanes.left, y: underlineY },
    ];
  }

  const gutterX = ctx.box('idea-text').left - 44;
  return [
    { x: entryX, y: crossingY },
    { x: gutterX, y: crossingY },
    { x: gutterX, y: underlineY },
    { x: lanes.right - 64, y: underlineY, ...rest },
    { x: lanes.right, y: underlineY },
  ];
}

/** 03 · Weaves through the contact sheet and stops under the one door that stays lit. */
function searchLeg(ctx) {
  const { lanes } = ctx;
  const doors = ctx.boxes('door');
  const lit = ctx.box('door-lit');
  const columns = ctx.compact ? 2 : 3;
  const lastRow = doors.slice(-columns);
  const rowAbove = doors.slice(-2 * columns, -columns);
  const gutterBetween = (a, b) => (a.right + b.left) / 2;
  // Halfway between the captions of one row and the photographs of the next.
  const aboveLastRowY = (rowAbove[0].bottom + lastRow[0].top) / 2;
  const underLitY = lit.bottom + 14;
  const arrival = [
    { x: lit.centerX - 26, y: underLitY, mark: 'inmobiliaria', restAt: ctx.restAt('inmobiliaria', underLitY) },
    { x: lit.centerX, y: underLitY, node: 'door', radius: 0 },
  ];

  if (ctx.compact) {
    const gutterX = gutterBetween(doors[0], doors[1]);
    const aboveSheetY = doors[0].top - 16;
    return [
      { x: lanes.left, y: aboveSheetY },
      { x: gutterX, y: aboveSheetY },
      { x: gutterX, y: aboveLastRowY },
      { x: lanes.left, y: aboveLastRowY },
      { x: lanes.left, y: underLitY },
      ...arrival,
    ];
  }

  const crossingY = ctx.sectionTop('inmobiliaria') + ctx.laneChange;
  const rightGutterX = gutterBetween(doors[1], doors[2]);
  const leftGutterX = gutterBetween(doors[0], doors[1]);
  return [
    { x: lanes.right, y: crossingY },
    { x: rightGutterX, y: crossingY },
    { x: rightGutterX, y: aboveLastRowY },
    { x: leftGutterX, y: aboveLastRowY },
    { x: leftGutterX, y: underLitY },
    ...arrival,
  ];
}

/** 04 · Becomes the line between before and after, wherever the reader drags it. */
function worksLeg(ctx) {
  const { lanes } = ctx;
  const photo = ctx.box('compare');
  const entryX = ctx.box('door-lit').centerX;
  const crossingY = ctx.sectionTop('desarrollo') + ctx.laneChange;
  const dividerX = photo.left + photo.width * ctx.comparePosition;
  const belowPhotoY = photo.bottom + (ctx.compact ? 14 : 18);
  const divide = [
    { x: dividerX, y: belowPhotoY, mark: 'desarrollo', restAt: ctx.restAt('desarrollo', belowPhotoY) },
    { x: lanes.right, y: belowPhotoY },
  ];

  if (ctx.compact) {
    const abovePhotoY = photo.top - 14;
    return [
      { x: entryX, y: crossingY },
      { x: lanes.left, y: crossingY },
      { x: lanes.left, y: abovePhotoY },
      { x: dividerX, y: abovePhotoY },
      ...divide,
    ];
  }

  return [
    { x: entryX, y: crossingY },
    { x: dividerX, y: crossingY },
    ...divide,
  ];
}

/** 05 · Crosses the empty page and closes around the keys. */
function keysLeg(ctx) {
  const { lanes } = ctx;
  const door = ctx.box('keys-door');
  const loop = {
    cx: door.left + door.width * KEYS_IN_DOOR.x,
    cy: door.top + door.height * KEYS_IN_DOOR.y,
    r: door.height * KEYS_IN_DOOR.radius,
  };
  const lineY = loop.cy + loop.r;

  return [
    { x: lanes.right, y: lineY },
    { x: loop.cx, y: lineY },
    { loop },
    { x: loop.cx - 14, y: lineY, mark: 'llaves', restAt: ctx.restAt('llaves', lineY) },
    { x: lanes.left, y: lineY },
    { x: lanes.left, y: ctx.sectionTop('gestion') },
  ];
}

/** 06 · Runs under the seasons and on past the edge of the frame. It does not end here. */
function seasonsLeg(ctx) {
  const lineY = ctx.box('seasons').bottom + (ctx.compact ? 20 : 24);

  return [
    { x: ctx.lanes.left, y: lineY },
    { x: ctx.width + OFFSTAGE, y: lineY, mark: 'gestion', restAt: ctx.restAt('gestion', lineY) },
  ];
}

/**
 * 06, when the stage is pinned · The same line, drawn inside the pinned stage:
 * it advances a little with each season and leaves the frame with the last one.
 */
function pinnedSeasonsLeg(ctx) {
  const { lanes } = ctx;
  const stage = ctx.stageBox();
  const lineY = stage.height - 56;
  const firstStop = ctx.sectionTop('gestion');
  const stopAt = (index) => firstStop + index * stage.height;
  const along = (progress) => lanes.left + (stage.width - lanes.left) * progress;

  return [
    { x: lanes.left, y: 0 },
    { x: lanes.left, y: lineY },
    ...SEASON_PROGRESS.map((progress, index) => ({
      x: along(progress),
      y: lineY,
      mark: `season-${index}`,
      restAt: stopAt(index),
    })),
    {
      x: stage.width + OFFSTAGE,
      y: lineY,
      mark: `season-${SEASON_PROGRESS.length}`,
      restAt: stopAt(SEASON_PROGRESS.length),
    },
  ];
}

/** Square teeth from `fromX` leftwards to `toX`, like the top of the tower in the logo. */
function battlement({ fromX, toX, baseY, tooth }) {
  const steps = [];
  const pitch = tooth.width * 2;
  const count = Math.max(0, Math.floor((fromX - toX) / pitch));
  const sharp = { radius: 0 };

  for (let i = 0; i < count; i += 1) {
    const x = fromX - i * pitch;
    steps.push(
      { x, y: baseY, ...sharp },
      { x, y: baseY - tooth.height, ...sharp },
      { x: x - tooth.width, y: baseY - tooth.height, ...sharp },
      { x: x - tooth.width, y: baseY, ...sharp },
    );
  }
  return steps;
}

/** 07 · Returns from beyond the frame, becomes the wall, and ends at the logo. */
function wallLeg(ctx) {
  const line = ctx.box('wall-line');
  const logo = ctx.box('wall-logo');
  const baseY = line.centerY + 9;
  const endX = logo.right + (ctx.compact ? 16 : 24);
  const tooth = ctx.compact ? { width: 13, height: 11 } : { width: 24, height: 17 };
  const wallFromX = ctx.width - ctx.margin;
  const wallToX = endX + (wallFromX - endX) * 0.34;

  return [
    { x: ctx.width + OFFSTAGE, y: baseY },
    ...battlement({ fromX: wallFromX, toX: wallToX, baseY, tooth }),
    { x: endX, y: baseY, mark: 'muralla', restAt: ctx.restAt('muralla', baseY), node: 'end' },
  ];
}

/**
 * The whole route as stretches of line. The thread leaves the frame after the seasons and
 * returns for the wall, so the wall is always its own stretch; a pinned season stage holds
 * its part of the line too, because that part stays put while the page scrolls.
 */
export function planRoute(site) {
  const ctx = createContext(site);
  const toTheKeys = [...coverLeg(ctx), ...ideaLeg(ctx), ...searchLeg(ctx), ...worksLeg(ctx), ...keysLeg(ctx)];
  const wall = { host: 'page', steps: wallLeg(ctx) };

  if (ctx.seasonsPinned) {
    return [
      { host: 'page', steps: toTheKeys },
      { host: 'stage', steps: pinnedSeasonsLeg(ctx) },
      wall,
    ];
  }
  return [
    { host: 'page', steps: [...toTheKeys, ...seasonsLeg(ctx)] },
    wall,
  ];
}
