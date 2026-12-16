// Map geometry for the Trail tab. Pure: no DOM.
// A simple equirectangular projection centered on the area shown, which is
// plenty for a few hundred miles of Alaska.

// Area to show: the route's checkpoints plus a margin (degrees).
export function routeBounds(route, { padLon = 1.4, padLat = 0.7 } = {}) {
  const lons = route.checkpoints.map((c) => c.lon);
  const lats = route.checkpoints.map((c) => c.lat);
  return [Math.min(...lons) - padLon, Math.min(...lats) - padLat, Math.max(...lons) + padLon, Math.max(...lats) + padLat];
}

// [west, south, east, north] -> { project([lon, lat]) -> [x, y], width, height }
export function makeProjection([west, south, east, north], width = 1000) {
  const k = Math.cos((((south + north) / 2) * Math.PI) / 180);
  const scale = width / ((east - west) * k);
  const height = (north - south) * scale;
  const project = ([lon, lat]) => [(lon - west) * k * scale, (north - lat) * scale];
  return { project, width, height, scale };
}

const r1 = (n) => Math.round(n * 10) / 10;

// SVG path data for polygons (closed) or lines.
export function pathData(lines, project, { closed = false } = {}) {
  return lines.map((pts) => pts.map((p, i) => {
    const [x, y] = project(p);
    return `${i ? 'L' : 'M'}${r1(x)} ${r1(y)}`;
  }).join('') + (closed ? 'Z' : '')).join('');
}

// Offsets for n dots packed around a point: one in the middle, then rings
// of 6, 12, ... (gap = distance between dot centers).
export function clusterOffsets(n, gap) {
  const out = [];
  if (n <= 0) return out;
  out.push([0, 0]);
  for (let ring = 1; out.length < n; ring += 1) {
    const slots = 6 * ring;
    for (let i = 0; i < slots && out.length < n; i += 1) {
      const a = -Math.PI / 2 + (2 * Math.PI * i) / slots;
      out.push([Math.cos(a) * gap * ring, Math.sin(a) * gap * ring]);
    }
  }
  return out;
}

// Greedy label placement: labels in priority order, each kept only if its
// box doesn't overlap one already kept. label: { x, y, w, h } (box centered
// on x, top at y). Returns the kept labels.
export function placeLabels(labels) {
  const kept = [];
  const hit = (a, b) => Math.abs(a.x - b.x) * 2 < a.w + b.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const l of labels) if (!kept.some((k) => hit(k, l))) kept.push(l);
  return kept;
}

// The whole map in a box of the given shape (aspect = width / height),
// centered, with extra room on the long side.
export function fitView(full, aspect) {
  const w = Math.max(full.width, full.height * aspect);
  const h = w / aspect;
  return { x: (full.width - w) / 2, y: (full.height - h) / 2, w, h };
}

// Keep a view box { x, y, w, h } sensible: the box's shape, zoom between
// minW and the whole map, and the map never panned out of sight.
export function clampView(v, full, minW, aspect = full.width / full.height) {
  const fit = fitView(full, aspect);
  const w = Math.min(fit.w, Math.max(minW, v.w));
  const h = w / aspect;
  const span = (pos, size, total) => Math.min(Math.max(pos, Math.min(0, total - size)), Math.max(0, total - size));
  return { x: span(v.x, w, full.width), y: span(v.y, h, full.height), w, h };
}

// Zoom a view box by factor f (>1 = in) keeping the point (px, py) still.
export function zoomView(v, f, px, py) {
  const w = v.w / f;
  const h = v.h / f;
  return { x: px - ((px - v.x) * w) / v.w, y: py - ((py - v.y) * h) / v.h, w, h };
}

// Black or white text on a colored dot, whichever reads better.
export function inkOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return '#ffffff';
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.22 ? '#0a1628' : '#ffffff';
}

// Merge spots that would overlap on screen. spots: [{ x, y, items: [...] }];
// reachOf(n) is how far a cluster of n marks reaches from its center.
// Overlapping spots become one, at the average of their positions (weighted
// by how many items each has). Returns new spots, each with `from`: the
// indexes of the input spots it holds.
export function mergeSpots(spots, reachOf) {
  let out = spots.map((sp, k) => ({ ...sp, from: [k] }));
  for (let changed = true; changed;) {
    changed = false;
    outer: for (let a = 0; a < out.length; a += 1) {
      for (let b = a + 1; b < out.length; b += 1) {
        const A = out[a];
        const B = out[b];
        if (Math.hypot(A.x - B.x, A.y - B.y) >= reachOf(A.items.length) + reachOf(B.items.length)) continue;
        const wa = A.items.length;
        const wb = B.items.length;
        out[a] = { x: (A.x * wa + B.x * wb) / (wa + wb), y: (A.y * wa + B.y * wb) / (wa + wb), items: [...A.items, ...B.items], from: [...A.from, ...B.from] };
        out.splice(b, 1);
        changed = true;
        break outer;
      }
    }
  }
  return out;
}
