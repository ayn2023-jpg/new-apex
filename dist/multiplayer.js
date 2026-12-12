import * as THREE from './vendor/three.module.js';
import { mercator } from './world-sources.js';

function wrapAngleDiff(target, current) {
  let d = (target - current) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function makeNameplateSprite(name) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  function draw(label) {
    ctx.clearRect(0, 0, 256, 64);
    const text = String(label || 'Driver').slice(0, 22);
    ctx.font = '700 24px system-ui, -apple-system, sans-serif';
    const tw = Math.min(230, ctx.measureText(text).width + 28);
    const x = (256 - tw) * 0.5;
    ctx.fillStyle = 'rgba(10, 14, 22, 0.84)';
    ctx.beginPath();
    ctx.roundRect(x, 12, tw, 40, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.78)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = '#f3f5f8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 33, 214);
    tex.needsUpdate = true;
  }

  draw(name);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.9, 0.72, 1);
  sprite.position.set(0, 2.25, 0);
  sprite.renderOrder = 10;
  return { sprite, draw, dispose() { tex.dispose(); mat.dispose(); } };
}

function createRemoteCarMesh(paintHex, name) {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(paintHex || '#c83e2b'),
    roughness: 0.22,
    metalness: 0.55,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x16222c,
    roughness: 0.12,
    metalness: 0.25,
    clearcoat: 0.9,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.78, metalness: 0.2 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xd0d6de, roughness: 0.28, metalness: 0.85 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff5de, emissive: 0xfff2cc, emissiveIntensity: 0.35, roughness: 0.15 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, emissive: 0xff2b1a, emissiveIntensity: 0.35, roughness: 0.2 });

  // Sculpted low-slung GT coupe body
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.56, 4.46), paintMat);
  chassis.position.set(0, 0.62, 0);
  chassis.castShadow = true;
  bodyGroup.add(chassis);

  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.18, 1.45), paintMat);
  hood.position.set(0, 0.92, 1.28);
  hood.rotation.x = 0.08;
  bodyGroup.add(hood);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.46, 1.88), glassMat);
  cabin.position.set(0, 1.12, -0.18);
  cabin.castShadow = true;
  bodyGroup.add(cabin);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.09, 1.44), paintMat);
  roof.position.set(0, 1.36, -0.22);
  bodyGroup.add(roof);

  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.90, 0.12, 4.54), darkMat);
  splitter.position.set(0, 0.34, 0);
  bodyGroup.add(splitter);

  const headL = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.08), headMat);
  headL.position.set(-0.62, 0.68, 2.23);
  const headR = headL.clone();
  headR.position.x = 0.62;
  bodyGroup.add(headL, headR);

  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.11, 0.08), tailMat);
  tailBar.position.set(0, 0.72, -2.23);
  bodyGroup.add(tailBar);

  // 4 realistic wheels with front steering pivots and spinning spokes
  const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.25, 16);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.26, 12);
  rimGeo.rotateZ(Math.PI / 2);

  const wheels = [];
  const frontPivots = [];
  for (const [wx, wz, front] of [
    [-0.90, 1.38, true],
    [0.90, 1.38, true],
    [-0.90, -1.36, false],
    [0.90, -1.36, false],
  ]) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, 0.34, wz);
    const spinGroup = new THREE.Group();
    const tire = new THREE.Mesh(wheelGeo, darkMat);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    spinGroup.add(tire, rim);
    pivot.add(spinGroup);
    root.add(pivot);
    wheels.push(spinGroup);
    if (front) frontPivots.push(pivot);
  }

  const plate = makeNameplateSprite(name);
  root.add(plate.sprite);

  return {
    root,
    bodyGroup,
    paintMat,
    headMat,
    tailMat,
    wheels,
    frontPivots,
    plate,
    dispose() {
      root.removeFromParent();
      plate.dispose();
      root.traverse((obj) => {
        if (obj.isMesh) obj.geometry?.dispose();
      });
      paintMat.dispose();
      glassMat.dispose();
      darkMat.dispose();
      rimMat.dispose();
      headMat.dispose();
      tailMat.dispose();
    },
  };
}

