import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDuration, formatGuess, ordinal, rankLabel, medal, timeAgo } from '../lib/format.js';

test('durations read as days, hours and minutes', () => {
  assert.equal(formatDuration(804771), '9d 7h 32m');
  assert.equal(formatDuration(27 * 60 + 9), '27m');
  assert.equal(formatDuration(5 * 3600 + 33 * 60), '5h 33m');
  assert.equal(formatDuration(86400), '1d 0h 0m');
  assert.equal(formatDuration(null), '—');
});

test('guesses read as days and hours', () => {
  assert.equal(formatGuess({ days: 9, hours: 8 }), '9d 8h');
});

test('ordinals', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 103].map(ordinal),
    ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '103rd']);
});

test('tied ranks show as T-n', () => {
  const rows = [{ rank: 1 }, { rank: 2 }, { rank: 2 }, { rank: 4 }, { rank: null }];
  assert.deepEqual(rows.map((r) => rankLabel(r, rows)), ['1', 'T-2', 'T-2', '4', '—']);
});

test('medals for the top three', () => {
  assert.deepEqual([1, 2, 3, 4, null].map(medal), ['🥇', '🥈', '🥉', '', '']);
});

test('time ago', () => {
  const now = Date.parse('2027-03-10T12:00:00Z');
  assert.equal(timeAgo('2027-03-10T11:59:30Z', now), 'just now');
  assert.equal(timeAgo('2027-03-10T11:55:00Z', now), '5 minutes ago');
  assert.equal(timeAgo('2027-03-10T11:00:00Z', now), '1 hour ago');
  assert.equal(timeAgo('2027-03-08T12:00:00Z', now), '2 days ago');
  assert.equal(timeAgo('not a date', now), '');
});
