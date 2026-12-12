// Pure, deterministic terrain elevation, semantic mask, and road-graph logic
// shared by the Live United States world streamer and unit tests.

export function clamp(x, min, max) {
  return x < min ? min : x > max ? max : x;
}

/**
 * Decode Terrarium RGB elevation pixels into a smooth Float32Array (meters).
 * Removes isolated DEM spikes while preserving chunk borders for seamless stitching.
 */
export function decodeTerrariumDEM(rgba, width, height, smoothPasses = 1) {
  const count = width * height;
  const raw = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    raw[i] = rgba[o] * 256 + rgba[o + 1] + rgba[o + 2] / 256 - 32768;
  }
  // Pass 1: remove isolated survey/quantization spikes (> 1.8m above/below all 4 neighbors).
  let current = raw;
  const despiked = new Float32Array(count);
  despiked.set(current);
  const cutoff = 1.8;
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      const a = current[idx - 1], b = current[idx + 1], c = current[idx - width], d = current[idx + width];
      const lo = Math.min(a, b, c, d), hi = Math.max(a, b, c, d);
      const h = current[idx];
      if (hi - lo <= cutoff * 2.6) {
        if (h > hi + cutoff) despiked[idx] = hi + cutoff * 0.3;
        else if (h < lo - cutoff) despiked[idx] = lo - cutoff * 0.3;
      }
      // Eliminate invalid oceanic/coastal below-sea-level DEM trenches next to positive land
      if (despiked[idx] < -1.5 && hi > -0.2) {
        despiked[idx] = Math.max(-0.5, (a + b + c + d) * 0.25);
      }
    }
  }
  current = despiked;

  // Pass 2: gentle 3x3 interior smoothing to eliminate DEM stair-step facets without altering tile borders.
  for (let pass = 0; pass < smoothPasses; pass++) {
    const next = new Float32Array(count);
    next.set(current);
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        const center = current[idx];
        const avg = (
          center * 4 +
          (current[idx - 1] + current[idx + 1] + current[idx - width] + current[idx + width]) * 2 +
          (current[idx - width - 1] + current[idx - width + 1] + current[idx + width - 1] + current[idx + width + 1])
        ) / 16;
        // Blend strongly on gentle/urban terrain, preserve dramatic natural cliffs (like Grand Canyon).
        const localDiff = Math.abs(center - avg);
        const weight = localDiff > 7 ? 0.16 : 0.68;
        next[idx] = center + (avg - center) * weight;
      }
    }
    current = next;
  }
  return current;
}

/**
 * Bilinear DEM sampling with optional cross-chunk neighbor lookup so chunk borders match seamlessly.
 */
export function sampleBilinearDEM(heights, w, h, uNorm, vNorm, neighborSample = null) {
  const u = uNorm * w - 0.5;
  const v = vNorm * h - 0.5;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const a = u - i;
  const b = v - j;
  const at = (ix, iy) => {
    if (ix >= 0 && iy >= 0 && ix < w && iy < h) return heights[iy * w + ix];
    if (neighborSample) {
      const val = neighborSample(ix, iy);
      if (val !== null && val !== undefined) return val;
    }
    return heights[clamp(iy, 0, h - 1) * w + clamp(ix, 0, w - 1)];
  };
  return (1 - b) * (at(i, j) * (1 - a) + at(i + 1, j) * a) +
    b * (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a);
}

/**
 * Compose crisp, anti-aliasing-free semantic cell codes from independent binary/alpha feature layers.
 * Priority: aeroway (8) > road (2) > building (5) > water (10) > park (4) > ground (1).
 * Because each layer is thresholded independently on its alpha channel, edge blending between
 * water (10) and ground (1) or road (2) can NEVER synthesize phantom building (5) or fence (8/9) walls.
 */
export function composeSemanticGrid(count, layers, threshold = 136) {
  const cells = new Uint8Array(count);
  const { parkAlpha, waterAlpha, buildingAlpha, roadAlpha, aerowayAlpha } = layers;
  for (let i = 0; i < count; i++) {
    const a = i * 4 + 3;
    if (aerowayAlpha && aerowayAlpha[a] >= threshold) {
      cells[i] = 8;
    } else if (roadAlpha && roadAlpha[a] >= 96) {
      // Slightly generous road threshold carves drivable streets cleanly through adjacent footprints.
      cells[i] = 2;
    } else if (buildingAlpha && buildingAlpha[a] >= 172) {
      // Strict building interior threshold prevents invisible walls outside actual wall geometry.
      cells[i] = 5;
    } else if (waterAlpha && waterAlpha[a] >= threshold) {
      cells[i] = 10;
    } else if (parkAlpha && parkAlpha[a] >= threshold) {
      cells[i] = 4;
    } else {
      cells[i] = 1;
    }
  }
  return cells;
}

/**
 * Determine whether a cell code represents a solid vehicle barrier.
 * Live USA mode only blocks verified building interiors (cell 5); airport runways (cell 8) are drivable.
 */
export function isCellSolid(cellCode, isLiveMap, waterDepth = 0, buildingCheck = null) {
  if (isLiveMap) {
    return cellCode === 5;
  }
  if (buildingCheck) {
    if (buildingCheck(cellCode)) return true;
  } else if (cellCode === 5) {
    return true;
  }
  return cellCode === 8 || cellCode === 9 || (cellCode === 0 && waterDepth === 0);
}

