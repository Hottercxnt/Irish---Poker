import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, addPlayer, startGame, act, viewFor, GameError } from '../src/game.js';
import { parseCard } from '../src/cards.js';
import { botAction } from '../src/bot.js';

const cards = (s) => s.split(' ').map(parseCard);
const card = (s) => parseCard(s);

function setup(n = 3, settings = {}) {
  const game = createGame(settings);
  for (let i = 0; i < n; i++) addPlayer(game, { id: `p${i}`, name: `P${i}` });
  startGame(game, () => 0); // dealer = p0, p1 goes first
  return game;
}
const pickUpAll = (g) => g.players.forEach((p) => act(g, p.id, { type: 'pickUp' }));
const rig = (g, hands) => { for (const [id, s] of Object.entries(hands)) g.round.hands[id] = cards(s); };
/** Put a card down, then pick up from 'deck' or 'faceUp'. */
const turn = (g, id, cardId, source) => {
  act(g, id, { type: 'discard', cardId });
  act(g, id, { type: 'draw', source });
};

test('put a card down first, then pick up; turns go clockwise from left of dealer', () => {
  const g = setup();
  assert.ok(g.round.faceUp);
  pickUpAll(g);
  assert.equal(g.players[g.round.turnIndex].id, 'p1');
  assert.throws(() => act(g, 'p1', { type: 'draw', source: 'deck' }), /Put a card down first/);
  const flipped = g.round.faceUp;
  const mine = g.round.hands.p1[0];
  act(g, 'p1', { type: 'discard', cardId: mine.id });
  assert.equal(g.round.hands.p1.length, 4);
  assert.throws(() => act(g, 'p1', { type: 'knock' }), GameError);
  act(g, 'p1', { type: 'draw', source: 'faceUp' });
  assert.ok(g.round.hands.p1.some((c) => c.id === flipped.id));
  assert.equal(g.round.faceUp.id, mine.id, "next player is offered the card p1 put down");
  assert.equal(g.players[g.round.turnIndex].id, 'p2');
  assert.throws(() => act(g, 'p1', { type: 'discard', cardId: g.round.hands.p1[0].id }), GameError);
});

test('drawing from the deck buries the face-up card nobody took', () => {
  const g = setup();
  pickUpAll(g);
  const flipped = g.round.faceUp;
  const mine = g.round.hands.p1[0];
  turn(g, 'p1', mine.id, 'deck');
  assert.equal(g.round.faceUp.id, mine.id);
  assert.deepEqual(g.round.dead, [flipped]);
  assert.equal(g.round.hands.p1.length, 5);
});

test('cannot see other hands or own hand before picking up', () => {
  const g = setup();
  const v = viewFor(g, 'p1');
  assert.equal(v.round.hand, null);
  assert.ok(v.players.every((p) => p.hand === null));
  assert.equal(v.log, undefined);
});

test('successful knock: worst hand gets 1 tally', () => {
  const g = setup();
  pickUpAll(g);
  rig(g, { p0: '2S 4H 7D 9C JS', p1: 'AS AH KD KC 3S', p2: '3D 3H 8D 9D QC' });
  g.round.faceUp = card('2D');
  act(g, 'p1', { type: 'knock' });
  turn(g, 'p2', 'QC', 'faceUp'); // takes 2D
  turn(g, 'p0', '2S', 'faceUp'); // takes QC
  assert.equal(g.round.phase, 'over');
  assert.deepEqual(g.round.result.deltas, { p0: 1 });
});

test('failed knock with the worst hand: knocker gets 2 tallies', () => {
  const g = setup();
  pickUpAll(g);
  rig(g, { p0: '5S 5H 7D 9C JS', p1: '2C 4D 6H 8S TC', p2: '3D 3H 3C 9D QC' });
  g.round.faceUp = card('2D');
  act(g, 'p1', { type: 'knock' });
  turn(g, 'p2', 'QC', 'faceUp');
  turn(g, 'p0', 'JS', 'faceUp');
  assert.deepEqual(g.round.result.deltas, { p1: 2 });
  assert.equal(g.players[1].tallies, 2);
});

test('failed knock that still beats someone costs the knocker nothing', () => {
  const g = setup();
  pickUpAll(g);
  // p1 knocks with a pair of aces; p2 has trips (best), p0 has nothing (worst)
  rig(g, { p0: '2S 4H 7D 9C JS', p1: 'AS AH KD 4C 3S', p2: '3D 3H 3C 9D QC' });
  g.round.faceUp = card('2D');
  act(g, 'p1', { type: 'knock' });
  turn(g, 'p2', 'QC', 'faceUp');
  turn(g, 'p0', 'JS', 'faceUp');
  assert.deepEqual(g.round.result.deltas, { p0: 1 });
});

