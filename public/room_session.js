// One transaction owns room capacity and participant creation. No auth tokens are stored.
export const ROOM_SESSION_VERSION = '20261222_v140';
export function validRoomCode(value) {
  return typeof value === 'string' && /^\d{4}$/.test(value) && value !== '0000';
}
export function validPlayerId(value) {
  return (
    typeof value === 'string' &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(value) &&
    !['cpu', '__proto__', 'constructor', 'prototype'].includes(value)
  );
}
export function roomExpiry(data) {
  const value = data?.expiresAt;
  return value?.toMillis?.() ?? (Number.isFinite(value?.seconds) ? value.seconds * 1000 : 0);
}
export function createRoomService(api) {
  const { db, doc, collection, getDocs, runTransaction, serverTimestamp, Timestamp } = api;
  const roomRef = (code) => doc(db, 'rooms', code),
    memberRef = (code, id) => doc(db, 'rooms', code, 'players', id),
    matchRef = (code) => doc(db, 'rooms', code, 'game', 'match');
  const expires = () => Timestamp.fromMillis(Date.now() + 30 * 60000);
  async function enter({
    code,
    uid,
    playerId,
    profile = {},
    mode = 'join',
    field = 'grass',
    gameMode = 'default',
  }) {
    if (
      !validRoomCode(code) ||
      !uid ||
      !validPlayerId(playerId) ||
      !['join', 'create', 'solo'].includes(mode)
    )
      throw Error('参加情報を確認できません。対戦準備から入り直してください。');
    const creating = mode === 'create' || mode === 'solo';
    const legacy = (await getDocs(collection(db, 'rooms', code, 'players'))).docs.map((d) => ({
      ...d.data(),
      id: d.id,
    }));
    return runTransaction(db, async (tx) => {
      const room = await tx.get(roomRef(code)),
        match = await tx.get(matchRef(code));
      const priorState = creating ? await tx.get(doc(db, 'rooms', code, 'game', 'state')) : null;
      if (creating && (room.exists() || match.exists() || priorState?.exists() || legacy.length))
        throw Object.assign(Error('ルーム番号が重複しました。もう一度開始してください。'), {
          code: 'room-collision',
        });
      if (!creating && !room.exists()) throw Error('ルームが見つかりません。番号を確認してください。');
      const data = room.data() || {};
      const members = Array.isArray(data.memberIds) ? data.memberIds : legacy.map((p) => p.id);
      const owners =
        data.memberOwners || Object.fromEntries(legacy.filter((p) => p.uid).map((p) => [p.id, p.uid]));
      const previous = members.find((id) => id !== 'cpu' && owners[id] === uid);
      const id = previous || playerId;
      if (!validPlayerId(id) || (Object.hasOwn(owners, id) && owners[id] !== uid))
        throw Error('参加情報の所有者を確認できません。');
      if (!creating && data.status === 'closed')
        throw Error('このルームは終了しています。新しいルームを作成してください。');
      const member = await tx.get(memberRef(code, id));
      const own = member.exists() && member.data()?.uid === uid && members.includes(id);
      if (member.exists() && !own)
        throw Error('この参加情報は使用できません。対戦準備から入り直してください。');
      if (!creating) {
        if (match.exists() && own && ![match.data()?.seatA, match.data()?.seatB].includes(id))
          throw Error('この対戦の参加者を確認できません。');
        if (!own && roomExpiry(data) && roomExpiry(data) <= Date.now())
          throw Error('このルームの有効期限が切れています。');
        if (!own && (data.solo === true || data.mode === 'solo'))
          throw Error('ソロ用ルームには参加できません。');
        if (!own && (match.exists() || data.status === 'playing'))
          throw Error('このルームは既に対戦を開始しています。');
        if (!own && !members.includes(id) && members.length >= 2)
          throw Error('このルームは満員です（2人参加済み）。');
      }
      const next = [...new Set([...members, id, ...(mode === 'solo' ? ['cpu'] : [])])];
      if (next.length > 2) throw Error('このルームは満員です（2人参加済み）。');
      const nextOwners = { ...owners, [id]: uid, ...(mode === 'solo' ? { cpu: uid } : {}) };
      const patch = {
        memberIds: next,
        memberOwners: nextOwners,
        lastActiveAt: serverTimestamp(),
        expiresAt: expires(),
      };
      if (creating)
        tx.set(roomRef(code), {
          ...patch,
          status: 'waiting',
          ownerUid: uid,
          createdAt: serverTimestamp(),
          desiredField: field,
          fieldId: field,
          field: { id: field },
          mode: mode === 'solo' ? 'solo' : 'versus',
          solo: mode === 'solo',
          ...(gameMode === 'invasion' ? { gameMode: 'invasion' } : {}),
        });
      else if (!own) tx.update(roomRef(code), patch);
      // Re-entry preserves the match's chosen deck and READY state.
      if (!own)
        tx.set(memberRef(code, id), {
          ...profile,
          uid,
          ready: false,
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      if (mode === 'solo')
        tx.set(memberRef(code, 'cpu'), {
          name: 'CPU',
          isCpu: true,
          uid,
          deck: profile.deck || {},
          exSupport: '',
          ready: true,
          desiredField: field,
          updatedAt: serverTimestamp(),
        });
      return {
        room: code,
        player: id,
        field: creating ? field : match.data()?.field || data.fieldId || data.desiredField || field,
        solo: creating ? mode === 'solo' : data.solo === true || data.mode === 'solo',
        started: match.exists(),
        gameMode:
          (creating ? gameMode : match.data()?.gameMode || data.gameMode) === 'invasion'
            ? 'invasion'
            : 'default',
      };
    });
  }
  // A READY or field change can race with a host leaving or with match creation.
  // Read membership and match in the same transaction and never recreate a deleted seat.
  async function changeSeat({ code, playerId, uid, field, ready, cpuStyle }) {
    if (!validRoomCode(code) || !validPlayerId(playerId) || !uid)
      throw Error('参加情報を確認してください。');
    return runTransaction(db, async (tx) => {
      const [room, match, member] = await Promise.all([
        tx.get(roomRef(code)),
        tx.get(matchRef(code)),
        tx.get(memberRef(code, playerId)),
      ]);
      const data = room.data(),
        me = member.data();
      if (!room.exists() || data.status === 'closed') throw Error('ルームが終了しています。');
      if (match.exists() || data.status === 'playing') throw Error('対戦は開始済みです。');
      if (
        !member.exists() ||
        me.uid !== uid ||
        (Array.isArray(data.memberIds) && !data.memberIds.includes(playerId)) ||
        (data.memberOwners && data.memberOwners[playerId] !== uid)
      )
        throw Error('参加情報を確認できません。');
      const patch = { updatedAt: serverTimestamp() };
      if (typeof ready === 'boolean') patch.ready = ready;
      else if (['grass', 'danger', 'swamp'].includes(field)) {
        if (me.ready) throw Error('準備を解除してから変更してください。');
        patch.desiredField = field;
      } else throw Error('操作が正しくありません。');
      if (ready && cpuStyle) {
        const cpu = await tx.get(memberRef(code, 'cpu'));
        if (
          !(data.solo === true || data.mode === 'solo') ||
          !cpu.exists() ||
          !cpu.data().ready ||
          !['aggressive', 'balanced', 'defensive', 'infiltration'].includes(cpuStyle)
        )
          throw Error('CPUの準備を確認してください。');
        tx.update(memberRef(code, 'cpu'), { cpuStyle, updatedAt: serverTimestamp() });
      }
      tx.update(memberRef(code, playerId), patch);
    });
  }
  async function leave({ code, playerId, uid }) {
    if (!validRoomCode(code) || !validPlayerId(playerId) || !uid)
      throw Error('参加情報を確認してください。');
    return runTransaction(db, async (tx) => {
      const room = await tx.get(roomRef(code)),
        match = await tx.get(matchRef(code)),
        member = await tx.get(memberRef(code, playerId));
      if (!room.exists() || !member.exists()) return;
      if (member.data()?.uid !== uid) throw Error('本人の参加情報を確認できません。');
      if (match.exists() || room.data().status === 'playing')
        throw Error('対戦は開始済みです。対戦画面から再開してください。');
      const data = room.data() || {},
        ids = (data.memberIds || []).filter((id) => id !== playerId),
        owners = { ...data.memberOwners };
      delete owners[playerId];
      tx.delete(memberRef(code, playerId));
      tx.update(roomRef(code), {
        memberIds: ids,
        memberOwners: owners,
        status: data.status === 'closed' || data.ownerUid === uid || !ids.length ? 'closed' : 'waiting',
        lastActiveAt: serverTimestamp(),
      });
    });
  }
  return { enter, leave, changeSeat };
}
export const ACTIVE_MATCH_KEY = 'tcg_active_match_v122';
export function rememberMatch(session, storage) {
  try {
    if (!session?.uid || !validRoomCode(session.room) || !validPlayerId(session.player)) return;
    (storage ?? localStorage).setItem(
      ACTIVE_MATCH_KEY + ':' + session.uid,
      JSON.stringify({ ...session, at: Date.now() }),
    );
  } catch {}
}
export function readRememberedMatch(uid, storage) {
  try {
    const store = storage ?? localStorage;
    const s = JSON.parse(
      store.getItem(ACTIVE_MATCH_KEY + ':' + uid) || store.getItem(ACTIVE_MATCH_KEY) || 'null',
    );
    return uid && s?.uid === uid && validRoomCode(s.room) && validPlayerId(s.player) ? s : null;
  } catch {
    return null;
  }
}
export function forgetMatch(uid, storage, room) {
  if (!uid) return;
  for (const key of [ACTIVE_MATCH_KEY + ':' + uid, ACTIVE_MATCH_KEY]) {
    try {
      const store = storage ?? localStorage;
      const saved = JSON.parse(store.getItem(key) || 'null');
      if (saved?.uid === uid && (!room || saved.room === room)) store.removeItem(key);
    } catch {}
  }
}
