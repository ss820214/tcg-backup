export const normalizeGameMode = (v) => (v === 'invasion' ? 'invasion' : 'default');
export const boardDimensions = (mode) =>
  normalizeGameMode(mode) === 'invasion' ? { W: 9, H: 9 } : { W: 5, H: 7 };
export const goalRow = (owner, y, H = 9) => (owner === 'A' ? y === 0 : owner === 'B' && y === H - 1);

export function fenceEdges(f) {
  const { x, y, orientation } = f;
  if (orientation === 'h')
    return [x, x + 1].map((x) => [
      { x, y },
      { x, y: y + 1 },
    ]);
  if (orientation === 'v')
    return [y, y + 1].map((y) => [
      { x, y },
      { x: x + 1, y },
    ]);
  return [];
}
export function edgeKey(a, b) {
  return [a.x + ',' + a.y, b.x + ',' + b.y].sort().join('|');
}
export function fenceBlocks(fences, a, b) {
  if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) !== 1) return false;
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y);
  return (fences || []).some(
    (f) =>
      f.hp > 0 &&
      (a.x === b.x
        ? f.orientation === 'h' && f.y === y && (f.x === x || f.x + 1 === x)
        : f.orientation === 'v' && f.x === x && (f.y === y || f.y + 1 === y)),
  );
}
const inside = (p, W, H) =>
  Number.isInteger(p.x) && Number.isInteger(p.y) && p.x >= 0 && p.x < W && p.y >= 0 && p.y < H;

// One reverse breadth-first traversal per side covers every possible start and unit.
export function goalDistances(fences, owner, W = 9, H = 9) {
  const distance = Array(W * H).fill(Infinity),
    queue = [];
  const y = owner === 'A' ? 0 : H - 1;
  for (let x = 0; x < W; x++) {
    distance[y * W + x] = 0;
    queue.push({ x, y });
  }
  for (let i = 0; i < queue.length; i++) {
    const a = queue[i];
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const b = { x: a.x + dx, y: a.y + dy };
      if (!inside(b, W, H) || Number.isFinite(distance[b.y * W + b.x]) || fenceBlocks(fences, a, b))
        continue;
      distance[b.y * W + b.x] = distance[a.y * W + a.x] + 1;
      queue.push(b);
    }
  }
  return (p) => (inside(p, W, H) ? distance[p.y * W + p.x] : Infinity);
}
export function goalDistance(fences, start, owner, W = 9, H = 9) {
  return goalDistances(fences, owner, W, H)(start);
}
export function validateFence(st, owner, f) {
  if (st.gameMode !== 'invasion' || !['A', 'B'].includes(owner)) return 'モードが違います';
  const fences = st.fences || [];
  if (fences.filter((w) => w.owner === owner && w.hp > 0).length >= 3) return '柵は各プレイヤー3枚まで';
  if (st.fencePlacedTurn?.[owner] === st.turnSeq) return '柵は1ターンに1枚まで';
  if (!f || !inside(f, 8, 8) || !['h', 'v'].includes(f.orientation))
    return '盤内の2マス分の境界を選んでください';
  if (fenceEdges(f).some(([a, b]) => fenceBlocks(fences, a, b))) return '既存の柵と重なっています';
  if (fences.some((w) => w.hp > 0 && w.x === f.x && w.y === f.y && w.orientation !== f.orientation))
    return '柵を交差できません';
  const next = [...fences, { ...f, hp: 20 }];
  for (const side of ['A', 'B']) {
    const distance = goalDistances(next, side);
    const y = side === 'A' ? 8 : 0;
    for (let x = 0; x < 9; x++)
      if (!Number.isFinite(distance({ x, y }))) return '進軍ルートを完全に封鎖できません';
    for (const u of st.units || []) {
      if (u.owner === side && u.hp > 0 && !u.panic && !Number.isFinite(distance(u)))
        return 'ユニットの進軍ルートを完全に封鎖できません';
    }
  }
  return '';
}
export function fenceAtViewCell(x, y, seat, orientation) {
  return { owner: seat, x, y: seat === 'B' ? y - 1 : y, orientation, hp: 20 };
}
export function damageTarget(st, seat, x, y) {
  const touches = (f, p) => fenceEdges(f).some((edge) => edge.some((w) => w.x === p.x && w.y === p.y));
  const targets = (st.fences || []).filter(
    (f) =>
      f.hp > 0 &&
      touches(f, { x, y }) &&
      st.units.some((u) => u.owner === seat && u.hp > 0 && !u.panic && touches(f, u)),
  );
  if (targets.length > 1) return { error: '複数の柵があります。狙う柵の反対側のマスを選んでください。' };
  if (!targets.length) return { error: '味方ユニットが隣接する柵のマスを選んでください。' };
  return { fence: targets[0] };
}
export function scoreInvasion(st, unit) {
  if (st.gameMode !== 'invasion' || !unit?.id || st.winner) return false;
  const actual = (st.units || []).find((u) => u.id === unit.id);
  if (
    !actual ||
    !inside(actual, 9, 9) ||
    !(actual.hp > 0) ||
    actual.panic ||
    !goalRow(actual.owner, actual.y)
  )
    return false;
  st.infil = { A: 0, B: 0, ...st.infil };
  st.infil[actual.owner] = Math.min(3, Number(st.infil[actual.owner] || 0) + 1);
  st.units = st.units.filter((u) => u.id !== actual.id);
  return true;
}
export function invasionWinner(st) {
  return (st.infil?.A || 0) >= 3 ? 'A' : (st.infil?.B || 0) >= 3 ? 'B' : null;
}
