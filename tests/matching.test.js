import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseListedName, musherId } from '../lib/matching.js';

test('the rookie marker is read from listed names', () => {
  assert.deepEqual(parseListedName('Sam Paperman (r)'), { name: 'Sam Paperman', rookie: true });
  assert.deepEqual(parseListedName('  Jessie   Holmes '), { name: 'Jessie Holmes', rookie: false });
});

test('musher ids are stable slugs', () => {
  assert.equal(musherId('Jessie Holmes'), 'jessie-holmes');
  assert.equal(musherId('Sam Paperman (r)'), 'sam-paperman');
  assert.equal(musherId('Josi (Thyr) Shelley'), 'josi-thyr-shelley');
  assert.equal(musherId('Kjell Røkke'), 'kjell-rokke');
  assert.equal(musherId('Jody Potts-Joseph (r)'), 'jody-potts-joseph');
});
