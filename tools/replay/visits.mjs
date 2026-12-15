/**
 * Reads recorded visits out of D1 for the replay player.
 */

import { d1Query } from '../google-ads/dashboard/d1.mjs';
import { buildTape } from './tape.mjs';

const NEWEST_VISITS = 60;

/* Wrangler takes the query as text and cannot bind values, so anything that
   came from a URL is checked against this before it goes near SQL. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,100}$/;

/* page_id → the file in site/ that the visitor was reading. */
const PAGE_FILES = {
  home: 'index.html',
  home_nl: 'index-nl.html',
  home_he: 'index-he.html',
  expanded: 'expanded.html',
  expanded_nl: 'expanded-nl.html',
  sheet: 'sheet.html',
};

export class UnknownVisit extends Error {}

/** One row per visit and page that has a tape, newest first. */
export function listVisits({ local }) {
  return d1Query(
    `SELECT visit_id, page_id,
            MIN(occurred_at) AS started_at,
            MAX(seconds) AS read_seconds,
            MAX(depth) AS deepest,
            MAX(utm_content) AS ad,
            MAX(utm_term) AS ad_set,
            MAX(device_class) AS device
     FROM site_events
     WHERE event = 'replay_point'
     GROUP BY visit_id, page_id
     ORDER BY started_at DESC
     LIMIT ${NEWEST_VISITS}`,
    { local }
  );
}

/** The tape of one visit on one page, and the file to play it against. */
export async function loadVisit({ visitId, pageId, local }) {
  const file = PAGE_FILES[pageId];
  if (!SAFE_ID.test(visitId) || !file) throw new UnknownVisit('No such visit.');

  const rows = await d1Query(
    `SELECT occurred_at, event, section_id, cta_id, channel, door_id, unit_id,
            fear_id, depth, seconds
     FROM site_events
     WHERE visit_id = '${visitId}' AND page_id = '${pageId}'
     ORDER BY occurred_at`,
    { local }
  );
  if (!rows.length) throw new UnknownVisit('No such visit.');

  return { file, tape: buildTape(rows) };
}
