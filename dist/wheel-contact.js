import * as THREE from './vendor/three.module.js';
import {clamp} from './data.js';

// Keep wheel hubs in the road-aligned frame independently of sprung-body pitch and roll,
// applying realistic Ackermann steering geometry and damped vertical suspension travel.
export function ackermannWheelAngle(steerAngle, side, wheelbase = 2.75, track = 1.62) {
  if (Math.abs(steerAngle) < 1e-4) return 0;
  const sign = Math.sign(steerAngle);
  const abs = Math.min(Math.abs(steerAngle), 0.72);
  const tan = Math.tan(abs);
  const turnRadius = wheelbase / Math.max(tan, 1e-4);
  const inner = (sign > 0 && side > 0) || (sign < 0 && side < 0);
  const offset = inner ? -track * 0.5 : track * 0.5;
  const r = Math.max(wheelbase * 0.45, turnRadius + offset);
  return sign * Math.atan(wheelbase / r);
}

export function wheelContactRig(root, wheels, hiddenInCabin = false) {
  const assembly = new THREE.Group();
  root.add(assembly);
  root.updateMatrixWorld(true);
  let minZ = Infinity, maxZ = -Infinity, maxAbsX = 0;
  for (const wheel of wheels) {
    assembly.attach(wheel.pivot);
    const box = new THREE.Box3().setFromObject(wheel.pivot);
    wheel.rest = wheel.pivot.position.clone();
    wheel.alignment = wheel.pivot.quaternion.clone();
    wheel.clearance = wheel.rest.y - box.min.y;
    wheel.smoothY = 0;
    wheel.smoothSteer = 0;
    minZ = Math.min(minZ, wheel.rest.z);
    maxZ = Math.max(maxZ, wheel.rest.z);
    maxAbsX = Math.max(maxAbsX, Math.abs(wheel.rest.x));
  }
  const wheelbase = Math.max(1.8, maxZ - minZ);
  const track = Math.max(1.1, maxAbsX * 2);
  const up = new THREE.Vector3(0, 1, 0);
  const steer = new THREE.Quaternion();
  const patch = new THREE.Vector3();
  function update(camera, state, ground, dt = 1 / 60) {
    assembly.visible = !hiddenInCabin || camera !== 1;
    if (!assembly.visible) return;
    root.updateWorldMatrix(true, false);
    const alpha = 1 - Math.exp(-Math.max(0.001, dt) * 22);
    const steerAlpha = 1 - Math.exp(-Math.max(0.001, dt) * 18);
    for (const wheel of wheels) {
      const {pivot, front, side, rest, alignment, clearance} = wheel;
      const key = (front ? 'front' : 'rear') + (side > 0 ? 'Left' : 'Right');
      const toe = (state.systems?.[key] ?? 0) * side * .021;
      const targetSteer = (front ? ackermannWheelAngle(state.steer ?? 0, side, wheelbase, track) : 0) + toe;
      wheel.smoothSteer += (targetSteer - wheel.smoothSteer) * steerAlpha;
      steer.setFromAxisAngle(up, wheel.smoothSteer);
      pivot.quaternion.copy(steer).multiply(alignment);
      pivot.position.copy(rest);
      let targetY = 0;
      if (ground && (state.waterDepth ?? 0) < .04) {
        patch.set(rest.x, rest.y - clearance, rest.z).applyMatrix4(root.matrixWorld);
        const delta = ground(patch.x, patch.z) + .012 - patch.y;
        targetY = clamp(delta / Math.max(.85, root.matrixWorld.elements[5]), -.19, .19);
      }
      wheel.smoothY += (targetY - wheel.smoothY) * alpha;
      pivot.position.y += wheel.smoothY;
    }
  }
  return {update};
}