export function createMultiplayerClient({
  scene,
  course,
  roomId,
  initialName,
  carId,
  paint,
  onStatus,
  onPlayers,
  onChatHistory,
  onChatMessage,
}) {
  const peers = new Map();
  let ws = null;
  let myId = null;
  let myName = (initialName || '').trim() || 'Driver';
  let disposed = false;
  let reconnectTimer = 0;
  let reconnectDelay = 1200;
  let lastSendTime = 0;
  let latestPose = null;

  const isLive = Boolean(course?.data?.live);

  function resolveLocalXZ(p) {
    if (isLive && Number.isFinite(p.lat) && Number.isFinite(p.lon) && course.data?.local) {
      const m = mercator(p.lat, p.lon);
      return course.data.local(m.u, m.v);
    }
    return { x: p.x ?? 0, z: p.z ?? 0 };
  }

  function emitPlayersList() {
    const list = [];
    for (const peer of peers.values()) {
      list.push({
        id: peer.id,
        name: peer.name,
        x: peer.curX,
        z: peer.curZ,
        lat: peer.lat,
        lon: peer.lon,
        v: peer.v,
        paint: peer.paint,
      });
    }
    onPlayers?.(list, peers.size + (myId ? 1 : 0));
  }

  function upsertPeer(p) {
    if (!p || !p.id || p.id === myId) return;
    const pos = resolveLocalXZ(p);
    let peer = peers.get(p.id);
    if (!peer) {
      const mesh = createRemoteCarMesh(p.paint, p.name);
      scene.add(mesh.root);
      peer = {
        id: p.id,
        name: p.name || 'Driver',
        paint: p.paint || '#c83e2b',
        carId: p.carId || 'vesper',
        mesh,
        curX: pos.x,
        curY: p.y ?? 0,
        curZ: pos.z,
        curYaw: p.yaw ?? 0,
        targetX: pos.x,
        targetY: p.y ?? 0,
        targetZ: pos.z,
        targetYaw: p.yaw ?? 0,
        pitch: p.pitch ?? 0,
        roll: p.roll ?? 0,
        v: p.v ?? 0,
        steer: p.steer ?? 0,
        lat: p.lat ?? null,
        lon: p.lon ?? null,
        lights: Boolean(p.lights),
        braking: Boolean(p.braking),
        wheelSpin: 0,
      };
      mesh.root.position.set(pos.x, p.y ?? 0, pos.z);
      mesh.root.rotation.set(0, p.yaw ?? 0, 0, 'YXZ');
      peers.set(p.id, peer);
    } else {
      peer.targetX = pos.x;
      peer.targetY = p.y ?? peer.targetY;
      peer.targetZ = pos.z;
      peer.targetYaw = p.yaw ?? peer.targetYaw;
      peer.pitch = p.pitch ?? peer.pitch;
      peer.roll = p.roll ?? peer.roll;
      peer.v = p.v ?? peer.v;
      peer.steer = p.steer ?? peer.steer;
      if (Number.isFinite(p.lat) && Number.isFinite(p.lon)) {
        peer.lat = p.lat;
        peer.lon = p.lon;
      }
      peer.lights = Boolean(p.lights);
      peer.braking = Boolean(p.braking);
      if (p.name && p.name !== peer.name) {
        peer.name = p.name;
        peer.mesh.plate.draw(peer.name);
      }
      if (p.paint && p.paint !== peer.paint) {
        peer.paint = p.paint;
        peer.mesh.paintMat.color.set(peer.paint);
      }
      // Snap cleanly on large teleports (> 60m)
      if (Math.hypot(peer.targetX - peer.curX, peer.targetZ - peer.curZ) > 60) {
        peer.curX = peer.targetX;
        peer.curY = peer.targetY;
        peer.curZ = peer.targetZ;
        peer.curYaw = peer.targetYaw;
      }
    }
  }

  function removePeer(id) {
    const peer = peers.get(id);
    if (!peer) return;
    peer.mesh.dispose();
    peers.delete(id);
  }

  function clearPeers() {
    for (const peer of peers.values()) peer.mesh.dispose();
    peers.clear();
  }

  function connect() {
    if (disposed) return;
    if (typeof WebSocket === 'undefined') return;
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    const url = proto + location.host + '/ws';
    onStatus?.('connecting');
    try {
      ws = new WebSocket(url);
    } catch {
      scheduleReconnect();
      return;
    }

    ws.addEventListener('open', () => {
      if (disposed) { ws.close(); return; }
      reconnectDelay = 1200;
      const gps = isLive && latestPose && course.data?.toGPS ? course.data.toGPS(latestPose.x, latestPose.z) : null;
      ws.send(JSON.stringify({
        type: 'join',
        room: roomId || 'usa',
        name: myName,
        carId,
        paint,
        x: latestPose?.x ?? 0,
        y: latestPose?.y ?? 0,
        z: latestPose?.z ?? 0,
        lat: gps?.lat ?? null,
        lon: gps?.lon ?? null,
        yaw: latestPose?.yaw ?? 0,
      }));
    });

    ws.addEventListener('message', (event) => {
      if (disposed) return;
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'welcome') {
        myId = msg.id;
        clearPeers();
        for (const p of msg.players ?? []) upsertPeer(p);
        onStatus?.('online', msg.count ?? (peers.size + 1));
        emitPlayersList();
        onChatHistory?.(msg.chat ?? []);
      } else if (msg.type === 'player:join') {
        upsertPeer(msg.player);
        onStatus?.('online', msg.count ?? (peers.size + 1));
        emitPlayersList();
      } else if (msg.type === 'player:state') {
        upsertPeer(msg);
      } else if (msg.type === 'player:rename') {
        const peer = peers.get(msg.id);
        if (peer && msg.name) {
          peer.name = msg.name;
          peer.mesh.plate.draw(peer.name);
          emitPlayersList();
        }
      } else if (msg.type === 'player:leave') {
        removePeer(msg.id);
        onStatus?.('online', msg.count ?? (peers.size + 1));
        emitPlayersList();
      } else if (msg.type === 'chat:msg' && msg.message) {
        onChatMessage?.(msg.message);
      }
    });

    ws.addEventListener('close', () => {
      ws = null;
      if (disposed) return;
      onStatus?.('offline', 1);
      scheduleReconnect();
    });

    ws.addEventListener('error', () => {
      // Handled cleanly by close listener
    });
  }

  function scheduleReconnect() {
    if (disposed) return;
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, reconnectDelay);
    reconnectDelay = Math.min(8000, Math.round(reconnectDelay * 1.5));
  }

  connect();

  let uiSyncTimer = 0;

  return {
    update(dt, localPose, nowMs) {
      latestPose = localPose;
      // Publish local state at ~18 Hz
      if (ws && ws.readyState === WebSocket.OPEN && myId && nowMs - lastSendTime >= 55) {
        lastSendTime = nowMs;
        const gps = isLive && course.data?.toGPS ? course.data.toGPS(localPose.x, localPose.z) : null;
        ws.send(JSON.stringify({
          type: 'state',
          x: localPose.x,
          y: localPose.y,
          z: localPose.z,
          lat: gps?.lat ?? null,
          lon: gps?.lon ?? null,
          yaw: localPose.yaw,
          pitch: localPose.pitch ?? 0,
          roll: localPose.roll ?? 0,
          v: localPose.v ?? 0,
          steer: localPose.steer ?? 0,
          lights: Boolean(localPose.lights),
          braking: Boolean(localPose.braking),
          signal: localPose.signal ?? 0,
          carId,
          paint,
        }));
      }

      // Smoothly interpolate all remote cars and animate wheels/lights
      const lerpFactor = 1 - Math.exp(-11 * Math.min(0.1, dt));
      for (const peer of peers.values()) {
        peer.curX += (peer.targetX - peer.curX) * lerpFactor;
        peer.curZ += (peer.targetZ - peer.curZ) * lerpFactor;
        const groundY = course.data?.getHeight ? course.data.getHeight(peer.curX, peer.curZ) : peer.targetY;
        const desiredY = Math.abs(peer.targetY - groundY) < 4 ? groundY : peer.targetY;
        peer.curY += (desiredY - peer.curY) * lerpFactor;
        peer.curYaw += wrapAngleDiff(peer.targetYaw, peer.curYaw) * lerpFactor;

        peer.mesh.root.position.set(peer.curX, peer.curY, peer.curZ);
        peer.mesh.root.rotation.set(0, peer.curYaw, 0, 'YXZ');
        peer.mesh.bodyGroup.rotation.set(peer.pitch * 0.8, 0, peer.roll * 0.8);

        peer.wheelSpin += (peer.v / 0.34) * dt;
        for (const w of peer.mesh.wheels) w.rotation.x = peer.wheelSpin;
        for (const p of peer.mesh.frontPivots) p.rotation.y = peer.steer * 0.85;

        peer.mesh.headMat.emissiveIntensity = peer.lights ? 2.4 : 0.2;
        peer.mesh.tailMat.emissiveIntensity = peer.braking ? 3.2 : peer.lights ? 1.1 : 0.25;
      }

      if (peers.size && nowMs - uiSyncTimer > 450) {
        uiSyncTimer = nowMs;
        emitPlayersList();
      }
    },
    sendChat(text) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return false;
      const trimmed = String(text || '').trim();
      if (!trimmed) return false;
      ws.send(JSON.stringify({ type: 'chat', text: trimmed.slice(0, 400) }));
      return true;
    },
    setName(name) {
      const cleaned = String(name || '').trim().slice(0, 24);
      if (!cleaned) return;
      myName = cleaned;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'rename', name: myName }));
      }
    },
    getPeers() {
      return Array.from(peers.values()).map((p) => ({
        id: p.id,
        name: p.name,
        x: p.curX,
        z: p.curZ,
        lat: p.lat,
        lon: p.lon,
        v: p.v,
        paint: p.paint,
      }));
    },
    dispose() {
      disposed = true;
      clearTimeout(reconnectTimer);
      try { ws?.close(); } catch {}
      clearPeers();
    },
  };
}
