import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeTerrariumDEM,
  sampleBilinearDEM,
  composeSemanticGrid,
  isCellSolid,
  computeCoastDistanceField,
  smoothRoadHeights,
  buildConnectedRoadGraph,
} from '../dist/world-elevation.js';

test('composeSemanticGrid never produces phantom building walls from water/road anti-aliasing', () => {
  // Simulate 16 pixels representing a shoreline and bridge edge with partial alpha anti-aliasing.
  const count = 16;
  const makeLayer = (alphas) => {
    const data = new Uint8ClampedArray(count * 4);
    alphas.forEach((a, i) => { data[i * 4 + 3] = a; });
    return data;
  };
  const waterAlpha = makeLayer([255, 220, 180, 120, 60, 0, 0, 255, 190, 90, 0, 0, 0, 0, 0, 0]);
  const roadAlpha = makeLayer([0, 0, 0, 140, 255, 255, 40, 0, 0, 0, 0, 0, 0, 255, 255, 0]);
  const buildingAlpha = makeLayer([0, 0, 0, 0, 0, 120, 255, 0, 0, 0, 0, 100, 220, 255, 180, 0]);
  const aerowayAlpha = makeLayer([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0]);

  const cells = composeSemanticGrid(count, { waterAlpha, roadAlpha, buildingAlpha, aerowayAlpha });

  // Shoreline pixels 0..2 are water (10), pixel 3 is road over shoreline (2), never building (5).
  assert.equal(cells[0], 10);
  assert.equal(cells[1], 10);
  assert.equal(cells[2], 10);
  assert.equal(cells[3], 2);
  // Road carves cleanly through overlapping building footprints (pixels 13, 14).
  assert.equal(cells[13], 2);
  assert.equal(cells[14], 2);
  // Weak building fringe alpha (100, 120) must NOT become a solid wall.
  assert.notEqual(cells[5], 5);
  assert.notEqual(cells[11], 5);
  // True building interior (220, 255) outside road IS building (5).
  assert.equal(cells[6], 5);
  assert.equal(cells[12], 5);
  // Aeroway is 8 and never solid in live USA mode.
  assert.equal(cells[10], 8);
  assert.equal(isCellSolid(cells[10], true), false);
  // Non-building cells are never solid in live USA mode.
  for (let i = 0; i < count; i++) {
    if (cells[i] !== 5) assert.equal(isCellSolid(cells[i], true), false);
  }
});

test('decodeTerrariumDEM removes isolated DEM spikes and preserves borders', () => {
  const w = 8, h = 8;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const encode = (idx, meters) => {
    const v = meters + 32768;
    const r = Math.floor(v / 256);
    const g = Math.floor(v - r * 256);
    const b = Math.floor((v - Math.floor(v)) * 256);
    rgba[idx * 4] = r;
    rgba[idx * 4 + 1] = g;
    rgba[idx * 4 + 2] = b;
    rgba[idx * 4 + 3] = 255;
  };
  for (let i = 0; i < w * h; i++) encode(i, 100);
  // Inject a sharp 12m single-pixel artifact spike in the center.
  encode(4 * w + 4, 112);

  const heights = decodeTerrariumDEM(rgba, w, h, 1);
  // Border stays exactly 100m for seamless chunk stitching.
  assert.ok(Math.abs(heights[0] - 100) < 0.01);
  // Artifact spike is heavily suppressed toward surrounding 100m terrain.
  assert.ok(heights[4 * w + 4] < 103.5, `Expected spike < 103.5m, got ${heights[4 * w + 4]}`);
});

test('sampleBilinearDEM stitches seamlessly across adjacent chunk borders', () => {
  const w = 4, h = 4;
  const left = new Float32Array(w * h).fill(20);
  const right = new Float32Array(w * h).fill(30);
  // At uNorm = 1.0 on left chunk, bilinear blends last column of left (20) with first column of right (30) -> 25.
  const seamLeft = sampleBilinearDEM(left, w, h, 1.0, 0.5, (ix, iy) => {
    if (ix >= w) return right[Math.min(h - 1, Math.max(0, iy)) * w + (ix - w)];
    return null;
  });
  const seamRight = sampleBilinearDEM(right, w, h, 0.0, 0.5, (ix, iy) => {
    if (ix < 0) return left[Math.min(h - 1, Math.max(0, iy)) * w + (ix + w)];
    return null;
  });
  assert.ok(Math.abs(seamLeft - 25) < 1e-4);
  assert.ok(Math.abs(seamRight - 25) < 1e-4);
  assert.ok(Math.abs(seamLeft - seamRight) < 1e-6);
});

test('computeCoastDistanceField produces smooth shore gradient', () => {
  const grid = 32;
  const field = computeCoastDistanceField((x) => x > 50, 100, grid, 50);
  const landVal = field[16 * grid + 4];
  const nearShoreVal = field[16 * grid + 17];
  const deepVal = field[16 * grid + 30];
  assert.equal(landVal, 0);
  assert.ok(nearShoreVal > 0 && nearShoreVal < deepVal, `Expected monotonic shore depth: ${nearShoreVal} < ${deepVal}`);
  assert.ok(deepVal > 180);
});

test('smoothRoadHeights dampens jagged road bumps while preserving endpoints', () => {
  const pts = [0, 1, 2, 3, 4].map((x) => ({ x: x * 10, z: 0 }));
  const raw = [10, 10, 18, 10, 10];
  const smoothed = smoothRoadHeights(pts, raw, 2);
  assert.equal(smoothed[0], 10);
  assert.equal(smoothed[4], 10);
  assert.ok(smoothed[2] < 14, `Expected bump smoothed below 14, got ${smoothed[2]}`);
});

test('buildConnectedRoadGraph stitches nearby intersection endpoints across chunks', () => {
  const chunkA = {
    ox: 0, oz: 0,
    features: {
      roads: [{ points: [{ x: 0, z: 0 }, { x: 100, z: 0 }], mode: 0, width: 10, speed: 15 }],
    },
  };
  const chunkB = {
    ox: 100, oz: 0,
    features: {
      // Slight 1.2m offset across chunk border should snap to the same node.
      roads: [{ points: [{ x: 1.2, z: 0.4 }, { x: 100, z: 0 }], mode: 0, width: 10, speed: 15 }],
    },
  };
  const graph = buildConnectedRoadGraph([chunkA, chunkB], 2.6);
  assert.equal(graph.points.length, 3, 'Adjacent chunk road endpoints should stitch into 3 total nodes');
  assert.equal(graph.edges.length, 2);
  assert.equal(graph.edges[0][1], graph.edges[1][0], 'Edge 0 end must equal Edge 1 start');
});
