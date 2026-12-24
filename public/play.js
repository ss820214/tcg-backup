import { AID_TRIAL, AID_CARDS } from './mana_aid.js';
import { ensureSignedIn, auth, db } from './auth.js?v=20260627_user1';
import {
  doc,
  collection,
  getDocFromServer,
  getDocs,
  setDoc,
  runTransaction,
  serverTimestamp,
  Timestamp,
} from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js';
import {
  createRoomService,
  rememberMatch,
  readRememberedMatch,
  forgetMatch,
  validRoomCode,
} from './room_session.js?v=20261222_v140';
import { PRACTICE_DECK, validDeckMap } from './starter_practice.js?v=20261222_v140';
import { createPicker } from './starter_picker.js';
import { useStarter } from './starter_decks.js';
import { normalizeGameMode } from './invasion_rules.js?v=2';

const $ = (id) => document.getElementById(id);
const KEY = 'tcg_deck_local_v20260202_30',
  TITLE = 'tcg_deck_title_v20260204',
  NAME = 'tcg_player_name_v20260202_30';
const FIELD = 'tcg_desired_field_v20260702',
  EX = 'tcg_ex_support_v20260202_30',
  BACKUP = 'tcg_draft_before_practice_v122';
const rooms = createRoomService({
  db,
  doc,
  collection,
  getDocs,
  runTransaction,
  serverTimestamp,
  Timestamp,
});
const query = new URLSearchParams(location.search);
const msg = (text) => {
  $('message').textContent = text;
};
const validField = (value) => (['grass', 'danger', 'swamp'].includes(value) ? value : 'grass');
const mode = () => normalizeGameMode(document.querySelector('input[name="gameMode"]:checked')?.value);
const codeDigits = (value) => value.normalize('NFKC').trim();
const read = (key, fallback = '') => {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
};
const save = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* An established seat is still usable. */
  }
};
let starter = query.get('assist') === '1' ? AID_TRIAL : null,
  practice = false,
  busy = false,
  lookup = 0;
let confirmation = query.get('deckSelected') === '1';
function currentDeck() {
  // A practice selection only exists on this page. Never write it over the editor or the cloud profile.
  if (starter) return useStarter(starter);
  if (practice) return { deck: { ...PRACTICE_DECK }, deckTitle: 'はじめての練習デッキ', exSupport: '' };
  let deck;
  try {
    deck = JSON.parse(read(KEY, '{}'));
  } catch {}
  if (!deck || Array.isArray(deck) || typeof deck !== 'object') deck = {};
  return { deck, deckTitle: read(TITLE, '編集中のデッキ'), exSupport: read(EX) };
}
function info() {
  const { deck, deckTitle } = currentDeck();
  const count = Object.values(deck).reduce((s, n) => s + (Number.isInteger(n) && n > 0 ? n : 0), 0);
  const valid = validDeckMap(deck);
  $('deckCount').textContent = count + ' / 30';
  $('deckTitle').textContent = deckTitle;
  $('deckStatus').dataset.valid = String(valid);
  const temporary = practice || !!starter;
  const trial = starter === AID_TRIAL;
  $('aidList').hidden = !trial;
  $('tryAid').hidden = trial;
  $('tryAid').disabled = busy;
  $('aidTip').hidden = !trial;
  $('create').hidden = trial;
  $('joinForm').hidden = trial;
  $('deckStatus').textContent = trial
    ? '未行動の味方の技を、このターン1回だけ軽くします。最低1マナ。重ねた場合は強い方が残ります。'
    : starter
      ? 'スターター選択中。' + (mode() === 'invasion' ? starter.invasion : starter.goal + '。')
      : practice
        ? '練習用の30枚です。編集中のデッキはそのまま残ります。'
        : valid
          ? '準備完了。このデッキで対戦できます。'
          : !count
            ? 'スターターを選ぶと、そのまま対戦できます。'
            : count < 30
              ? 'あと' + (30 - count) + '枚です。同じカードは4枚まで。'
              : '30枚、同じカードは4枚までに調整してください。';
  $('connection').hidden = navigator.onLine;
  $('openStarters').disabled = busy;
  $('practiceDeck').hidden = temporary;
  $('refreshDeck').hidden = !temporary;
  $('restoreDraft').hidden = temporary || !read(BACKUP);
  $('chosenDeckConfirm').hidden = !confirmation || temporary || !valid;
  for (const id of ['solo', 'create', 'join'])
    $(id).disabled = busy || !valid || !navigator.onLine || !$('chosenDeckConfirm').hidden;
  if (trial) $('create').disabled = $('join').disabled = true;
  $('resumeMatch').disabled = busy || !navigator.onLine;
  for (const el of document.querySelectorAll(
    'input,#refreshDeck,#practiceDeck,#restoreDraft,#confirmDeck',
  ))
    el.disabled = busy;
  $('chooseDeck').inert = busy;
  return valid;
}