/**
 * Compute a smooth shore distance field (0 at land/shoreline -> 255 at >= maxMeters deep).
 * Uses diagonal chamfer weights (10 cardinal, 14 diagonal) so shorelines look smooth and organic.
 */
export function computeCoastDistanceField(isWaterAt, sizeMeters, grid = 256, maxMeters = 48) {
  const dist = new Uint16Array(grid * grid);
  const INF = 60000;
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      dist[y * grid + x] = isWaterAt((x + 0.5) * sizeMeters / grid, (y + 0.5) * sizeMeters / grid) ? INF : 0;
    }
  }
  // Forward pass
  for (let y = 0; y < grid; y++) {
    const row = y * grid;
    for (let x = 0; x < grid; x++) {
      const i = row + x;
      let d = dist[i];
      if (!d) continue;
      if (x > 0) d = Math.min(d, dist[i - 1] + 10);
      if (y > 0) {
        d = Math.min(d, dist[i - grid] + 10);
        if (x > 0) d = Math.min(d, dist[i - grid - 1] + 14);
        if (x < grid - 1) d = Math.min(d, dist[i - grid + 1] + 14);
      }
      dist[i] = d;
    }
  }
  // Backward pass
  for (let y = grid - 1; y >= 0; y--) {
    const row = y * grid;
    for (let x = grid - 1; x >= 0; x--) {
      const i = row + x;
      let d = dist[i];
      if (!d) continue;
      if (x < grid - 1) d = Math.min(d, dist[i + 1] + 10);
      if (y < grid - 1) {
        d = Math.min(d, dist[i + grid] + 10);
        if (x < grid - 1) d = Math.min(d, dist[i + grid + 1] + 14);
        if (x > 0) d = Math.min(d, dist[i + grid - 1] + 14);
      }
      dist[i] = d;
    }
  }
  const out = new Uint8Array(grid * grid);
  const metersPerUnit = (sizeMeters / grid) / 10;
  for (let i = 0; i < out.length; i++) {
    if (dist[i] >= INF) {
      out[i] = 255;
    } else {
      out[i] = Math.min(255, Math.round((dist[i] * metersPerUnit / maxMeters) * 255));
    }
  }
  return out;
}

/**
 * Smooth road centerline heights and limit abrupt grade spikes while preserving start/end heights
 * so adjacent tiles stitch cleanly.
 */
export function smoothRoadHeights(points, rawHeights, passes = 3, maxGrade = 0.22) {
  const n = points.length;
  if (n <= 2) return rawHeights.slice();
  let cur = Float64Array.from(rawHeights);
  for (let pass = 0; pass < passes; pass++) {
    const next = cur.slice();
    for (let i = 1; i < n - 1; i++) {
      next[i] = cur[i - 1] * 0.25 + cur[i] * 0.5 + cur[i + 1] * 0.25;
    }
    // Forward grade clamp from start endpoint
    for (let i = 1; i < n - 1; i++) {
      const dist = Math.max(0.5, Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
      const maxDelta = dist * maxGrade;
      const diff = next[i] - next[i - 1];
      if (Math.abs(diff) > maxDelta) next[i] = next[i - 1] + Math.sign(diff) * maxDelta;
    }
    // Backward grade clamp from end endpoint so junctions stay smooth on both sides
    for (let i = n - 2; i >= 1; i--) {
      const dist = Math.max(0.5, Math.hypot(points[i + 1].x - points[i].x, points[i + 1].z - points[i].z));
      const maxDelta = dist * maxGrade;
      const diff = next[i] - next[i + 1];
      if (Math.abs(diff) > maxDelta) next[i] = next[i + 1] + Math.sign(diff) * maxDelta;
    }
    cur = next;
  }
  return Array.from(cur);
}

/**
 * Build a connected traffic road graph across loaded US chunks using spatial grid snapping
 * so intersections and chunk-border roads stitch together cleanly.
 */
export function buildConnectedRoadGraph(chunks, snapMeters = 2.6) {
  const points = [];
  const edges = [];
  const seenEdges = new Set();
  const buckets = new Map();

  function getPoint(x, z) {
    const gx = Math.round(x / snapMeters);
    const gz = Math.round(z / snapMeters);
    let bestIdx = -1;
    let bestDist = snapMeters * snapMeters;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const list = buckets.get(`${gx + dx}/${gz + dz}`);
        if (!list) continue;
        for (const idx of list) {
          const pt = points[idx];
          const d2 = (pt[0] - x) ** 2 + (pt[1] - z) ** 2;
          if (d2 < bestDist) {
            bestDist = d2;
            bestIdx = idx;
          }
        }
      }
    }
    if (bestIdx !== -1) return bestIdx;
    const idx = points.length;
    points.push([x, z]);
    const key = `${gx}/${gz}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(idx);
    return idx;
  }

  for (const chunk of chunks) {
    const ox = chunk.ox ?? 0;
    const oz = chunk.oz ?? 0;
    for (const road of chunk.features?.roads ?? []) {
      let prev;
      for (const v of road.points) {
        const idx = getPoint(ox + v.x, oz + v.z);
        if (prev !== undefined && prev !== idx) {
          const edgeKey = `${prev}>${idx}`;
          if (!seenEdges.has(edgeKey)) {
            seenEdges.add(edgeKey);
            edges.push([prev, idx, road.mode, road.width, road.speed]);
          }
        }
        prev = idx;
      }
    }
  }
  return { points, edges };
}
