import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessRepo } from '../app/admin/settings.js';

test('on GitHub Pages the admin page works out its own repository', () => {
  assert.deepEqual(guessRepo({ hostname: 'fam.github.io', pathname: '/kocher-iditarod/' }), { owner: 'fam', repo: 'kocher-iditarod' });
  assert.deepEqual(guessRepo({ hostname: 'fam.github.io', pathname: '/' }), { owner: 'fam', repo: 'fam.github.io' });
});

test('anywhere else (local preview) the owner and repository are typed in', () => {
  assert.deepEqual(guessRepo({ hostname: 'localhost', pathname: '/' }), { owner: '', repo: '' });
});
