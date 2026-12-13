// Run with: npm test (node --test). Documents how amounts are scaled for more / fewer people.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scaleAmount, amountFor } from './scale.js';
import { normalizeItemName } from './names.js';

test('scales the leading number and keeps the rest', () => {
  assert.equal(scaleAmount('500 g', 1.5), '750 g');
  assert.equal(scaleAmount('2 dl', 1.5), '3 dl');
  assert.equal(scaleAmount('250 g', 0.5), '125 g');
});

test('reads decimals with comma or dot, writes the asked separator', () => {
  assert.equal(scaleAmount('1,5 dl', 2), '3 dl');
  assert.equal(scaleAmount('1.5 dl', 2), '3 dl');
  assert.equal(scaleAmount('1 dl', 1.5), '1,5 dl');
  assert.equal(scaleAmount('1 dl', 1.5, { decimal: '.' }), '1.5 dl');
});

test('understands fractions', () => {
  assert.equal(scaleAmount('1/2 TL', 2), '1 TL');
  assert.equal(scaleAmount('1 1/2 EL', 2), '3 EL');
  assert.equal(scaleAmount('½ Zitrone', 2), '1 Zitrone');
  assert.equal(scaleAmount('1 TL', 0.25), '0,25 TL');
});

test('scales both ends of a range', () => {
  assert.equal(scaleAmount('2-3', 2), '4-6');
  assert.equal(scaleAmount('2–3 Zehen', 1.5), '3-5 Zehen');
});

test('pieces are rounded up to whole ones, measures to sensible steps', () => {
  assert.equal(scaleAmount('3 Eier', 0.5), '2 Eier');
  assert.equal(scaleAmount('½ Zitrone', 3), '2 Zitrone');
  assert.equal(scaleAmount('33 g', 1.5), '50 g');
});

test('text without a leading number stays unchanged', () => {
  assert.equal(scaleAmount('etwas', 2), 'etwas');
  assert.equal(scaleAmount('nach Belieben', 2), 'nach Belieben');
  assert.equal(scaleAmount('1 Prise', 2), '2 Prise');
  assert.equal(scaleAmount(null, 2), null);
});

test('factor 1 returns the input untouched', () => {
  assert.equal(scaleAmount(' 300  g', 1), ' 300  g');
});

test('amountFor prefers hand-typed amounts for 6 / 8 people', () => {
  const ing = { amount: '300 g', amount_6: '400 g', amount_8: null };
  assert.equal(amountFor(ing, 4), '300 g');
  assert.equal(amountFor(ing, 6), '400 g');
  assert.equal(amountFor(ing, 8), '600 g');
  assert.equal(amountFor({ ...ing, amount_6: '' }, 6), '450 g');
});

test('item names are normalized for photos', () => {
  assert.equal(normalizeItemName('  Deo   Roll-On '), 'deo roll-on');
  assert.equal(normalizeItemName('ÄPFEL'), 'äpfel');
});
