import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const page = readFileSync(new URL('../site/privacy-policy-he.html', import.meta.url), 'utf8');

test('Israel policy provides an opt-out without loading any tracking code', () => {
  assert.match(page, /<html lang="he" dir="rtl">/);
  assert.doesNotMatch(page, /<script[^>]+src=|<iframe|<img|<form/i);
  const [script] = [...page.matchAll(/<script>([\s\S]+?)<\/script>/g)];
  const stop = { hidden: true }, status = {};
  const choices = new Map(), removals = [], cookies = [];
  runInNewContext(script[1], {
    localStorage: { setItem: (key, value) => choices.set(key, value), removeItem: key => removals.push(key) },
    sessionStorage: { removeItem: key => removals.push(key) },
    document: {
      getElementById: id => id === 'stop-measurement' ? stop : status,
      set cookie(command) { cookies.push(command); },
    },
  });
  assert.equal(choices.size, 0, 'reading the policy changes nothing');
  assert.equal(stop.hidden, false);
  stop.onclick();
  for (const key of ['ef_he_meta_consent_v1', 'ef_il_pixel_preference', 'ef_he_detail_consent', 'ef_he_aggregate_consent']) {
    assert.equal(choices.get(key), 'rejected');
  }
  assert.deepEqual(removals, ['ef_attr', 'ef_visit_id']);
  assert.ok(cookies.length && cookies.every(command => command.includes('Max-Age=0')));
  assert.match(status.textContent, /כבויה/);
});
