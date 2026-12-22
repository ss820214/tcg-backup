// Used by both the result page and the history transaction. A player must
// still own the seat captured at match start, including on a solo board.
export function resolveStoredResult({ uid, playerId, match, state, player }) {
  if (!uid || !playerId || playerId === 'cpu' || player?.uid !== uid || !match || !state) return null;
  const { seatA, seatB, participantUids } = match;
  if (!seatA || !seatB || seatA === seatB) return null;
  const seat = seatA === playerId ? 'A' : seatB === playerId ? 'B' : null;
  if (!seat || (participantUids?.[seat] && participantUids[seat] !== uid)) return null;
  if (!['A', 'B'].includes(state.winner)) return null;
  if (match.gameMode === 'invasion' || state.gameMode === 'invasion') {
    if (state.gameMode !== 'invasion' || state.infil?.[state.winner] !== 3) return null;
  }
  return {
    seat,
    winner: state.winner,
    result: state.winner === seat ? 'win' : 'lose',
    turnSeq: state.turnSeq || 0,
    kills: state.kills?.[seat] || 0,
    infil: state.infil?.[seat] || 0,
  };
}
export function validateStoredMatchResult(input) {
  const stored = resolveStoredResult(input);
  return stored &&
    input.seat === stored.seat &&
    input.winner === stored.winner &&
    input.result === stored.result
    ? stored
    : null;
}
