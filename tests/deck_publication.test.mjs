import { test } from 'node:test';
import assert from 'node:assert/strict';
import { titleKey, catalogue, publicationSlot, deckRecord } from '../public/deck_publication.js';

const row = (id, title, ownerUid = 'alice', overrides = {}) => ({
  id,
  data: { ownerUid, title, visibility: 'public', deck: { a: 1 }, ...overrides },
});
test('normalize names consistently, also for different owners and copies', () => {
  for (const title of [' DｅｃＫ　１ ', 'deck1', 'DeCK 1', 'D\u200bECK１']) {
    assert.equal(titleKey(title), 'deck1');
    assert.throws(() => publicationSlot([row('a', 'Deck 1', 'bob')], 'alice', 'b', title), /同じ名前/);
  }
  assert.equal(titleKey('ｶﾞｰﾄﾞ'), titleKey('ガード'));
  assert.throws(() => publicationSlot([], 'alice', 'a', '\u200b　'), /名前/);
});
test('old records still count beyond the old 80 row listing limit', () => {
  const rows = Array.from({ length: 123 }, (_, i) => row('d' + i, 'name' + i, 'u' + i));
  assert.throws(() => publicationSlot(rows, 'alice', 'new', 'NAME122'), /同じ名前/);
});
test('calculate quota from actual public decks only and allow overwriting the same id', () => {
  const rows = [
    row('a', 'A'),
    row('b', 'B'),
    row('c', 'C', 'alice', { publicationSlot: 1 }),
    row('d', 'D', 'bob'),
    row('e', 'E', 'alice', { visibility: 'private' }),
    row('f', 'F', 'alice', { visibility: 'unlisted' }),
  ];
  assert.throws(() => publicationSlot(rows, 'alice', 'new', 'D2'), /3件/);
  assert.equal(publicationSlot(rows, 'alice', 'a', 'A'), 2);
  assert.equal(publicationSlot(rows, 'alice', 'c', 'E', 1), 1);
  assert.equal(publicationSlot(rows, 'alice', 'a', 'F'), 2);
  assert.throws(() => publicationSlot(rows, 'alice', 'a', 'B'), /同じ名前/);
  assert.equal(deckRecord({ publicationClaim: 'a', ownerUid: 'alice' }), false);
  assert.equal(deckRecord(row('g', 'G', 'alice', { type: 'operation_gift' }).data), false);
});
test('legacy catalogue is deterministic without mutating ownership or visibility', () => {
  const rows = [
    row('y', 'a', 'bob', { createdAt: 5 }),
    row('a', 'Ａ', 'alice', { createdAt: 1 }),
    row('b', 'B', 'alice', { createdAt: 2 }),
    row('c', 'C', 'alice', { createdAt: 3 }),
    row('d', 'D', 'alice', { createdAt: 4 }),
    row('z', 'E', 'bob', { visibility: 'private' }),
  ];
  const original = structuredClone(rows);
  for (const input of [rows, rows.slice().reverse()])
    assert.deepEqual(
      catalogue(input).map((r) => r.id),
      ['a', 'b', 'c'],
    );
  assert.deepEqual(rows, original);
});
