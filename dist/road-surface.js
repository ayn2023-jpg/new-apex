// Deterministic road surface imperfections: subtle asphalt undulations,
// expansion joints, weathered potholes, and natural off-road terrain roughness.

function hash2(ix, iz) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function sampleRoadImperfection(x, z, surface = 'road') {
  if (!Number.isFinite(x) || !Number.isFinite(z) || surface === 'water') {
    return { heightOffset: 0, bumpImpulse: 0, steerKick: 0, isPothole: false, roughness: 0 };
  }

  if (surface === 'road') {
    // Subtle real-world road crown settling & thermal undulation (±1.6 cm)
    const undulation =
      Math.sin(x * 0.085 + Math.cos(z * 0.062) * 1.3) * 0.011 +
      Math.cos(z * 0.093 - Math.sin(x * 0.071) * 1.1) * 0.009;

    // Periodic highway concrete expansion joints (every ~18.5 m)
    const jointPhase = Math.abs(((x * 0.707 + z * 0.707) % 18.5 + 18.5) % 18.5 - 9.25);
    const jointDip = jointPhase < 0.16 ? -0.012 * (1 - jointPhase / 0.16) : 0;

    // Sparse deterministic potholes in 14 m spatial cells (~16% of cells)
    const cellSize = 14;
    const cx = Math.floor(x / cellSize);
    const cz = Math.floor(z / cellSize);
    const cellSeed = hash2(cx, cz);

    let potholeDip = 0;
    let isPothole = false;
    let steerKick = 0;

    if (cellSeed < 0.16) {
      const px = (cx + 0.18 + hash2(cx + 17, cz + 31) * 0.64) * cellSize;
      const pz = (cz + 0.18 + hash2(cx + 53, cz + 71) * 0.64) * cellSize;
      const radius = 0.48 + hash2(cx + 97, cz + 13) * 0.44;
      const depth = 0.042 + hash2(cx + 29, cz + 89) * 0.048; // 4.2 cm to 9.0 cm
      const dx = x - px;
      const dz = z - pz;
      const dist = Math.hypot(dx, dz);
      if (dist < radius) {
        const t = 1 - dist / radius;
        // Steep outer lip, flat-ish weathered bowl bottom
        const bowl = t * t * (3 - 2 * t);
        potholeDip = -depth * bowl;
        isPothole = bowl > 0.25;
        steerKick = (hash2(cx + 113, cz + 17) - 0.5) * 0.095 * bowl;
      }
    }

    const heightOffset = undulation + jointDip + potholeDip;
    const bumpImpulse = potholeDip * 14.5 + jointDip * 5.2;
    return {
      heightOffset,
      bumpImpulse,
      steerKick,
      isPothole,
      roughness: isPothole ? 0.85 : 0.12,
    };
  }

  // Off-road (forest floor, desert dirt, grass, sand, gravel) has stronger organic bumps
  const offUndulation =
    Math.sin(x * 0.28 + Math.cos(z * 0.23) * 1.6) * 0.038 +
    Math.cos(z * 0.34 - Math.sin(x * 0.21) * 1.4) * 0.032 +
    Math.sin(x * 0.92 + z * 0.88) * 0.014;
  return {
    heightOffset: offUndulation,
    bumpImpulse: offUndulation * 4.5,
    steerKick: Math.sin(x * 0.55 - z * 0.48) * 0.018,
    isPothole: false,
    roughness: surface === 'sand' ? 0.55 : 0.68,
  };
}