$('playerName').value = read(NAME, 'player');
const openStarters = createPicker({
  mode,
  read,
  save,
  choose(s) {
    if (busy) return;
    starter = s;
    practice = false;
    info();
    msg('');
  },
});
$('openStarters').onclick = () => {
  if (!busy) openStarters(starter);
};
for (const card of Object.values(AID_CARDS)) {
  const row = document.createElement('article');
  const action = card.actions.find((a) => a.manaAid);
  const badge = document.createElement('b');
  badge.textContent = card.type;
  const title = document.createElement('strong');
  title.textContent = card.name;
  const meta = document.createElement('small');
  meta.textContent = '召喚 ' + card.cost + '　HP ' + card.hp + '　SP ' + card.sp;
  const skill = document.createElement('span');
  skill.textContent = action
    ? action.name + '　1マナ・' + action.rate + '%'
    : '灯りのおすそ分け　登場時・確定';
  const desc = document.createElement('p');
  desc.textContent = card.desc;
  row.append(badge, title, meta, skill, desc);
  $('aidList').append(row);
}
$('tryAid').onclick = () => {
  if (busy) return;
  practice = false;
  starter = AID_TRIAL;
  msg('');
  info();
  $('deckHeading').scrollIntoView({ block: 'start' });
};
$('practiceDeck').onclick = () => {
  starter = null;
  practice = true;
  info();
  msg('');
};
$('refreshDeck').onclick = () => {
  starter = null;
  practice = false;
  info();
  msg('');
};
$('restoreDraft').onclick = () => {
  if (busy || !confirm('旧版のバックアップで今の編集中デッキを置き換えますか？')) return;
  const previous = [KEY, TITLE, EX].map((k) => [k, read(k)]);
  try {
    const saved = JSON.parse(read(BACKUP));
    if (!saved?.deck || typeof saved.deck !== 'object' || Array.isArray(saved.deck)) throw Error();
    localStorage.setItem(KEY, JSON.stringify(saved.deck));
    localStorage.setItem(TITLE, saved.title || '');
    localStorage.setItem(EX, saved.exSupport || '');
    localStorage.removeItem(BACKUP);
    confirmation = false;
    info();
    msg('下書きを復元しました。');
  } catch {
    for (const [k, v] of previous) save(k, v);
    msg('復元できませんでした。バックアップは残っています。');
  }
};
$('confirmDeck').onclick = () => {
  confirmation = false;
  try {
    localStorage.removeItem('tcg_pending_cloud_deck_v20260822');
  } catch {}
  history.replaceState(null, '', location.pathname);
  info();
  $('solo').focus();
};
function updateMode() {
  $('modeHint').textContent =
    mode() === 'invasion'
      ? '通常移動で敵の最奥列へ。柵は2マナ、最大3枚。参加時は作成者の設定が優先されます。'
      : 'ルーム参加時は作成者のモードに合わせます。';
}
for (const input of document.querySelectorAll('input[name=gameMode]'))
  input.onchange = () => {
    updateMode();
    info();
  };
$('joinCode').value = codeDigits(query.get('code') || '');
$('joinCode').oninput = (event) => {
  if (!event.isComposing) event.target.value = codeDigits(event.target.value);
};

