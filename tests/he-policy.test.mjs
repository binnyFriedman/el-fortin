import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const page = readFileSync(new URL('../site/privacy-policy-he.html', import.meta.url), 'utf8');

test('Hebrew policy is a static public document with contact details and no settings', () => {
  assert.match(page, /<html lang="he" dir="rtl">/);
  assert.match(page, /<h1>מדיניות פרטיות<\/h1>/);
  assert.match(page, /href="mailto:beaniesoftware@gmail\.com"/);
  assert.match(page, /פיקסל פייסבוק/);
  assert.doesNotMatch(page, /<script|<iframe|<img|<form|<button|#privacy-settings|קמפיין/i);
});