test('blind knock order and results', () => {
  for (const [knockerHand, expected] of [
    ['AS AH AD KC KS', { p0: 2, p2: 2 }],
    ['2S 4H 7D 9C JS', { p1: 2 }],
  ]) {
    const g = setup();
    rig(g, { p0: '3S 5H 8D TC QS', p1: knockerHand, p2: '3D 3H 6C 9D QC' });
    g.round.faceUp = card('2D');
    act(g, 'p1', { type: 'blindKnock' });
    assert.throws(() => act(g, 'p0', { type: 'blindKnock' }), GameError);
    assert.equal(g.round.phase, 'play');
    assert.equal(g.players[g.round.turnIndex].id, 'p2');
    turn(g, 'p2', 'QC', 'faceUp');
    turn(g, 'p0', 'QS', 'faceUp');
    assert.deepEqual(g.round.result.deltas, expected);
  }
});

test('four of a kind after a knock: everyone else gets 1, no extra knock penalty', () => {
  const g = setup();
  pickUpAll(g);
  rig(g, { p0: '2S 4H 7D 9C JS', p1: 'AS AH KD 4C 3S', p2: '9S 9H 9D KC 3D' });
  g.round.faceUp = card('2D');
  act(g, 'p1', { type: 'knock' });
  g.round.faceUp = card('9C');
  turn(g, 'p2', '3D', 'faceUp');
  assert.equal(g.round.result.reason, 'quads');
  assert.deepEqual(g.round.result.deltas, { p0: 1, p1: 1 });
});

test('four of a kind wins the round instantly', () => {
  const g = setup();
  pickUpAll(g);
  rig(g, { p0: '2S 4H 7D 9C JS', p1: '9S 9H 9D KC 3S', p2: '3D 3H 6C TD QC' });
  g.round.faceUp = card('9C');
  turn(g, 'p1', '3S', 'faceUp');
  assert.equal(g.round.result.reason, 'quads');
  assert.deepEqual(g.round.result.deltas, { p0: 1, p2: 1 });
});

test('royal flush wins the game instantly', () => {
  const g = setup();
  pickUpAll(g);
  rig(g, { p1: 'AS KS QS JS 3D' });
  g.round.faceUp = card('TS');
  turn(g, 'p1', '3D', 'faceUp');
  assert.equal(g.phase, 'over');
  assert.deepEqual(g.winners, ['p1']);
});

test('deck running out forces a showdown', () => {
  const g = setup(2);
  pickUpAll(g);
  g.round.deck = cards('2C');
  const p = g.players[g.round.turnIndex].id;
  turn(g, p, g.round.hands[p][0].id, 'deck');
  assert.equal(g.round.phase, 'over');
  assert.equal(g.round.result.reason, 'deck');
});

test('players are knocked out at the tally limit and the last one standing wins', () => {
  const g = setup(2, { maxTallies: 1 });
  pickUpAll(g);
  rig(g, { p0: '2S 4H 7D 9C JS', p1: '3D 3H 6C TD QC' });
  g.round.faceUp = card('5C');
  act(g, 'p1', { type: 'knock' });
  turn(g, 'p0', '2S', 'faceUp');
  assert.deepEqual(g.round.result.deltas, { p0: 1 });
  assert.equal(g.players[0].out, true);
  assert.equal(g.phase, 'over');
  assert.deepEqual(g.winners, ['p1']);
});

test('bots can play whole games to completion', () => {
  for (let seed = 1; seed <= 30; seed++) {
    let s = seed;
    const rng = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const g = createGame({ maxTallies: 3 });
    for (let i = 0; i < 4; i++) addPlayer(g, { id: `b${i}`, name: `B${i}`, isBot: true });
    startGame(g, rng);
    let steps = 0;
    while (g.phase === 'playing' && steps++ < 20000) {
      if (g.round.phase === 'over') { act(g, 'b0', { type: 'nextRound' }, rng); continue; }
      const mover = g.players.map((p) => [p.id, botAction(g, p.id)]).find(([, a]) => a);
      assert.ok(mover, 'some bot must be able to act');
      act(g, mover[0], mover[1], rng);
    }
    assert.equal(g.phase, 'over');
  }
});