function go(session) {
  if (auth.currentUser?.uid !== session.uid)
    throw Error('アカウントが変わりました。再読み込みしてください。');
  rememberMatch(session);
  const url = new URL(session.started ? './game.html' : './battle.html', location.href);
  for (const key of ['room', 'player', 'field', 'gameMode']) url.searchParams.set(key, session[key]);
  if (session.solo) {
    url.searchParams.set('solo', '1');
    url.searchParams.set('mode', 'solo');
  }
  location.assign(url.href);
}
function newCode() {
  return String(1000 + Math.floor(Math.random() * 9000));
}
async function start(kind) {
  if (starter === AID_TRIAL && kind !== 'solo') return;
  if (busy || !info() || !navigator.onLine || !$('chosenDeckConfirm').hidden) return;
  let code = kind === 'join' ? codeDigits($('joinCode').value) : newCode();
  if (!validRoomCode(code)) {
    msg('0000以外の4桁の番号を入力してください。');
    $('joinCode').focus();
    return;
  }
  const name = $('playerName').value.trim().slice(0, 24) || 'player';
  const field = validField(read(FIELD));
  const profile = { name, ...currentDeck(), desiredField: field };
  const gameMode = mode(),
    playerId = crypto.randomUUID();
  busy = true;
  lookup++;
  info();
  msg('ルームを準備中…');
  try {
    const { uid } = await ensureSignedIn();
    save(NAME, name);
    let session;
    for (let attempt = 0; attempt < 24; attempt++) {
      try {
        session = await rooms.enter({ code, uid, playerId, profile, mode: kind, field, gameMode });
        break;
      } catch (error) {
        if (kind === 'join' || error.code !== 'room-collision' || attempt === 23) throw error;
        code = newCode();
      }
    }
    // Keep the seat recoverable even if a profile write stalls or navigation is interrupted.
    if (auth.currentUser?.uid !== uid) throw Error('アカウントが変わりました。再読み込みしてください。');
    session.uid = uid;
    rememberMatch(session);
    save(FIELD, session.field);
    const write = Promise.resolve()
      .then(() =>
        setDoc(
          doc(db, 'users', uid),
          { name, playerName: name, displayName: name, updatedAt: serverTimestamp() },
          { merge: true },
        ),
      )
      .catch((error) => console.warn('[play] profile save skipped', error?.code));
    await Promise.race([write, new Promise((resolve) => setTimeout(resolve, 900))]);
    go(session);
  } catch (error) {
    busy = false;
    info();
    msg(
      error?.code === 'permission-denied'
        ? '参加権限を確認できません。アカウントとルーム番号を確認してください。'
        : '開始できませんでした。' + (error?.message || '通信を確認してください。'),
    );
    void refreshResume();
  }
}
$('solo').onclick = () => start('solo');
$('create').onclick = () => start('create');
$('joinForm').onsubmit = (event) => {
  event.preventDefault();
  void start('join');
};

async function refreshResume() {
  const token = ++lookup;
  $('resumePanel').hidden = true;
  if (!navigator.onLine || busy) return;
  try {
    const { uid } = await ensureSignedIn();
    const saved = readRememberedMatch(uid);
    if (!saved || token !== lookup) return;
    const server = (...path) => getDocFromServer(doc(db, 'rooms', saved.room, ...path));
    const [r, p, m, s] = await Promise.all([
      server(),
      server('players', saved.player),
      server('game', 'match'),
      server('game', 'state'),
    ]);
    if (
      token !== lookup ||
      auth.currentUser?.uid !== uid ||
      readRememberedMatch(uid)?.room !== saved.room
    )
      return;
    const room = r.data(),
      match = m.data();
    if (
      !r.exists() ||
      room.status === 'closed' ||
      !p.exists() ||
      p.data().uid !== uid ||
      s.data()?.winner ||
      (m.exists() && ![match.seatA, match.seatB].includes(saved.player)) ||
      (Array.isArray(room.memberIds) && !room.memberIds.includes(saved.player))
    ) {
      forgetMatch(uid, undefined, saved.room);
      return;
    }
    const session = {
      ...saved,
      gameMode: normalizeGameMode(match?.gameMode || room.gameMode),
      started: m.exists(),
      field: validField(match?.field || room.fieldId || room.desiredField),
      solo: room.solo === true || room.mode === 'solo',
    };
    $('resumePanel').hidden = false;
    $('resumeLabel').textContent =
      'ルーム ' +
      saved.room +
      ' ／ ' +
      (session.gameMode === 'invasion' ? '侵略戦' : '通常戦') +
      (m.exists() ? '・対戦中' : '・待機中');
    $('resumeMatch').onclick = () => {
      try {
        go(session);
      } catch (e) {
        msg(e.message);
      }
    };
  } catch {
    msg('前の対戦を確認できませんでした。接続後に再読み込みしてください。');
    $('reload').hidden = false;
  }
}
window.addEventListener('pageshow', (event) => {
  if (event.persisted) busy = false;
  info();
  updateMode();
  if (event.persisted) void refreshResume();
});
window.addEventListener('online', () => {
  info();
  void refreshResume();
});
window.addEventListener('offline', info);
window.addEventListener('storage', info);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) info();
});
info();
updateMode();
msg('');
$('reload').hidden = true;
document.body.dataset.playReady = 'true';
if (
  query.get('starters') === '1' ||
  (!starter &&
    !read('tcg_starters_seen_v150') &&
    !query.has('code') &&
    !confirmation &&
    !read(BACKUP) &&
    !Object.keys(currentDeck().deck).length &&
    !readRememberedMatch(read('uid') || auth.currentUser?.uid))
)
  openStarters();
void refreshResume();
