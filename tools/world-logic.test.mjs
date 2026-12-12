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

import {
  pacejkaLateralForce,
  computeTireLoadGrip,
  computeSteerLimit,
  computeSelfAlignSteer,
  idmAcceleration,
  npcWheelSteerAngle,
} from '../dist/vehicle-dynamics.js';
import { ackermannWheelAngle } from '../dist/wheel-contact.js';

test('pacejkaLateralForce builds smoothly to peak and tapers progressively without snapping', () => {
  const fSmall = Math.abs(pacejkaLateralForce(0.04, 5000));
  const fPeak = Math.abs(pacejkaLateralForce(0.16, 5000));
  const fDeepSlide = Math.abs(pacejkaLateralForce(0.55, 5000));
  assert.ok(fSmall > 0 && fSmall < fPeak, 'Force should grow from small slip toward peak');
  assert.ok(fPeak > 4200 && fPeak <= 5005, `Peak force should approach 5000N, got ${fPeak}`);
  assert.ok(fDeepSlide > 2800 && fDeepSlide < fPeak, 'Deep slip should taper progressively instead of collapsing');
  assert.equal(Math.sign(pacejkaLateralForce(0.1, 5000)), -1, 'Positive slip angle opposes drift direction');
});

test('computeTireLoadGrip models realistic load sensitivity and speed-sensitive steer limit narrows at speed', () => {
  const nominal = computeTireLoadGrip(4000, 4000, 1.0);
  const heavy = computeTireLoadGrip(8000, 4000, 1.0);
  assert.ok(heavy > nominal && heavy < nominal * 2.0, 'Doubling load should yield slightly less than 2x grip');
  const lowSpeedLock = computeSteerLimit(2.75, 1.1, 4, true);
  const highSpeedLock = computeSteerLimit(2.75, 1.1, 45, true);
  assert.ok(lowSpeedLock > highSpeedLock * 3, 'City steering lock must be significantly wider than highway lock');
  const align = computeSelfAlignSteer(0.2, 22, 0, true);
  assert.ok(align < 0, 'Self-aligning steer should countersteer into positive rear slip');
});

test('idmAcceleration accelerates on clear road and brakes smoothly when closing on stopped traffic', () => {
  const clearAccel = idmAcceleration(5, 18, Infinity, 0);
  assert.ok(clearAccel > 1.5, 'Should accelerate strongly on clear road');
  const closingAccel = idmAcceleration(14, 18, 9, 14);
  assert.ok(closingAccel < -3.0, `Should brake decisively when closing on stopped car, got ${closingAccel}`);
  const stoppedAtGap = idmAcceleration(0, 18, 2.5, 0);
  assert.ok(stoppedAtGap <= 0, 'Should hold stopped when gap is below minGap');
});

test('ackermannWheelAngle and npcWheelSteerAngle produce realistic smooth inner/outer wheel steering', () => {
  const innerRight = ackermannWheelAngle(0.35, 1, 2.75, 1.62);
  const outerLeft = ackermannWheelAngle(0.35, -1, 2.75, 1.62);
  assert.ok(innerRight > outerLeft, `Inner wheel (${innerRight}) must turn tighter than outer wheel (${outerLeft})`);
  assert.equal(ackermannWheelAngle(0, 1), 0);

  let angle = 0;
  for (let i = 0; i < 10; i++) angle = npcWheelSteerAngle(0.35, 10, 0, 2.7, angle, 0.05);
  assert.ok(angle > 0.06 && angle < 0.14, `NPC wheel angle should smoothly converge near ~0.094 rad, got ${angle}`);
});

test('smoothRoadHeights enforces maximum drivable grade across steep DEM steps', () => {
  const pts = [0, 1, 2, 3, 4].map((x) => ({ x: x * 10, z: 0 }));
  const step = [0, 0, 6, 6, 6];
  const smoothed = smoothRoadHeights(pts, step, 3, 0.22);
  for (let i = 1; i < smoothed.length; i++) {
    const grade = Math.abs(smoothed[i] - smoothed[i - 1]) / 10;
    assert.ok(grade <= 0.225, `Road grade exceeded limit: ${grade}`);
  }
});

