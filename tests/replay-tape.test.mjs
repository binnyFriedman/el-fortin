// node --test tests/replay-tape.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTape, depthAt, frameIndexAt } from '../tools/replay/tape.mjs';

const opened = Date.parse('2026-12-15T18:00:00.000Z');
const at = ms => new Date(opened + ms).toISOString();
const frame = (ms, depth, section, seconds) => ({
  event: 'replay_point', occurred_at: at(ms), depth, section_id: section, seconds,
});

test('a tape runs on reading time: the minutes a tab sat hidden are cut', () => {
  const { frames, lengthMs } = buildTape([
    frame(0, 0, 'top', 0), frame(2000, 30, 'figures', 2), frame(602000, 30, 'figures', 3),
  ]);
  assert.deepEqual(frames.map(f => f.at), [0, 2000, 4000]);
  assert.equal(lengthMs, 4000);
});

test('frames are ordered by when they happened, not by how they were stored', () => {
  const { frames } = buildTape([frame(3000, 60, 'menu', 3), frame(0, 0, 'top', 0)]);
  assert.deepEqual(frames, [{ at: 0, depth: 0, section: 'top' }, { at: 3000, depth: 60, section: 'menu' }]);
});

test('time on each section is the gap until the next frame; the last frame adds none', () => {
  const { stops } = buildTape([
    frame(0, 0, 'top', 0), frame(4000, 20, 'figures', 4), frame(5000, 25, 'figures', 5),
    frame(9000, 5, 'top', 9), frame(9500, 60, 'menu', 10),
  ]);
  assert.deepEqual(stops, [
    { section: 'top', ms: 4500 }, { section: 'figures', ms: 5000 }, { section: 'menu', ms: 0 },
  ]);
});

test('taps land on the tape clock; a contact tap is told once', () => {
  const { marks } = buildTape([
    frame(0, 0, 'top', 0), frame(2000, 90, 'guestbook', 2),
    { event: 'cta_opened', occurred_at: at(2500), cta_id: 'direct_whatsapp', channel: 'whatsapp' },
    { event: 'handoff_opened', occurred_at: at(2500), cta_id: 'direct_whatsapp', channel: 'whatsapp' },
    { event: 'cta_opened', occurred_at: at(1000), cta_id: 'view_investment' },
    { event: 'section_seen', occurred_at: at(1500), section_id: 'figures' },
  ]);
  assert.deepEqual(marks, [
    { at: 1000, label: 'Tapped view_investment' }, { at: 2000, label: 'Opened whatsapp' },
  ]);
});

test('the page holds still, then moves just before the next frame', () => {
  const { frames } = buildTape([frame(0, 0, 'top', 0), frame(5000, 40, 'figures', 5), frame(5250, 60, 'project', 5)]);
  assert.equal(depthAt(frames, 0), 0);
  assert.equal(depthAt(frames, 4600), 0);
  assert.equal(depthAt(frames, 4800), 20);
  assert.equal(depthAt(frames, 5000), 40);
  assert.equal(depthAt(frames, 5125), 50);
  assert.equal(depthAt(frames, 99999), 60);
  assert.deepEqual([0, 4999, 5000, 5250, 99999].map(ms => frameIndexAt(frames, ms)), [0, 0, 1, 2, 2]);
});

test('a visit with no frames is an empty tape, not an error', () => {
  assert.deepEqual(buildTape([{ event: 'page_view', occurred_at: at(0) }]),
    { frames: [], marks: [], stops: [], seen: [], lengthMs: 0 });
  assert.equal(depthAt([], 1000), 0);
});

test('a short section can be seen without ever being the main thing on screen', () => {
  const { stops, seen } = buildTape([
    frame(0, 0, 'top', 0), frame(3000, 100, 'floor', 3),
    { event: 'section_seen', occurred_at: at(100), section_id: 'top' },
    { event: 'section_seen', occurred_at: at(3100), section_id: 'guestbook' },
  ]);
  assert.deepEqual(stops.map(stop => stop.section), ['top', 'floor']);
  assert.deepEqual(seen, ['top', 'guestbook']);
});
