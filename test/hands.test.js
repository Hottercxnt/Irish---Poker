import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, CATEGORY } from '../src/hands.js';
import { parseCard } from '../src/cards.js';

const h = (s) => evaluate(s.split(' ').map(parseCard));

test('categories', () => {
  assert.equal(h('AS KS QS JS TS').category, CATEGORY.ROYAL_FLUSH);
  assert.equal(h('9S KS QS JS TS').category, CATEGORY.STRAIGHT_FLUSH);
  assert.equal(h('9S 9H 9D 9C TS').category, CATEGORY.FOUR);
  assert.equal(h('9S 9H 9D TC TS').category, CATEGORY.FULL_HOUSE);
  assert.equal(h('2S 7S 9S JS KS').category, CATEGORY.FLUSH);
  assert.equal(h('AS 2H 3D 4C 5S').category, CATEGORY.STRAIGHT);
  assert.equal(h('9S 9H 9D 2C TS').category, CATEGORY.THREE);
  assert.equal(h('9S 9H 2D 2C TS').category, CATEGORY.TWO_PAIR);
  assert.equal(h('9S 9H 3D 2C TS').category, CATEGORY.PAIR);
  assert.equal(h('9S 8H 3D 2C KS').category, CATEGORY.HIGH_CARD);
});

test('ordering', () => {
  assert.ok(h('AS AH 3D 2C 4S').score > h('KS KH QD JC 9S').score);
  assert.ok(h('AS AH 5D 2C 4S').score > h('AD AC 3D 2H 4C').score);
  assert.ok(h('6S 2H 3D 4C 5S').score > h('AS 2H 3D 4C 5D').score);
  assert.equal(h('AS AH 5D 2C 4S').score, h('AD AC 5H 2D 4H').score);
});
