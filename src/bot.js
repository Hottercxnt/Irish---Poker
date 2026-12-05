import { evaluate, CATEGORY, CATEGORY_STEP } from './hands.js';
import { activePlayers, currentPlayerId } from './game.js';

/** Hand strength plus a small bonus for flush / straight draws. */
export function handValue(cards) {
  let value = evaluate(cards).score;
  const suitCounts = {};
  for (const c of cards) suitCounts[c.suit] = (suitCounts[c.suit] || 0) + 1;
  if (Math.max(...Object.values(suitCounts)) === 4) value += 0.3 * CATEGORY_STEP;
  const ranks = [...new Set(cards.map((c) => c.rank))];
  if (ranks.includes(14)) ranks.push(1);
  ranks.sort((a, b) => a - b);
  for (let i = 0; i + 3 < ranks.length; i++) {
    if (ranks[i + 3] - ranks[i] <= 4) { value += 0.2 * CATEGORY_STEP; break; }
  }
  return value;
}

function bestDiscard(hand, forbiddenId) {
  let best = null;
  for (const card of hand) {
    if (card.id === forbiddenId) continue;
    const value = handValue(hand.filter((c) => c !== card));
    if (!best || value > best.value) best = { cardId: card.id, value };
  }
  return best;
}

/** Decide a computer player's next action, or null if it has nothing to do. */
export function botAction(game, playerId) {
  const r = game.round;
  if (game.phase !== 'playing' || !r || r.phase === 'over') return null;
  if (!(playerId in r.hands)) return null; // not dealt in (out of the game)
  if (r.phase === 'blind') return r.pickedUp[playerId] ? null : { type: 'pickUp' };
  if (currentPlayerId(game) !== playerId) return null;

  const hand = r.hands[playerId];
  if (r.drawn) {
    const forbidden = r.drawn.source === 'discard' ? r.drawn.cardId : null;
    return { type: 'discard', cardId: bestDiscard(hand, forbidden).cardId };
  }

  const ev = evaluate(hand);
  const fullLap = r.turnsTaken >= activePlayers(game).length;
  if (!r.knock && (ev.category >= CATEGORY.THREE || (ev.category === CATEGORY.TWO_PAIR && fullLap))) {
    return { type: 'knock' };
  }

  const top = r.discard.at(-1);
  if (top) {
    const withTop = bestDiscard([...hand, top], top.id);
    if (withTop.value > handValue(hand)) return { type: 'draw', source: 'discard' };
  }
  return { type: 'draw', source: 'deck' };
}
