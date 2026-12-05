import { newDeck, shuffle } from './cards.js';
import { evaluate, CATEGORY } from './hands.js';

export const DEFAULT_SETTINGS = {
  maxTallies: 5, // tallies (losses) that knock you out of the game
  knockTieLoses: true, // a knocker who only ties for best hand has failed
};
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const HAND_SIZE = 5;

export class GameError extends Error {}

export function createGame(settings = {}) {
  return {
    phase: 'lobby', // lobby | playing | over
    settings: { ...DEFAULT_SETTINGS, ...settings },
    players: [],
    dealerIndex: -1,
    roundNumber: 0,
    round: null,
    winners: null,
    log: [],
  };
}

const fail = (msg) => { throw new GameError(msg); };

function log(game, msg) {
  game.log.push(msg);
  if (game.log.length > 60) game.log.shift();
}

export function getPlayer(game, id) {
  return game.players.find((p) => p.id === id);
}
const nameOf = (game, id) => getPlayer(game, id)?.name ?? '?';
const indexOf = (game, id) => game.players.findIndex((p) => p.id === id);

export function addPlayer(game, { id, name, isBot = false }) {
  if (game.phase !== 'lobby') fail('The game has already started.');
  if (game.players.length >= MAX_PLAYERS) fail(`The table is full (${MAX_PLAYERS} players max).`);
  if (getPlayer(game, id)) fail('Player already at the table.');
  const player = { id, name: String(name || 'Player').slice(0, 20), isBot, tallies: 0, out: false };
  game.players.push(player);
  return player;
}

export function removePlayer(game, id) {
  if (game.phase !== 'lobby') fail('Players can only be removed in the lobby.');
  game.players = game.players.filter((p) => p.id !== id);
}

export function updateSettings(game, settings) {
  if (game.phase !== 'lobby') fail('Settings can only be changed in the lobby.');
  const s = game.settings;
  if (settings.maxTallies !== undefined) {
    const n = Math.round(Number(settings.maxTallies));
    if (!Number.isFinite(n) || n < 1 || n > 50) fail('Tallies to be out must be between 1 and 50.');
    s.maxTallies = n;
  }
  if (settings.knockTieLoses !== undefined) s.knockTieLoses = !!settings.knockTieLoses;
}

/** Ids of players still in the game, clockwise starting at players[startIndex]. */
function orderFrom(game, startIndex) {
  const n = game.players.length;
  const ids = [];
  for (let i = 0; i < n; i++) {
    const p = game.players[(startIndex + i) % n];
    if (!p.out) ids.push(p.id);
  }
  return ids;
}

function nextActiveIndex(game, fromIndex) {
  const n = game.players.length;
  for (let i = 1; i <= n; i++) {
    const idx = (fromIndex + i) % n;
    if (!game.players[idx].out) return idx;
  }
  return -1;
}

export function activePlayers(game) {
  return game.players.filter((p) => !p.out);
}

export function startGame(game, rng = Math.random) {
  if (game.phase !== 'lobby') fail('The game has already started.');
  if (game.players.length < MIN_PLAYERS) fail(`Need at least ${MIN_PLAYERS} players.`);
  for (const p of game.players) { p.tallies = 0; p.out = false; }
  game.phase = 'playing';
  game.winners = null;
  game.roundNumber = 0;
  game.log = [];
  game.dealerIndex = Math.floor(rng() * game.players.length);
  startRound(game, rng);
}

/** Send a finished game back to the lobby with the same players. */
export function resetToLobby(game) {
  game.phase = 'lobby';
  game.round = null;
  game.winners = null;
  game.roundNumber = 0;
  for (const p of game.players) { p.tallies = 0; p.out = false; }
}

