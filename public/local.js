// Offline practice mode: runs the game engine in the browser and stands in
// for the WebSocket server, so app.js works unchanged against computer players.
import {
  createGame, addPlayer, removePlayer, updateSettings, startGame, resetToLobby,
  act, viewFor, GameError, MAX_PLAYERS,
} from './src/game.js';
import { botAction } from './src/bot.js';

const BOT_NAMES = ['Paddy', 'Siobhan', 'Seamus', 'Niamh', 'Declan', 'Aoife', 'Cormac'];
const YOU = 'you';
let game = null;
let botTimer = null;

class LocalSocket {
  static OPEN = 1;
  constructor() {
    this.readyState = 0;
    setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 0);
  }
  send(raw) {
    const msg = JSON.parse(raw);
    setTimeout(() => {
      try { handle(this, msg); } catch (e) {
        if (!(e instanceof GameError)) console.error(e);
        this.emit({ type: 'error', message: e instanceof GameError ? e.message : 'Something went wrong.' });
      }
    }, 0);
  }
  emit(msg) { this.onmessage?.({ data: JSON.stringify(msg) }); }
  close() {}
}

function broadcast(sock) {
  const state = viewFor(game, YOU);
  for (const p of state.players) p.connected = true;
  sock.emit({ type: 'state', code: 'LOCAL', hostId: YOU, state });
}

function addBot() {
  if (game.players.length >= MAX_PLAYERS) throw new GameError('The table is full.');
  const used = new Set(game.players.map((p) => p.name));
  const name = BOT_NAMES.find((n) => !used.has(n)) ?? `Bot ${game.players.length + 1}`;
  addPlayer(game, { id: `bot-${Math.random().toString(36).slice(2)}`, name, isBot: true });
}

function scheduleBots(sock) {
  clearTimeout(botTimer);
  for (const p of game.players) {
    if (!p.isBot) continue;
    const a = botAction(game, p.id);
    if (!a) continue;
    botTimer = setTimeout(() => {
      act(game, p.id, a);
      broadcast(sock);
      scheduleBots(sock);
    }, a.type === 'pickUp' ? 400 : 800 + Math.random() * 600);
    return;
  }
}

function handle(sock, msg) {
  switch (msg.type) {
    case 'create':
      game = createGame();
      addPlayer(game, { id: YOU, name: msg.name });
      addBot(); addBot();
      sock.emit({ type: 'joined', code: 'LOCAL', playerId: YOU });
      break;
    case 'join': throw new GameError('Joining friends needs the online version.');
    case 'rejoin': return sock.emit({ type: 'rejoinFailed' });
    case 'leave': game = null; clearTimeout(botTimer); return;
    case 'addBot': addBot(); break;
    case 'removePlayer': removePlayer(game, msg.playerId); break;
    case 'settings': updateSettings(game, msg.settings || {}); break;
    case 'start': startGame(game); break;
    case 'playAgain': resetToLobby(game); break;
    case 'action': act(game, YOU, msg.action); break;
    default: throw new GameError(`Unknown message "${msg.type}".`);
  }
  broadcast(sock);
  scheduleBots(sock);
}

window.IRISH_POKER_LOCAL = true;
window.WebSocket = LocalSocket;
