import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { STARTERS, NAMES, privateStarter, useStarter } from '../public/starter_decks.js';
import { validDeckMap } from '../public/starter_practice.js';
import { inspectCpuDeck } from '../public/cpu_deck_guard.js';
import { STARTER_SUPPORT_CARD_MAP } from '../public/starter_support_cards.js';
const initial = JSON.parse(
  readFileSync(new URL('../public/user_store.js', import.meta.url), 'utf8')
    .split('const STARTER_CARD_IDS = ')[1]
    .split(';')[0]
    .replace(/,\s*\]/, ']'),
);
for (const starter of STARTERS)
  test(starter.title + ' uses initial cards only and cannot overwrite a preset', () => {
    const { deck } = starter;
    assert.equal(validDeckMap(deck), true);
    assert.equal(inspectCpuDeck(deck).ok, true);
    let supports = 0;
    for (const [id, count] of Object.entries(deck)) {
      assert.ok(initial.includes(id) && NAMES[id], id);
      if (STARTER_SUPPORT_CARD_MAP[id]) {
        supports += count;
        assert.equal(STARTER_SUPPORT_CARD_MAP[id].name, NAMES[id]);
      }
    }
    assert.equal(supports, 10);
    const selection = useStarter(starter);
    const copy = privateStarter(starter, 'p', 'user', 111);
    assert.equal(copy.visibility, 'private');
    assert.equal(copy.ownerUid, 'p');
    assert.equal(selection.deckTitle, starter.title);
    assert.equal(selection.exSupport, '');
    assert.deepEqual(copy.deck, selection.deck);
    delete selection.deck.normal_arm;
    copy.deck.normal_arm = 1;
    assert.equal(deck.normal_arm, 4);
    assert.throws(() => privateStarter(starter, '', 'user', 111));
  });
test('three distinct recipes match the proposed starters', () => {
  assert.deepEqual(
    STARTERS.map((x) => x.title),
    ['【スターター】脳死特攻', '【スターター】耐久テンプレ', '【スターター】定時退社大作戦'],
  );
  assert.deepEqual(
    STARTERS.map((x) => Object.keys(x.deck).join(',')),
    [
      'normal_arm,rare_arm,itou1,nabe_tate,kenkyuui,s003,s007,s012',
      'nabe_tate,itou1,mamoru_kun,kenkyuui,normal_arm,s002,s003,s007',
      'wind1,sennpuuki,normal_arm,nabe_tate,kenkyuui,s010,s011,s002',
    ],
  );
  for (const s of STARTERS) assert.deepEqual(Object.values(s.deck), [4, 4, 4, 4, 4, 4, 4, 2]);
});