import http from 'node:http';
import WebSocket from 'ws';
import { sampleRoadImperfection } from '../dist/road-surface.js';
import { isBlankWhiteTile } from '../dist/world-sources.js';
import { estimateBuildingHeight } from '../dist/world-vector.js';
import { computeStreamConfig } from '../dist/worldStreamer.js';
import { attachMultiplayerServer } from './multiplayer-server.mjs';

test('sampleRoadImperfection is deterministic, zero in water, and creates realistic potholes and off-road bumps', () => {
  const w = sampleRoadImperfection(12.3, 45.6, 'water');
  assert.equal(w.heightOffset, 0);
  assert.equal(w.bumpImpulse, 0);
  assert.equal(w.isPothole, false);

  const a1 = sampleRoadImperfection(101.25, -42.75, 'road');
  const a2 = sampleRoadImperfection(101.25, -42.75, 'road');
  assert.deepEqual(a1, a2, 'Road surface sampling must be deterministic');

  // Scan road coordinates across multiple 14m cells to verify potholes exist with bounded dips
  let potholeHits = 0;
  let deepest = 0;
  for (let x = 0; x < 280; x += 0.5) {
    for (let z = 0; z < 70; z += 0.5) {
      const s = sampleRoadImperfection(x, z, 'road');
      if (s.isPothole) {
        potholeHits++;
        if (s.heightOffset < deepest) deepest = s.heightOffset;
      }
    }
  }
  assert.ok(potholeHits > 20, `Expected potholes across road span, found ${potholeHits}`);
  assert.ok(deepest < -0.03 && deepest > -0.15, `Pothole depth should be realistic (3-15cm), got ${deepest}`);

  const off = sampleRoadImperfection(15.4, 29.2, 'offroad');
  assert.ok(off.roughness > 0.5, 'Off-road roughness should exceed road roughness');
});

test('isBlankWhiteTile rejects white/pale-grey placeholder imagery and accepts real satellite textures', () => {
  const size = 64;
  const white = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < white.length; i += 4) {
    white[i] = 248; white[i + 1] = 248; white[i + 2] = 248; white[i + 3] = 255;
  }
  assert.equal(isBlankWhiteTile({ data: white, width: size, height: size }), true);

  const paleGrey = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < paleGrey.length; i += 4) {
    paleGrey[i] = 230; paleGrey[i + 1] = 231; paleGrey[i + 2] = 230; paleGrey[i + 3] = 255;
  }
  assert.equal(isBlankWhiteTile({ data: paleGrey, width: size, height: size }), true);

  const satellite = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      satellite[i] = 72 + ((x * 7) % 85);
      satellite[i + 1] = 95 + ((y * 5) % 60);
      satellite[i + 2] = 52 + (((x + y) * 3) % 45);
      satellite[i + 3] = 255;
    }
  }
  assert.equal(isBlankWhiteTile({ data: satellite, width: size, height: size }), false);
});

test('estimateBuildingHeight respects explicit tags and scales realistically by US building class and footprint', () => {
  assert.equal(estimateBuildingHeight({ height: '42.5' }, 400, 0.5), 42.5);
  assert.equal(estimateBuildingHeight({ 'building:levels': '4' }, 400, 0.5), 13);
  const houseH = estimateBuildingHeight({ building: 'house' }, 120, 0.5);
  const officeH = estimateBuildingHeight({ building: 'commercial' }, 900, 0.5);
  assert.ok(houseH >= 5 && houseH <= 9, `Small US house height should be 5-9m, got ${houseH}`);
  assert.ok(officeH > houseH * 2, `Commercial height (${officeH}) should exceed residential (${houseH})`);
});

test('computeStreamConfig scales tile rings, detail radii, and far plane monotonically from Min to Max', () => {
  const minCfg = computeStreamConfig(0.5);
  const defaultCfg = computeStreamConfig(1.35);
  const maxCfg = computeStreamConfig(2.5);
  assert.ok(minCfg.nearRadius < maxCfg.nearRadius);
  assert.ok(minCfg.vectorRadius < maxCfg.vectorRadius);
  assert.ok(minCfg.midRadius < maxCfg.midRadius);
  assert.ok(minCfg.bubbleRadius < defaultCfg.bubbleRadius && defaultCfg.bubbleRadius < maxCfg.bubbleRadius);
  assert.ok(minCfg.cameraFar < maxCfg.cameraFar && maxCfg.cameraFar >= 250000);
  assert.ok(maxCfg.fogScale < minCfg.fogScale, 'Max render distance should reduce fog density');
});

