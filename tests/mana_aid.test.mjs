import test from 'node:test';
import assert from 'node:assert/strict';
import { AID_TRIAL, AID_CARDS } from '../public/mana_aid.js';
import { validDeckMap } from '../public/starter_practice.js';
import { mergeBattleCardDefinitions } from '../public/battle_card_catalog.js';
import {
  clearStatuses,
  consumeAid,
  getActionCostWithStatus,
  grantAid,
  isAssistAction,
} from '../public/game_state.js';

const caster = { id: 'caster', owner: 'A' };
const ally = () => ({ id: 'ally', owner: 'A', hp: 20, sp: 10, status: {} });
const cost = (u, n) => getActionCostWithStatus(u, { cost: n });

test('three playable examples in one valid temporary deck', () => {
  assert.ok(validDeckMap(AID_TRIAL.deck));
  const defs = mergeBattleCardDefinitions({}, {});
  assert.equal(Object.keys(AID_CARDS).length, 3);
  for (const id of Object.keys(AID_CARDS)) {
    assert.equal(AID_TRIAL.deck[id], 4);
    assert.equal(defs[id].name, AID_CARDS[id].name);
  }
  assert.ok(isAssistAction(defs.aid_sprout.actions[0]));
  assert.ok(isAssistAction(defs.aid_baton.actions[0]));
});
test('strongest discount wins, respects sludge, floors paid skills at one and leaves free skills free', () => {
  const u = ally();
  assert.ok(grantAid(caster, u, 1));
  assert.equal(cost(u, 3), 2);
  assert.ok(grantAid(caster, u, 2));
  assert.ok(!grantAid(caster, u, 1));
  assert.ok(!grantAid(caster, u, 2));
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((n) => cost(u, n)),
    [0, 1, 1, 1, 2],
  );
  u.status.sludge = { v: 1 };
  assert.equal(cost(u, 3), 2);
  consumeAid(u);
  assert.equal(cost(u, 3), 4);
  clearStatuses(u);
  assert.equal(cost(u, 3), 3);
});
test('aid cannot go to caster, enemies, incapacitated or blocked units', () => {
  for (const patch of [
    { id: 'caster' },
    { owner: 'B' },
    { hp: 0 },
    { sp: 0 },
    { panic: true },
    { fatigue: true },
    { status: { lostSoul: { v: 1 } } },
  ]) {
    const target = { ...ally(), ...patch };
    assert.equal(grantAid(caster, target, 2), false);
    assert.equal(cost(target, 3), 3);
  }
});
