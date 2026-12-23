import test from 'node:test';
import assert from 'node:assert/strict';
import { applySupport } from '../public/support_core.js';
import { recordRoll, rollSummary, trackTargets } from '../public/roll_feedback.js';

test('only resolved dice are retained, in commit order even with clock skew', () => {
  const s = {};
  for (let r = 1; r <= 12; r++)
    recordRoll(s, { r, rate: 40, hit: true, at: 12345 - r, actionName: '応急手当て' }, { from: 'B' });
  for (const r of [0, 101, '洗脳']) recordRoll(s, { r });
  assert.deepEqual(
    s.rollHistory.map((e) => e.r),
    [3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  );
  assert.match(rollSummary(s.rollHistory.at(-1), 'A').text, /相手.*応急手当て.*出目 12.*40以下.*成功/);
});

test('shows each actual HP and SP change after clamping', () => {
  const a = { id: 'a', cardId: '甲', hp: 10, sp: 30 },
    b = { id: 'b', cardId: '乙', hp: 20, sp: 0 };
  const describe = trackTargets([a, b], (id) => id, a);
  a.hp = 20;
  b.sp = 10;
  assert.equal(describe(true), '自身・甲 HP+10（10→20） ／ 乙 SP+10（0→10）');
});

function heal(roll, id = 'b', overrides = {}) {
  const units = [
    { id: 'a', cardId: 'a', owner: 'A', hp: 10, sp: 20 },
    { id: 'b', cardId: 'b', owner: 'A', hp: 30, sp: 20, ...overrides },
  ];
  const s = {
    units,
    hands: { A: ['s002'], B: [] },
    mana: { A: { cur: 4, max: 4 }, B: { cur: 1, max: 1 } },
  };
  const cardDefs = {
    a: { name: '研修医', hp: 20, sp: 20 },
    b: { name: '守君', hp: 40, sp: 20 },
    s002: {
      kind: 'support',
      name: '救急処置',
      cost: 1,
      effect: { type: 'heal', target: 'ally', rate: 70, hp: 20 },
    },
  };
  return applySupport({
    s,
    cardDefs,
    seat: 'A',
    supportHandIndex: 0,
    supportCardId: 's002',
    targetUnitId: id,
    casterUnitId: 'a',
    rand: () => (roll - 0.5) / 100,
  });
}
test('support receipt uses the only die and effective recovery, not caster or requested amount', () => {
  const hit = heal(70);
  assert.equal(hit.ok, true, hit.reason);
  assert.equal(hit.lastSupportRoll.rate, 70);
  assert.deepEqual(
    hit.units.map((u) => u.hp),
    [10, 40],
  );
  assert.match(hit.lastSupportRoll.resultText, /守君 HP\+10（30→40）/);
  const miss = heal(71);
  assert.equal(miss.lastSupportRoll.r, 71);
  assert.equal(miss.lastSupportRoll.ok, false);
  assert.deepEqual(
    miss.units.map((u) => u.hp),
    [10, 30],
  );
});
test('lost, defeated and enemy selections cannot redirect an ally heal', () => {
  for (const ret of [heal(10, 'gone'), heal(10, 'b', { hp: 0 }), heal(10, 'b', { owner: 'B' })])
    assert.equal(ret.ok, false);
});