test('attachMultiplayerServer syncs two live clients in USA room with unmoderated chat and clean leave', async () => {
  const server = http.createServer((_req, res) => { res.writeHead(200); res.end('ok'); });
  const mp = attachMultiplayerServer(server, { path: '/ws' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  const connectClient = () => new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const queue = [];
    const waiters = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8'));
      if (waiters.length) waiters.shift()(msg);
      else queue.push(msg);
    });
    const nextMsg = (predicate, timeoutMs = 3000) => new Promise((res, rej) => {
      const idx = queue.findIndex(predicate);
      if (idx >= 0) return res(queue.splice(idx, 1)[0]);
      const timer = setTimeout(() => rej(new Error('Timed out waiting for WS message')), timeoutMs);
      const check = (m) => {
        if (predicate(m)) {
          clearTimeout(timer);
          res(m);
        } else {
          waiters.push(check);
        }
      };
      waiters.push(check);
    });
    ws.on('open', () => resolve({ ws, nextMsg }));
    ws.on('error', reject);
  });

  try {
    const c1 = await connectClient();
    const c2 = await connectClient();

    c1.ws.send(JSON.stringify({ type: 'join', room: 'usa', name: 'NevadaGT', carId: 'vesper', paint: '#c83e2b', lat: 39.5296, lon: -119.8138 }));
    const w1 = await c1.nextMsg((m) => m.type === 'welcome');
    assert.equal(w1.room, 'usa');
    assert.equal(w1.count, 1);

    c2.ws.send(JSON.stringify({ type: 'join', room: 'usa', name: 'UtahRunner', carId: 'kestrel', paint: '#1f6feb', lat: 39.5297, lon: -119.8139 }));
    const [w2, joinedOn1] = await Promise.all([
      c2.nextMsg((m) => m.type === 'welcome'),
      c1.nextMsg((m) => m.type === 'player:join'),
    ]);
    assert.equal(w2.count, 2);
    assert.equal(joinedOn1.player.name, 'UtahRunner');

    // Position state broadcast with GPS lat/lon
    c1.ws.send(JSON.stringify({ type: 'state', x: 10, y: 1375, z: -20, lat: 39.53, lon: -119.81, yaw: 1.2, v: 32, lights: true }));
    const stateOn2 = await c2.nextMsg((m) => m.type === 'player:state');
    assert.equal(stateOn2.id, w1.id);
    assert.equal(stateOn2.lat, 39.53);
    assert.equal(stateOn2.v, 32);

    // Unmoderated chat (preserves exact text including symbols without filtering)
    const rawText = 'Meet at Hwy 50 Nevada! <raw> & unfiltered 100%';
    c1.ws.send(JSON.stringify({ type: 'chat', text: rawText }));
    const [chat1, chat2] = await Promise.all([
      c1.nextMsg((m) => m.type === 'chat:msg'),
      c2.nextMsg((m) => m.type === 'chat:msg'),
    ]);
    assert.equal(chat1.message.text, rawText);
    assert.equal(chat2.message.text, rawText);
    assert.equal(chat2.message.name, 'NevadaGT');

    // Rename broadcast
    c2.ws.send(JSON.stringify({ type: 'rename', name: 'MoabKing' }));
    const renamedOn1 = await c1.nextMsg((m) => m.type === 'player:rename');
    assert.equal(renamedOn1.name, 'MoabKing');

    // Clean disconnect broadcast
    c2.ws.close();
    const leftOn1 = await c1.nextMsg((m) => m.type === 'player:leave');
    assert.equal(leftOn1.id, w2.id);
    assert.equal(leftOn1.count, 1);

    c1.ws.close();
  } finally {
    await mp.close();
    await new Promise((resolve) => server.close(resolve));
  }
});


