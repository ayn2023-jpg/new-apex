// Pure vehicle dynamics & intelligent traffic math for Grand Touring: 1:1.
// Dependency-free so both the browser simulation and node:test unit suite share the exact formulas.

const clampVal = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Pacejka Magic Formula lateral tire force.
 * Produces crisp turn-in stiffness, a realistic slip-angle peak (~7-10 deg),
 * and progressive post-peak slide falloff for controllable grand-touring drifts.
 */
export function pacejkaLateralForce(slipAngle, peakForce, B = 10.5, C = 1.48, E = -0.35) {
  if (peakForce <= 0 || !Number.isFinite(slipAngle)) return 0;
  const x = B * slipAngle;
  const phi = x - E * (x - Math.atan(x));
  return -peakForce * Math.sin(C * Math.atan(phi));
}

/**
 * Realistic tire load-sensitivity: marginal grip drops slightly under extreme axle load,
 * rewarding smooth trail-braking and progressive throttle application.
 */
export function computeTireLoadGrip(load, nominalLoad, mu) {
  if (load <= 0 || nominalLoad <= 0 || mu <= 0) return 0;
  const ratio = clampVal(load / nominalLoad, 0.15, 2.2);
  const sensitivity = clampVal(1.06 - 0.085 * (ratio - 1), 0.86, 1.12);
  return load * mu * sensitivity;
}

/**
 * Speed-sensitive steering angle envelope: full tight turning lock in cities,
 * crisp progressive authority at highway and grand-touring speeds.
 */
export function computeSteerLimit(wheelbase, mu, speed, assist = true) {
  const g = 9.81;
  const v2 = speed * speed;
  const lateralCap = Math.atan((wheelbase * mu * g * (assist ? 1.08 : 1.28)) / (v2 + 8.5)) + 0.012;
  return clampVal(lateralCap, 0.045, 0.64);
}

/**
 * Subtle pneumatic-trail self-aligning steering feel when the rear steps out,
 * helping drivers catch slides smoothly without unnatural snap-spins.
 */
export function computeSelfAlignSteer(rearSlip, speed, inputSteer, assist = true) {
  if (speed < 4.5) return 0;
  const speedWeight = clampVal((speed - 4.5) / 14, 0, 1);
  const releaseBias = clampVal(1 - Math.abs(inputSteer) * 0.72, 0.25, 1);
  const gain = assist ? 0.24 : 0.11;
  return clampVal(-rearSlip * gain * speedWeight * releaseBias, -0.22, 0.22);
}

/**
 * Intelligent Driver Model (IDM) longitudinal acceleration for smooth, human-like NPC traffic.
 * Anticipates closing speed and maintains speed-proportional headway instead of jerky stops.
 */
export function idmAcceleration(speed, desiredSpeed, gap, closingSpeed, opts = {}) {
  const aMax = opts.maxAccel ?? 2.9;
  const bComf = opts.comfBrake ?? 3.6;
  const s0 = opts.minGap ?? 2.8;
  const T = opts.timeHeadway ?? 1.25;
  const v0 = Math.max(0.5, desiredSpeed);
  const v = Math.max(0, speed);
  const freeTerm = 1 - Math.pow(v / v0, 4);
  if (!Number.isFinite(gap) || gap > 120) {
    return clampVal(aMax * freeTerm, -7.8, aMax);
  }
  const effectiveGap = Math.max(0.35, gap);
  const sStar = s0 + Math.max(0, v * T + (v * closingSpeed) / (2 * Math.sqrt(aMax * bComf)));
  const ratio = sStar / effectiveGap;
  const accel = aMax * (freeTerm - ratio * ratio);
  return clampVal(accel, -8.5, aMax);
}

/**
 * Smooth, physically grounded kinematic Ackermann steering angle for NPC front wheels.
 * Eliminates high-frequency jitter while clearly turning wheels into corners and lane shifts.
 */
export function npcWheelSteerAngle(yawRate, speed, laneShiftVel, wheelbase, prevAngle, dt) {
  const safeV = Math.max(Math.abs(speed), 1.4);
  const curvatureSteer = Math.atan((wheelbase * yawRate) / safeV);
  const laneSteer = Math.atan2(laneShiftVel, safeV + 1.8) * 0.65;
  const target = clampVal(curvatureSteer + laneSteer, -0.52, 0.52);
  const rate = Math.abs(target) > Math.abs(prevAngle) ? 14 : 10;
  const alpha = 1 - Math.exp(-Math.max(0.001, dt) * rate);
  return prevAngle + (target - prevAngle) * alpha;
}
