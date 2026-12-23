import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBattleConnection } from '../public/battle_connection.js';
import { resolveStoredResult } from '../public/match_result_validation.js';
import {
  validRoomCode,
  validPlayerId,
  readRememberedMatch,
  rememberMatch,
  forgetMatch,
} from '../public/room_session.js';
import {
  fenceAtViewCell,
  damageTarget,
  goalDistances,
  fenceBlocks,
  fenceEdges,
  scoreInvasion,
  validateFence,
} from '../public/invasion_rules.js';

test('stored results require the starting participant and a completed match', () => {
  const a = {
    uid: 'u',
    playerId: 'A1',
    player: { uid: 'u' },
    match: { seatA: 'A1', seatB: 'B1', participantUids: { A: 'u', B: 'v' } },
    state: { winner: 'B', turnSeq: 5, infil: { A: 1, B: 3 } },
  };
  assert.equal(resolveStoredResult(a).result, 'lose');
  assert.equal(resolveStoredResult({ ...a, state: {} }), null);
  assert.equal(resolveStoredResult({ ...a, uid: 'x', player: { uid: 'x' } }), null);
  assert.equal(
    resolveStoredResult({ ...a, playerId: 'cpu', match: { seatA: 'cpu', seatB: 'A1' } }),
    null,
  );
  a.state.gameMode = a.match.gameMode = 'invasion';
  assert.equal(resolveStoredResult(a).infil, 1);
  a.state.infil.B = 2;
  assert.equal(resolveStoredResult(a), null);
});
test('stale close cannot erase a newer remembered room, denied storage does not interrupt play', () => {
  const m = new Map(),
    store = { getItem: (k) => m.get(k), setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  rememberMatch({ uid: 'u', room: '4567', player: 'aa' }, store);
  forgetMatch('u', store, '1234');
  assert.equal(readRememberedMatch('u', store).room, '4567');
  forgetMatch('u', store, '4567');
  assert.equal(readRememberedMatch('u', store), null);
  const denied = new Proxy(
    {},
    {
      get() {
        throw Error('disabled');
      },
    },
  );
  rememberMatch({ uid: 'u', room: '4567', player: 'aa' }, denied);
  forgetMatch('u', denied);
  assert.equal(readRememberedMatch('u', denied), null);
  for (const id of ['', null, 'cpu', '/', '.', 'constructor', '__proto__'])
    assert.equal(validPlayerId(id), false);
  for (const code of ['0000', ' 1234', 1234, 'ABCD', '1/23']) assert.equal(validRoomCode(code), false);
});

function connection() {
  const node = () =>
    Object.assign(new EventTarget(), {
      style: {},
      append() {},
      prepend() {},
      setAttribute() {},
      remove() {},
    });
  const doc = Object.assign(node(), { hidden: false, body: node(), createElement: node });
  const win = Object.assign(node(), { navigator: { onLine: true } });
  const calls = [],
    received = [];
  const target = createBattleConnection({
    win,
    doc,
    onFresh: (s) => received.push(s.id),
    refresh: () => new Promise((resolve, reject) => calls.push({ resolve, reject })),
  });
  return { doc, win, calls, received, target };
}
const snap = (id, metadata = {}) => ({ id, metadata, exists: () => true });
test('newer listener result wins over slow refresh and late failures', async () => {
  const { calls, received, target } = connection();
  const once = target.reconnect(),
    twice = target.reconnect();
  await Promise.resolve();
  assert.equal(calls.length, 1);
  target.observe(snap(10));
  calls[0].resolve(snap(8));
  await Promise.all([once, twice]);
  const next = target.reconnect();
  await Promise.resolve();
  target.observe(snap(12));
  calls[1].reject(Error('lost'));
  await next;
  assert.deepEqual(received, [10, 12]);
  assert.equal(target.canAct(), true);
});
test('pending writes, background tabs, network changes and disposal lock the board', async () => {
  const { doc, win, calls, received, target } = connection();
  target.observe(snap(1, { hasPendingWrites: true }));
  assert.equal(target.canAct(), false);
  target.observe(snap(2, { fromCache: true }));
  assert.equal(target.canAct(), false);
  const slow = target.reconnect();
  await Promise.resolve();
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  await Promise.resolve();
  calls[0].resolve(snap(3));
  await slow;
  assert.equal(target.canAct(), false);
  calls[1].resolve(snap(4));
  await target.reconnect();
  assert.equal(target.canAct(), true);
  win.navigator.onLine = false;
  assert.equal(target.canAct(), false);
  target.dispose();
  target.observe(snap(5));
  win.dispatchEvent(new Event('online'));
  assert.deepEqual(received, [4]);
  assert.equal(target.canAct(), false);
});
test('all 128 placements for each view block exactly the intended two edges in both directions', () => {
  for (const seat of ['A', 'B'])
    for (const orientation of ['h', 'v'])
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++) {
          const f = fenceAtViewCell(x, seat === 'B' ? 8 - y : y, seat, orientation);
          const edges = fenceEdges(f);
          assert.equal(f.y, seat === 'B' ? 7 - y : y);
          assert.equal(edges.length, 2);
          const distances = goalDistances([f], seat);
          for (const [a, b] of edges) {
            assert.ok(fenceBlocks([f], a, b) && fenceBlocks([f], b, a));
            assert.ok(Number.isFinite(distances(a)) && Number.isFinite(distances(b)));
          }
          assert.equal(fenceBlocks([f], edges[0][0], edges[1][0]), false);
        }
});
test('cannot wall off a starting corner or an active unit', () => {
  const st = {
    gameMode: 'invasion',
    turnSeq: 2,
    fences: [{ x: 0, y: 7, orientation: 'h', owner: 'B', hp: 20 }],
    units: [],
  };
  // Adjacent perpendicular wall segments bound the corner without crossing.
  st.fences.push({ x: 1, y: 6, orientation: 'v', owner: 'B', hp: 20 });
  assert.match(validateFence(st, 'A', { x: 1, y: 7, orientation: 'v' }), /重な/);
  st.fences.pop();
  assert.match(validateFence(st, 'A', { x: 1, y: 7, orientation: 'v' }), /封鎖/);
  st.fences = [{ x: 0, y: 2, orientation: 'h', owner: 'A', hp: 20 }];
  st.units = [{ owner: 'A', hp: 10, x: 0, y: 3 }];
  // Enclose a 2×2 area against the left border.
  st.fences.push({ x: 0, y: 4, orientation: 'h', owner: 'B', hp: 20 });
  assert.match(validateFence(st, 'A', { x: 1, y: 3, orientation: 'v' }), /ユニット/);
});
test('ambiguous fence damage never spends mana on a different target', () => {
  const a = { x: 0, y: 1, orientation: 'h', hp: 10 },
    b = { ...a, y: 2 };
  const st = { fences: [a, b], units: [{ owner: 'A', hp: 10, x: 1, y: 2 }] };
  assert.ok(damageTarget(st, 'A', 1, 2).error);
  assert.equal(damageTarget(st, 'A', 1, 1).fence, a);
  assert.ok(damageTarget(st, 'B', 1, 1).error);
  st.units[0].panic = true;
  assert.ok(damageTarget(st, 'A', 1, 1).error);
});
test('scoring checks the board position, never a stale selected unit or an ended game', () => {
  const unit = { id: 'u', owner: 'A', x: 4, y: 1, hp: 20 };
  const st = { gameMode: 'invasion', units: [unit] };
  assert.equal(scoreInvasion(st, { ...unit, y: 0 }), false);
  unit.y = 0;
  st.winner = 'B';
  assert.equal(scoreInvasion(st, unit), false);
});
test('intro navigates to the local game and the release matches all entrypoints', () => {
  const read = (f) => readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');
  assert.doesNotMatch(read('match_intro.js'), /params\.get\("next"\)/);
  for (const page of ['deck','index','game'])
    assert.match(read(page + '.html'), /\.js\?v=20261224_v151/);
  for (const page of ['battle','play'])
    assert.match(read(page + '.html'), /\.js\?v=20261224_v150/);
  for (const page of ['match_intro', 'victory'])
    assert.match(read(page + '.html'), /\.js\?v=20261222_v140/);
});
