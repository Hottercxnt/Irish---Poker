import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  createGame, addPlayer, removePlayer, updateSettings, startGame, resetToLobby,
  act, viewFor, getPlayer, GameError, MAX_PLAYERS,
} from './src/game.js';
import { botAction } from './src/bot.js';

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const SRC_DIR = path.join(ROOT_DIR, 'src'); // engine code, also used by the offline practice page
const ROOM_IDLE_MS = 30 * 60 * 1000;
const BOT_NAMES = ['Paddy', 'Siobhan', 'Seamus', 'Niamh', 'Declan', 'Aoife', 'Cormac', 'Roisin'];

// ---------- static files ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') { res.end('ok'); return; }
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const base = rel.startsWith('src/') ? ROOT_DIR : PUBLIC_DIR;
  const file = path.normalize(path.join(base, rel));
  const allowed = base === ROOT_DIR ? file.startsWith(SRC_DIR + path.sep) : file.startsWith(PUBLIC_DIR + path.sep);
  if (!allowed) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

// ---------- rooms ----------
/** code -> { code, game, hostId, sockets: Map<playerId, ws>, botTimer, idleTimer } */
const rooms = new Map();

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do code = Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
  while (rooms.has(code));
  return code;
}

const send = (ws, msg) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg)); };

function broadcast(room) {
  for (const [pid, ws] of room.sockets) {
    const state = viewFor(room.game, pid);
    for (const p of state.players) p.connected = p.isBot || room.sockets.has(p.id);
    send(ws, { type: 'state', code: room.code, hostId: room.hostId, state });
  }
}

function scheduleBots(room) {
  clearTimeout(room.botTimer);
  const { game } = room;
  for (const p of game.players) {
    if (!p.isBot) continue;
    const action = botAction(game, p.id);
    if (!action) continue;
    const delay = action.type === 'pickUp' ? 400 : 700 + Math.random() * 600;
    room.botTimer = setTimeout(() => {
      try { act(game, p.id, action); } catch (e) { console.error('bot error', e); return; }
      broadcast(room);
      scheduleBots(room);
    }, delay);
    return;
  }
}

function attach(ws, room, playerId) {
  const old = room.sockets.get(playerId);
  if (old && old !== ws) { send(old, { type: 'kicked', message: 'You joined from another tab.' }); old.close(); }
  ws.room = room;
  ws.playerId = playerId;
  room.sockets.set(playerId, ws);
  clearTimeout(room.idleTimer);
  send(ws, { type: 'joined', code: room.code, playerId });
  broadcast(room);
}

function requireHost(ws) {
  if (ws.room.hostId !== ws.playerId) throw new GameError('Only the host can do that.');
}

function handle(ws, msg) {
  switch (msg.type) {
    case 'create': {
      const room = { code: newCode(), game: createGame(), hostId: null, sockets: new Map() };
      const playerId = randomUUID();
      addPlayer(room.game, { id: playerId, name: msg.name });
      room.hostId = playerId;
      rooms.set(room.code, room);
      return attach(ws, room, playerId);
    }
    case 'join': {
      const room = rooms.get(String(msg.code || '').toUpperCase().trim());
      if (!room) throw new GameError('No game with that code.');
      const playerId = randomUUID();
      addPlayer(room.game, { id: playerId, name: msg.name });
      return attach(ws, room, playerId);
    }
    case 'rejoin': {
      const room = rooms.get(String(msg.code || '').toUpperCase());
      if (!room || !getPlayer(room.game, msg.playerId)) return send(ws, { type: 'rejoinFailed' });
      return attach(ws, room, msg.playerId);
    }
  }

  const room = ws.room;
  if (!room) throw new GameError('Join a game first.');
  const { game } = room;

  switch (msg.type) {
    case 'leave': {
      if (game.phase === 'lobby') {
        removePlayer(game, ws.playerId);
        if (room.hostId === ws.playerId) room.hostId = game.players.find((p) => !p.isBot)?.id ?? null;
      }
      room.sockets.delete(ws.playerId);
      ws.room = null;
      break;
    }
    case 'addBot': {
      requireHost(ws);
      if (game.players.length >= MAX_PLAYERS) throw new GameError('The table is full.');
      const used = new Set(game.players.map((p) => p.name));
      const name = BOT_NAMES.find((n) => !used.has(n)) ?? `Bot ${game.players.length + 1}`;
      addPlayer(game, { id: randomUUID(), name, isBot: true });
      break;
    }
    case 'removePlayer':
      requireHost(ws);
      if (msg.playerId === room.hostId) throw new GameError("The host can't be removed.");
      removePlayer(game, msg.playerId);
      {
        const kicked = room.sockets.get(msg.playerId);
        if (kicked) {
          send(kicked, { type: 'kicked', message: 'The host removed you from the game.' });
          kicked.room = null;
          room.sockets.delete(msg.playerId);
        }
      }
      break;
    case 'settings':
      requireHost(ws);
      updateSettings(game, msg.settings || {});
      break;
    case 'start':
      requireHost(ws);
      startGame(game);
      break;
    case 'playAgain':
      requireHost(ws);
      if (game.phase !== 'over') throw new GameError('The game is still going.');
      resetToLobby(game);
      break;
    case 'action':
      act(game, ws.playerId, msg.action);
      break;
    default:
      throw new GameError(`Unknown message "${msg.type}".`);
  }
  broadcast(room);
  scheduleBots(room);
}

const wss = new WebSocketServer({ server });
wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    try {
      handle(ws, msg);
    } catch (e) {
      if (!(e instanceof GameError)) console.error(e);
      send(ws, { type: 'error', message: e instanceof GameError ? e.message : 'Something went wrong.' });
    }
  });
  ws.on('close', () => {
    const room = ws.room;
    if (!room || room.sockets.get(ws.playerId) !== ws) return;
    room.sockets.delete(ws.playerId);
    broadcast(room);
    if (room.sockets.size === 0) {
      room.idleTimer = setTimeout(() => { clearTimeout(room.botTimer); rooms.delete(room.code); }, ROOM_IDLE_MS);
    }
  });
});

server.listen(PORT, () => console.log(`Irish Poker running on http://localhost:${PORT}`));