function startRound(game, rng) {
  game.roundNumber++;
  const deck = shuffle(newDeck(), rng);
  const firstIndex = nextActiveIndex(game, game.dealerIndex);
  const order = orderFrom(game, firstIndex);
  const hands = {};
  const pickedUp = {};
  for (const id of order) { hands[id] = []; pickedUp[id] = false; }
  for (let k = 0; k < HAND_SIZE; k++) for (const id of order) hands[id].push(deck.pop());
  game.round = {
    phase: 'blind', // blind (cards face down) | play | over
    hands,
    pickedUp,
    deck,
    faceUp: deck.pop(), // the card the previous player put down (one is flipped to start)
    dead: [], // face-up cards nobody took
    putDown: null, // card the current player has put down this turn, before picking up
    turnIndex: firstIndex,
    knock: null, // { playerId, blind, remaining: [ids still to take their last turn] }
    turnsTaken: 0,
    result: null,
  };
  log(game, `Round ${game.roundNumber}: ${nameOf(game, game.players[game.dealerIndex].id)} deals. ${game.round.faceUp.id} is flipped.`);
}

export function currentPlayerId(game) {
  const r = game.round;
  if (!r || r.phase !== 'play') return null;
  return game.players[r.turnIndex]?.id ?? null;
}

/**
 * Apply an action for a player. Throws GameError for illegal moves.
 * Actions: pickUp, blindKnock, discard {cardId} then draw {source: 'deck'|'faceUp'}, knock, nextRound
 */
export function act(game, playerId, action, rng = Math.random) {
  if (game.phase !== 'playing') fail('No game in progress.');
  const player = getPlayer(game, playerId);
  if (!player) fail('You are not at this table.');
  const r = game.round;
  const type = action?.type;

  if (type === 'nextRound') {
    if (r.phase !== 'over') fail('The round is not over yet.');
    game.dealerIndex = nextActiveIndex(game, game.dealerIndex);
    startRound(game, rng);
    return;
  }

  if (player.out) fail('You are out of the game.');
  if (r.phase === 'over') fail('The round is over.');

  switch (type) {
    case 'pickUp': {
      if (r.phase !== 'blind') fail('Cards have already been picked up.');
      if (r.pickedUp[playerId]) fail('You already picked up your cards.');
      r.pickedUp[playerId] = true;
      if (checkInstant(game, playerId)) return;
      if (activePlayers(game).every((p) => r.pickedUp[p.id])) {
        r.phase = 'play';
        log(game, `Everyone has their cards. ${nameOf(game, currentPlayerId(game))} goes first.`);
      }
      return;
    }

    case 'blindKnock': {
      if (r.phase !== 'blind') fail('Too late to blind knock - cards are already being played.');
      if (r.pickedUp[playerId]) fail('You already looked at your cards, so you cannot blind knock.');
      const firstIndex = nextActiveIndex(game, game.dealerIndex);
      const remaining = orderFrom(game, firstIndex).filter((id) => id !== playerId);
      r.knock = { playerId, blind: true, remaining };
      log(game, `${player.name} BLIND KNOCKS without looking! Everyone else gets one last swap.`);
      for (const id of remaining) {
        r.pickedUp[id] = true;
        if (checkInstant(game, id)) return;
      }
      r.phase = 'play';
      r.turnIndex = indexOf(game, remaining[0]);
      return;
    }

    case 'knock':
    case 'draw':
    case 'discard':
      break;

    default:
      fail(`Unknown action "${type}".`);
  }

  // Turn actions
  if (r.phase !== 'play') fail('Pick up your cards first.');
  if (currentPlayerId(game) !== playerId) fail("It's not your turn.");
  const hand = r.hands[playerId];

  if (type === 'knock') {
    if (r.putDown) fail('You already put a card down - pick one up.');
    if (r.knock) fail('Someone has already knocked.');
    const remaining = orderFrom(game, nextActiveIndex(game, r.turnIndex)).filter((id) => id !== playerId);
    r.knock = { playerId, blind: false, remaining };
    log(game, `${player.name} KNOCKS! Everyone else gets one last swap.`);
    r.turnIndex = indexOf(game, remaining[0]);
    return;
  }

  if (type === 'discard') {
    if (r.putDown) fail('You already put a card down - now pick one up.');
    const idx = hand.findIndex((c) => c.id === action.cardId);
    if (idx === -1) fail('That card is not in your hand.');
    [r.putDown] = hand.splice(idx, 1);
    return;
  }

  // draw: take the top of the deck or the card the previous player put down
  if (!r.putDown) fail('Put a card down first.');
  if (action.source === 'deck') {
    if (!r.deck.length) fail('The deck is empty.');
    hand.push(r.deck.pop());
    if (r.faceUp) r.dead.push(r.faceUp);
  } else if (action.source === 'faceUp') {
    if (!r.faceUp) fail('There is no face-up card to take.');
    hand.push(r.faceUp);
  } else fail('Pick up from "deck" or "faceUp".');
  r.faceUp = r.putDown;
  r.putDown = null;
  r.turnsTaken++;

  if (checkInstant(game, playerId)) return;

  if (r.knock) {
    r.knock.remaining = r.knock.remaining.filter((id) => id !== playerId);
    if (!r.knock.remaining.length) return showdown(game, 'knock');
  }
  if (!r.deck.length) {
    log(game, 'The deck has run out!');
    return showdown(game, 'deck');
  }
  r.turnIndex = r.knock ? indexOf(game, r.knock.remaining[0]) : nextActiveIndex(game, r.turnIndex);
}

