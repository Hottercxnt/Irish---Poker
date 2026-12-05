export const SUITS = ['S', 'H', 'D', 'C'];
export const RANK_CHARS = { 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: 'T', 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };

export function makeCard(rank, suit) {
  return { id: RANK_CHARS[rank] + suit, rank, suit };
}

/** Parse "AS", "TH", "10D" style ids (handy for tests). */
export function parseCard(id) {
  const suit = id.slice(-1);
  const r = id.slice(0, -1);
  const rank = r === '10' ? 10 : Number(Object.keys(RANK_CHARS).find((k) => RANK_CHARS[k] === r));
  if (!rank || !SUITS.includes(suit)) throw new Error(`Bad card id ${id}`);
  return makeCard(rank, suit);
}

export function newDeck() {
  const deck = [];
  for (const suit of SUITS) for (let rank = 2; rank <= 14; rank++) deck.push(makeCard(rank, suit));
  return deck;
}

export function shuffle(cards, rng = Math.random) {
  const a = cards.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
