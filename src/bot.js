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

/** Rough worth of the 4 cards kept while waiting for an unknown card. */
function keepValue(cards) {
  const counts = {};
  const suits = {};
  for (const c of cards) {
    counts[c.rank] = (counts[c.rank] || 0) + 1;
    suits[c.suit] = (suits[c.suit] || 0) + 1;
  }
  let v = 0;
  for (const [rank, n] of Object.entries(counts)) v += n * n * 100 + n * Number(rank);
  if (Math.max(...Object.values(suits)) === 4) v += 260;
  const ranks = [...new Set(cards.map((c) => c.rank))];
  if (ranks.length === 4) {
    if (ranks.includes(14)) ranks.push(1);
    ranks.sort((a, b) => a - b);
    for (let i = 0; i + 3 < ranks.length; i++) if (ranks[i + 3] - ranks[i] <= 4) { v += 200; break; }
  }
  return v;
}

/** If taking the face-up card improves the hand, which card should go for it? */
function faceUpPlan(hand, faceUp) {
  if (!faceUp) return null;
  let best = null;
  for (const card of hand) {
    const value = handValue([...hand.filter((c) => c !== card), faceUp]);
    if (!best || value > best.value) best = { cardId: card.id, value };
  }
  return best.value > handValue(hand) ? best : null;
}

/** Decide a computer player's next action, or null if it has nothing to do. */
export function botAction(game, playerId) {
  const r = game.round;
  if (game.phase !== 'playing' || !r || r.phase === 'over') return null;
  if (!(playerId in r.hands)) return null; // not dealt in (out of the game)
  if (r.phase === 'blind') return r.pickedUp[playerId] ? null : { type: 'pickUp' };
  if (currentPlayerId(game) !== playerId) return null;

  const hand = r.hands[playerId];
  if (r.putDown) {
    // Same plan as when the card was put down: take the face-up card if it was worth it.
    const plan = faceUpPlan([...hand, r.putDown], r.faceUp);
    return { type: 'draw', source: plan && plan.cardId === r.putDown.id ? 'faceUp' : 'deck' };
  }

  const ev = evaluate(hand);
  const fullLap = r.turnsTaken >= activePlayers(game).length;
  if (!r.knock && (ev.category >= CATEGORY.THREE || (ev.category === CATEGORY.TWO_PAIR && fullLap))) {
    return { type: 'knock' };
  }

  const plan = faceUpPlan(hand, r.faceUp);
  if (plan) return { type: 'discard', cardId: plan.cardId };
  let worst = null;
  for (const card of hand) {
    const value = keepValue(hand.filter((c) => c !== card));
    if (!worst || value > worst.value) worst = { cardId: card.id, value };
  }
  return { type: 'discard', cardId: worst.cardId };
}