/** Royal flush wins the game, four of a kind wins the round - instantly. */
function checkInstant(game, playerId) {
  const hand = game.round.hands[playerId];
  if (hand.length !== HAND_SIZE) return false;
  const ev = evaluate(hand);
  if (ev.category === CATEGORY.ROYAL_FLUSH) {
    log(game, `${nameOf(game, playerId)} has a ROYAL FLUSH and wins the game!`);
    finishRound(game, { reason: 'royal', winnerIds: [playerId], deltas: {} });
    endGame(game, [playerId]);
    return true;
  }
  if (ev.category === CATEGORY.FOUR) {
    const r = game.round;
    const deltas = {};
    let message = `${nameOf(game, playerId)} has ${ev.description} and wins the round instantly!`;
    const others = activePlayers(game).map((p) => p.id).filter((id) => id !== playerId);
    const worst = worstOf(game, others);
    if (r.knock && r.knock.playerId !== playerId) {
      const n = failedKnockPenalty(game, r.knock);
      if (n) deltas[r.knock.playerId] = n;
      message += ` ${nameOf(game, r.knock.playerId)}'s knock fails${n ? ` with the worst hand (+${n})` : ', but they beat someone (no tally)'}.`;
    }
    const worstOthers = worst.filter((id) => !deltas[id]);
    for (const id of worstOthers) deltas[id] = 1;
    if (worstOthers.length) message += ` ${listNames(game, worstOthers)} had the worst hand (+1).`;
    log(game, message);
    finishRound(game, { reason: 'quads', winnerIds: [playerId], deltas, message });
    return true;
  }
  return false;
}

function scoresFor(game, ids) {
  const out = {};
  for (const id of ids) out[id] = evaluate(game.round.hands[id]).score;
  return out;
}

function worstOf(game, ids) {
  const s = scoresFor(game, ids);
  const min = Math.min(...ids.map((id) => s[id]));
  return ids.filter((id) => s[id] === min);
}

function showdown(game, reason) {
  const r = game.round;
  const ids = activePlayers(game).map((p) => p.id);
  const evals = Object.fromEntries(ids.map((id) => [id, evaluate(r.hands[id])]));

  const royal = ids.filter((id) => evals[id].category === CATEGORY.ROYAL_FLUSH);
  if (royal.length) {
    log(game, `${nameOf(game, royal[0])} reveals a ROYAL FLUSH and wins the game!`);
    finishRound(game, { reason: 'royal', winnerIds: [royal[0]], deltas: {} });
    return endGame(game, [royal[0]]);
  }

  const best = Math.max(...ids.map((id) => evals[id].score));
  const bestIds = ids.filter((id) => evals[id].score === best);
  const worstIds = worstOf(game, ids);
  const deltas = {};
  let message;
  const k = r.knock;

  if (k) {
    const knocker = nameOf(game, k.playerId);
    const won = evals[k.playerId].score === best && (bestIds.length === 1 || !game.settings.knockTieLoses);
    if (won && k.blind) {
      for (const id of ids) if (id !== k.playerId) deltas[id] = 2;
      message = `${knocker}'s blind knock wins! Everyone else gets 2 tallies.`;
    } else if (won) {
      for (const id of worstIds) if (id !== k.playerId) deltas[id] = 1;
      message = `${knocker}'s knock holds up. ${listNames(game, Object.keys(deltas))} had the worst hand.`;
    } else {
      const n = failedKnockPenalty(game, k);
      if (n) deltas[k.playerId] = n;
      message = n
        ? `${knocker}'s ${k.blind ? 'blind ' : ''}knock fails${k.blind ? '' : ' with the worst hand'} (+${n}).`
        : `${knocker}'s knock fails, but they beat someone (no tally).`;
      const worstOthers = worstIds.filter((id) => id !== k.playerId);
      for (const id of worstOthers) deltas[id] = 1;
      if (worstOthers.length) message += ` ${listNames(game, worstOthers)} had the worst hand (+1).`;
    }
  } else {
    for (const id of worstIds) deltas[id] = 1;
    message = `Showdown! ${listNames(game, worstIds)} had the worst hand.`;
  }

  log(game, message);
  finishRound(game, { reason, winnerIds: bestIds, deltas, message });
}

