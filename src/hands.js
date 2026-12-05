export const CATEGORY_NAMES = [
  'High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight',
  'Flush', 'Full house', 'Four of a kind', 'Straight flush', 'Royal flush',
];
export const CATEGORY = {
  HIGH_CARD: 0, PAIR: 1, TWO_PAIR: 2, THREE: 3, STRAIGHT: 4,
  FLUSH: 5, FULL_HOUSE: 6, FOUR: 7, STRAIGHT_FLUSH: 8, ROYAL_FLUSH: 9,
};

const NAMES = { 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine', 10: 'Ten', 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace' };
const plural = (r) => (r === 6 ? 'Sixes' : NAMES[r] + 's');

/** Evaluate a 5-card poker hand. Higher `score` is better. */
export function evaluate(cards) {
  if (cards.length !== 5) throw new Error('evaluate needs exactly 5 cards');
  const ranks = cards.map((c) => c.rank).sort((a, b) => b - a);
  const flush = cards.every((c) => c.suit === cards[0].suit);
  const counts = new Map();
  for (const r of ranks) counts.set(r, (counts.get(r) || 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);

  let straightHigh = 0;
  if (counts.size === 5) {
    if (ranks[0] - ranks[4] === 4) straightHigh = ranks[0];
    else if (ranks.join() === '14,5,4,3,2') straightHigh = 5; // wheel
  }

  let category, tiebreak, description;
  const [g0, g1] = groups;
  if (straightHigh && flush) {
    category = straightHigh === 14 ? CATEGORY.ROYAL_FLUSH : CATEGORY.STRAIGHT_FLUSH;
    tiebreak = [straightHigh];
    description = category === CATEGORY.ROYAL_FLUSH ? 'Royal flush' : `Straight flush, ${NAMES[straightHigh]} high`;
  } else if (g0[1] === 4) {
    category = CATEGORY.FOUR; tiebreak = [g0[0], g1[0]];
    description = `Four ${plural(g0[0])}`;
  } else if (g0[1] === 3 && g1[1] === 2) {
    category = CATEGORY.FULL_HOUSE; tiebreak = [g0[0], g1[0]];
    description = `Full house, ${plural(g0[0])} over ${plural(g1[0])}`;
  } else if (flush) {
    category = CATEGORY.FLUSH; tiebreak = ranks;
    description = `Flush, ${NAMES[ranks[0]]} high`;
  } else if (straightHigh) {
    category = CATEGORY.STRAIGHT; tiebreak = [straightHigh];
    description = `Straight, ${NAMES[straightHigh]} high`;
  } else if (g0[1] === 3) {
    category = CATEGORY.THREE; tiebreak = groups.map((g) => g[0]);
    description = `Three ${plural(g0[0])}`;
  } else if (g0[1] === 2 && g1[1] === 2) {
    category = CATEGORY.TWO_PAIR; tiebreak = groups.map((g) => g[0]);
    description = `Two pair, ${plural(g0[0])} and ${plural(g1[0])}`;
  } else if (g0[1] === 2) {
    category = CATEGORY.PAIR; tiebreak = groups.map((g) => g[0]);
    description = `Pair of ${plural(g0[0])}`;
  } else {
    category = CATEGORY.HIGH_CARD; tiebreak = ranks;
    description = `${NAMES[ranks[0]]} high`;
  }

  let score = category;
  for (let i = 0; i < 5; i++) score = score * 15 + (tiebreak[i] || 0);
  return { category, name: CATEGORY_NAMES[category], description, score };
}

/** Size of one category step in `score` units. */
export const CATEGORY_STEP = 15 ** 5;
