// Map geometry for the Trail tab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeBounds, makeProjection, pathData, clusterOffsets, placeLabels, fitView, clampView, zoomView, inkOn, mergeSpots } from '../lib/map.js';

const route = { checkpoints: [{ lat: 61.7, lon: -150 }, { lat: 64.5, lon: -165.4 }] };

test('the projection puts the west edge at x 0 and north at the top, keeping the map’s shape', () => {
  const b = routeBounds(route, { padLon: 1, padLat: 0.5 });
  assert.deepEqual(b, [-166.4, 61.2, -149, 65]);
  const p = makeProjection(b, 1000);
  assert.deepEqual(p.project([-166.4, 65]).map(Math.round), [0, 0]);
  const [x, y] = p.project([-149, 61.2]);
  assert.equal(Math.round(x), 1000);
  assert.equal(Math.round(y), Math.round(p.height));
  assert.ok(p.height > 400 && p.height < 600, `height ${p.height}`);
  assert.equal(pathData([[[-166.4, 65], [-149, 61.2]]], p.project, { closed: true }), `M0 0L1000 ${Math.round(p.height * 10) / 10}Z`);
});

test('cluster offsets: one dot in the middle, then rings of 6 and 12', () => {
  assert.deepEqual(clusterOffsets(0, 10), []);
  assert.deepEqual(clusterOffsets(1, 10), [[0, 0]]);
  const seven = clusterOffsets(7, 10);
  assert.ok(seven.slice(1).every(([x, y]) => Math.abs(Math.hypot(x, y) - 10) < 1e-9));
  const eight = clusterOffsets(8, 10);
  assert.ok(Math.abs(Math.hypot(...eight[7]) - 20) < 1e-9);
});

test('labels: a lower-priority label that would overlap is dropped', () => {
  const kept = placeLabels([{ x: 0, y: 0, w: 40, h: 10, id: 'a' }, { x: 10, y: 5, w: 40, h: 10, id: 'b' }, { x: 100, y: 0, w: 40, h: 10, id: 'c' }]);
  assert.deepEqual(kept.map((k) => k.id), ['a', 'c']);
});

test('the view box takes the screen’s shape, zooms only so far, and never loses the map', () => {
  const full = { width: 1000, height: 500 };
  assert.deepEqual(fitView(full, 2), { x: 0, y: 0, w: 1000, h: 500 });
  const tall = fitView(full, 0.5); // a phone held upright
  assert.deepEqual([tall.w, tall.h], [1000, 2000]);
  assert.equal(tall.y, -750, 'centered, with room above and below');
  assert.equal(clampView({ x: 0, y: 0, w: 10, h: 5 }, full, 100, 2).w, 100, 'zoom stops at minW');
  assert.equal(clampView({ x: 0, y: 0, w: 5000, h: 2500 }, full, 100, 2).w, 1000, 'zoom out stops at the whole map');
  const v = clampView({ x: 5000, y: -900, w: 200, h: 100 }, full, 100, 2);
  assert.deepEqual([v.x, v.y], [800, 0]);
  const z = zoomView({ x: 0, y: 0, w: 1000, h: 500 }, 2, 500, 250);
  assert.deepEqual(z, { x: 250, y: 125, w: 500, h: 250 });
});

test('spots that would overlap merge into one, weighted toward the bigger one', () => {
  const reach = (n) => n * 5;
  const spots = [{ x: 0, y: 0, items: [1, 2, 3] }, { x: 12, y: 0, items: [4] }, { x: 200, y: 0, items: [5] }];
  const out = mergeSpots(spots, reach);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0].from, [0, 1]);
  assert.equal(out[0].x, 3);
  assert.deepEqual(out[0].items, [1, 2, 3, 4]);
  assert.deepEqual(mergeSpots([{ x: 0, y: 0, items: [1] }, { x: 50, y: 0, items: [2] }], reach).length, 2);
});

test('text on a dot: dark on light colors, white on dark ones', () => {
  assert.equal(inkOn('#38bdf8'), '#0a1628');
  assert.equal(inkOn('#3ecf8e'), '#0a1628');
  assert.equal(inkOn('#791a3d'), '#ffffff');
  assert.equal(inkOn('bad'), '#ffffff');
});
