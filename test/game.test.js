import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, addPlayer, startGame, act, viewFor, GameError } from '../src/game.js';
import { parseCard } from '../src/cards.js';
import { botAction } from '../src/bot.js';

const cards = (s) => s.split(' ').map(parseCard);

function setup(n = 3, settings = {}) {
  const game = createGame(settings);
  for (let i = 0; i < n; i++) addPlayer(game, { id: `p${i}`, name: `P${i}` });
  startGame(game, () => 0); // dealer = p0, p1 goes first
  return game;
}
const pickUpAll = (g) => g.players.forEach((p) => act(g, p.id, { type: 'pickUp' }));

test('first player is left of dealer and turns go clockwise', () => {
  const g = setup();
  assert.equal(g.round.discard.length, 1);
  pickUpAll(g);
  assert.equal(g.players[g.round.turnIndex].id, 'p1');
  act(g, 'p1', { type: 'draw', source: 'discard' });
  assert.throws(() => act(g, 'p1', { type: 'discard', cardId: g.round.drawn.cardId }), GameError);
  act(g, 'p1', { type: 'discard', cardId: g.round.hands.p1[0].id });
  assert.equal(g.players[g.round.turnIndex].id, 'p2');
  assert.throws(() => act(g, 'p1', { type: 'draw', source: 'deck' }), GameError);
});

test('cannot see other hands or own hand before picking up', () => {
  const g = setup();
  const v = viewFor(g, 'p1');
  assert.equal(v.round.hand, null);
  assert.ok(v.players.every((p) => p.hand === null));
});

function rig(g, hands) {
  for (const [id, s] of Object.entries(hands)) g.round.hands[id] = cards(s);
}

test('successful knock: worst hand gets 1 tally', () => {
  const g = setup();
  pickUpAll(g);
  rig(g, { p0: '2S 4H 7D 9C JS', p1: 'AS AH KD KC 3S', p2: '3D 3H 8D 9D QC' });
  g.round.discard = cards('2D');
  act(g, 'p1', { type: 'knock' });
  act(g, 'p2', { type: 'draw', source: 'discard' }); // 2D
  act(g, 'p2', { type: 'discard', cardId: 'QC' });
  act(g, 'p0', { type: 'draw', source: 'discard' }); // QC
  act(g, 'p0', { type: 'discard', cardId: '2S' });
  assert.equal(g.round.phase, 'over');
  assert.deepEqual(g.round.result.deltas, { p0: 1 });
});

test('failed knock: knocker gets 2 tallies', () => {
  const g = setup();
  pickUpAll(g);
  rig(g, { p0: '2S 4H 7D 9C JS', p1: 'AS AH KD 4C 3S', p2: '3D 3H 3C 9D QC' });
  g.round.discard = cards('2D');
  act(g, 'p1', { type: 'knock' });
  act(g, 'p2', { type: 'draw', source: 'deck' });
  act(g, 'p2', { type: 'discard', cardId: g.round.drawn.cardId });
  act(g, 'p0', { type: 'draw', source: 'deck' });
  act(g, 'p0', { type: 'discard', cardId: g.round.drawn.cardId });
  assert.deepEqual(g.round.result.deltas, { p1: 2 });
  assert.equal(g.players[1].tallies, 2);
});

test('blind knock order and results', () => {
  for (const [knockerHand, expected] of [
    ['AS AH AD KC KS', { p0: 2, p2: 2 }],
    ['2S 4H 7D 9C JS', { p1: 2 }],
  ]) {
    const g = setup();
    rig(g, { p0: '3S 5H 8D TC QS', p1: knockerHand, p2: '3D 3H 6C 9D QC' });
    g.round.deck.push(...cards('2C 2H'));
    act(g, 'p1', { type: 'blindKnock' });
    assert.equal(g.round.phase, 'play');
    assert.equal(g.players[g.round.turnIndex].id, 'p2');
    act(g, 'p2', { type: 'draw', source: 'deck' });
    act(g, 'p2', { type: 'discard', cardId: '2H' });
    act(g, 'p0', { type: 'draw', source: 'deck' });
    act(g, 'p0', { type: 'discard', cardId: '2C' });
    assert.deepEqual(g.round.result.deltas, expected);
  }
});

test('four of a kind wins the round instantly', () => {
  const g = setup();
  pickUpAll(g);
  rig(g, { p0: '2S 4H 7D 9C JS', p1: '9S 9H 9D KC 3S', p2: '3D 3H 6C TD QC' });
  g.round.discard = cards('9C');
  act(g, 'p1', { type: 'draw', source: 'discard' });
  act(g, 'p1', { type: 'discard', cardId: '3S' });
  assert.equal(g.round.result.reason, 'quads');
  assert.deepEqual(g.round.result.deltas, { p0: 1 });
});

test('royal flush wins the game instantly', () => {
  const g = setup();
  pickUpAll(g);
  rig(g, { p1: 'AS KS QS JS 3D' });
  g.round.discard = cards('TS');
  act(g, 'p1', { type: 'draw', source: 'discard' });
  act(g, 'p1', { type: 'discard', cardId: '3D' });
  assert.equal(g.phase, 'over');
  assert.deepEqual(g.winners, ['p1']);
});

test('deck running out forces a showdown', () => {
  const g = setup(2);
  pickUpAll(g);
  g.round.deck = cards('2C');
  const p = g.players[g.round.turnIndex].id;
  act(g, p, { type: 'draw', source: 'deck' });
  act(g, p, { type: 'discard', cardId: '2C' });
  assert.equal(g.round.phase, 'over');
  assert.equal(g.round.result.reason, 'deck');
});

test('players are knocked out at the tally limit and the last one standing wins', () => {
  const g = setup(2, { maxTallies: 1 });
  pickUpAll(g);
  rig(g, { p0: '2S 4H 7D 9C JS', p1: '3D 3H 6C TD QC' });
  g.round.discard = cards('2D');
  g.round.deck.push(...cards('5C'));
  act(g, 'p1', { type: 'knock' });
  act(g, 'p0', { type: 'draw', source: 'deck' });
  act(g, 'p0', { type: 'discard', cardId: '5C' });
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
    assert.ok(g.winners.length >= 1);
  }
});