/**
 * A failed blind knock always costs 2. A failed normal knock only counts
 * if the knocker has the worst hand (2 tallies); if their hand beats at
 * least one other hand they get nothing.
 */
function failedKnockPenalty(game, knock) {
  if (knock.blind) return 2;
  const ids = activePlayers(game).map((p) => p.id);
  const s = scoresFor(game, ids);
  const beatsSomeone = ids.some((id) => id !== knock.playerId && s[knock.playerId] > s[id]);
  return beatsSomeone ? 0 : 2;
}

function listNames(game, ids) {
  return ids.map((id) => nameOf(game, id)).join(' & ') || 'Nobody';
}

function finishRound(game, { reason, winnerIds, deltas, message }) {
  const r = game.round;
  r.phase = 'over';
  if (r.putDown) { // a round can't end mid-turn, but keep the hand whole just in case
    r.hands[game.players[r.turnIndex].id].push(r.putDown);
    r.putDown = null;
  }
  const knockedOut = [];
  for (const [id, n] of Object.entries(deltas)) {
    const p = getPlayer(game, id);
    p.tallies += n;
    if (!p.out && p.tallies >= game.settings.maxTallies) {
      p.out = true;
      knockedOut.push(id);
      log(game, `${p.name} has ${p.tallies} tallies and is OUT.`);
    }
  }
  r.result = { reason, winnerIds, deltas, message: message || '', knockedOut };

  if (game.phase === 'playing') {
    const left = activePlayers(game);
    if (left.length === 1) endGame(game, [left[0].id]);
    else if (left.length === 0) {
      const min = Math.min(...game.players.map((p) => p.tallies));
      endGame(game, game.players.filter((p) => p.tallies === min).map((p) => p.id));
    }
  }
}

function endGame(game, winnerIds) {
  game.phase = 'over';
  game.winners = winnerIds;
  log(game, `${listNames(game, winnerIds)} win${winnerIds.length === 1 ? 's' : ''} the game!`);
}

/** What a given player is allowed to see. */
export function viewFor(game, playerId) {
  const r = game.round;
  const reveal = r?.phase === 'over';
  const describe = (hand) => (hand && hand.length === HAND_SIZE ? evaluate(hand).description : null);
  return {
    phase: game.phase,
    settings: { ...game.settings },
    roundNumber: game.roundNumber,
    winners: game.winners,
    you: playerId,
    players: game.players.map((p, i) => {
      const hand = r?.hands[p.id];
      return {
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        tallies: p.tallies,
        out: p.out,
        isDealer: r ? i === game.dealerIndex : false,
        isTurn: r?.phase === 'play' && i === r.turnIndex,
        pickedUp: !!r?.pickedUp[p.id],
        cardCount: hand?.length ?? 0,
        hand: reveal && hand ? hand : null,
        handName: reveal ? describe(hand) : null,
      };
    }),
    round: r && {
      phase: r.phase,
      deckCount: r.deck.length,
      faceUp: r.faceUp,
      putDown: r.putDown,
      knock: r.knock && { playerId: r.knock.playerId, blind: r.knock.blind, remaining: r.knock.remaining },
      turnPlayerId: currentPlayerId(game),
      hand: r.hands[playerId] && (r.pickedUp[playerId] || reveal) ? r.hands[playerId] : null,
      handName: r.hands[playerId] && (r.pickedUp[playerId] || reveal) ? describe(r.hands[playerId]) : null,
      result: r.result,
    },
  };
}
