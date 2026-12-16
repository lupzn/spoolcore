import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newer } from '../web/version.js';

test('a higher release counts as newer, part by part and as numbers', () => {
  assert.equal(newer('1.6.1', '1.6.0'), true);
  assert.equal(newer('1.10.0', '1.9.2'), true);
  assert.equal(newer('2.0.0', '1.99.99'), true);
});

test('the same or an older release is not an update', () => {
  assert.equal(newer('1.6.0', '1.6.0'), false);
  assert.equal(newer('1.5.9', '1.6.0'), false);
  assert.equal(newer('0.9.0', '1.0.0'), false);
});

test('a tag with a leading v and a pre-release suffix still compares by its numbers', () => {
  assert.equal(newer('v1.7.0', '1.6.0'), true);
  assert.equal(newer('V1.6.0', '1.6.0'), false);
  assert.equal(newer('v1.7.0-beta.1', '1.6.0'), true);
});

test('missing or broken versions never announce an update', () => {
  assert.equal(newer(undefined, '1.6.0'), false);
  assert.equal(newer('', '1.6.0'), false);
  assert.equal(newer('latest', '1.6.0'), false);
});
