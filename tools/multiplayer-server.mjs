import { randomUUID } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';

const VALID_ROOMS = new Set(['usa', 'manhattan', 'japan']);
const MAX_CHAT_HISTORY = 80;
const MAX_CHAT_LEN = 400;
const MAX_NAME_LEN = 24;
const MAX_PAYLOAD_BYTES = 4096;

function sanitizeName(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ').trim().slice(0, MAX_NAME_LEN);
  return cleaned || fallback;
}

function sanitizeColor(raw) {
  return typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : '#c83e2b';
}

function sanitizeNumber(v, fallback = 0) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function attachMultiplayerServer(httpServer, { path = '/ws' } = {}) {
  const rooms = new Map();
  let nextChatId = 1;

  function getRoom(roomId) {
    const id = VALID_ROOMS.has(roomId) ? roomId : 'usa';
    if (!rooms.has(id)) {
      rooms.set(id, { id, players: new Map(), sockets: new Map(), chat: [] });
    }
    return rooms.get(id);
  }

  function sendJson(ws, payload) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function broadcast(room, payload, excludeId = null) {
    const encoded = JSON.stringify(payload);
    for (const [id, sock] of room.sockets) {
      if (id !== excludeId && sock.readyState === WebSocket.OPEN) {
        sock.send(encoded);
      }
    }
  }

  const wss = new WebSocketServer({
    server: httpServer,
    path,
    maxPayload: MAX_PAYLOAD_BYTES,
  });

  wss.on('connection', (ws) => {
    const playerId = randomUUID().slice(0, 12);
    let activeRoom = null;
    let player = null;
    ws.isAlive = true;

    ws.on('pong', () => { ws.isAlive = true; });

    function leaveCurrentRoom() {
      if (!activeRoom) return;
      activeRoom.players.delete(playerId);
      activeRoom.sockets.delete(playerId);
      broadcast(activeRoom, {
        type: 'player:leave',
        id: playerId,
        count: activeRoom.players.size,
      });
      activeRoom = null;
    }

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString('utf8'));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

      if (msg.type === 'join') {
        leaveCurrentRoom();
        activeRoom = getRoom(msg.room);
        const defaultName = 'Driver-' + playerId.slice(0, 4).toUpperCase();
        player = {
          id: playerId,
          name: sanitizeName(msg.name, defaultName),
          carId: typeof msg.carId === 'string' ? msg.carId.slice(0, 32) : 'vesper',
          paint: sanitizeColor(msg.paint),
          x: sanitizeNumber(msg.x),
          y: sanitizeNumber(msg.y),
          z: sanitizeNumber(msg.z),
          lat: Number.isFinite(msg.lat) ? msg.lat : null,
          lon: Number.isFinite(msg.lon) ? msg.lon : null,
          yaw: sanitizeNumber(msg.yaw),
          pitch: sanitizeNumber(msg.pitch),
          roll: sanitizeNumber(msg.roll),
          v: sanitizeNumber(msg.v),
          steer: sanitizeNumber(msg.steer),
          lights: Boolean(msg.lights),
          braking: Boolean(msg.braking),
          signal: Math.max(-1, Math.min(2, Math.trunc(sanitizeNumber(msg.signal)))),
          updatedAt: Date.now(),
        };
        activeRoom.players.set(playerId, player);
        activeRoom.sockets.set(playerId, ws);

        sendJson(ws, {
          type: 'welcome',
          id: playerId,
          room: activeRoom.id,
          count: activeRoom.players.size,
          players: Array.from(activeRoom.players.values()),
          chat: activeRoom.chat,
        });

        broadcast(activeRoom, {
          type: 'player:join',
          player,
          count: activeRoom.players.size,
        }, playerId);
        return;
      }

      if (!activeRoom || !player) return;

      if (msg.type === 'state') {
        player.x = sanitizeNumber(msg.x, player.x);
        player.y = sanitizeNumber(msg.y, player.y);
        player.z = sanitizeNumber(msg.z, player.z);
        if (Number.isFinite(msg.lat) && Number.isFinite(msg.lon)) {
          player.lat = msg.lat;
          player.lon = msg.lon;
        }
        player.yaw = sanitizeNumber(msg.yaw, player.yaw);
        player.pitch = sanitizeNumber(msg.pitch, player.pitch);
        player.roll = sanitizeNumber(msg.roll, player.roll);
        player.v = sanitizeNumber(msg.v, player.v);
        player.steer = sanitizeNumber(msg.steer, player.steer);
        player.lights = Boolean(msg.lights);
        player.braking = Boolean(msg.braking);
        player.signal = Math.max(-1, Math.min(2, Math.trunc(sanitizeNumber(msg.signal))));
        if (typeof msg.carId === 'string') player.carId = msg.carId.slice(0, 32);
        if (typeof msg.paint === 'string') player.paint = sanitizeColor(msg.paint);
        player.updatedAt = Date.now();

        broadcast(activeRoom, {
          type: 'player:state',
          id: playerId,
          x: player.x,
          y: player.y,
          z: player.z,
          lat: player.lat,
          lon: player.lon,
          yaw: player.yaw,
          pitch: player.pitch,
          roll: player.roll,
          v: player.v,
          steer: player.steer,
          lights: player.lights,
          braking: player.braking,
          signal: player.signal,
          carId: player.carId,
          paint: player.paint,
        }, playerId);
        return;
      }

      if (msg.type === 'rename') {
        const nextName = sanitizeName(msg.name, player.name);
        if (nextName === player.name) return;
        player.name = nextName;
        broadcast(activeRoom, {
          type: 'player:rename',
          id: playerId,
          name: player.name,
        });
        return;
      }

      if (msg.type === 'chat') {
        if (typeof msg.text !== 'string') return;
        // Unmoderated chat per user request: only strip null control chars & cap length, no word filtering.
        const text = msg.text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim().slice(0, MAX_CHAT_LEN);
        if (!text) return;
        const entry = {
          id: nextChatId++,
          playerId,
          name: player.name,
          text,
          ts: Date.now(),
        };
        activeRoom.chat.push(entry);
        if (activeRoom.chat.length > MAX_CHAT_HISTORY) {
          activeRoom.chat.splice(0, activeRoom.chat.length - MAX_CHAT_HISTORY);
        }
        broadcast(activeRoom, { type: 'chat:msg', message: entry });
      }
    });

    ws.on('close', leaveCurrentRoom);
    ws.on('error', leaveCurrentRoom);
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 25000);
  heartbeat.unref?.();

  wss.on('close', () => clearInterval(heartbeat));

  return {
    wss,
    rooms,
    close() {
      clearInterval(heartbeat);
      return new Promise((resolve) => wss.close(resolve));
    },
  };
}
