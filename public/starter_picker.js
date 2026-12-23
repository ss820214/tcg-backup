import { STARTERS, NAMES, privateStarter } from './starter_decks.js';
import { ensureSignedIn, db } from './auth.js?v=20260627_perm1';
import { serverTimestamp } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js';
import { writeDeck, ownDeckCount } from './deck_write.js';

const marks = [
  '<path d="M9 39 37 11l14-3-3 14-28 28M17 43l24-24M8 34l18 18M6 53l9-9M4 50l6 6"/>',
  '<path d="M30 5 51 13v14c0 13-10 22-21 28C19 49 9 40 9 27V13Z M30 13v33M18 24h24"/>',
  '<path d="M6 18h28a6 6 0 1 0-6-6M3 29h44a7 7 0 1 0-6-10M12 40h23a7 7 0 1 1-7 7"/>',
];
export function createPicker({ choose, mode, read, save }) {
  const $ = (id) => document.getElementById(id);
  const dlg = $('starters'),
    list = $('starterOptions'),
    copy = $('copyStarter');
  let active = STARTERS[0],
    saving = false;
  const copied = new Set();
  list.innerHTML = STARTERS.map(
    (s, i) => `
    <button type="button" data-starter="${s.id}" style="--tone:${s.color}" aria-pressed="false">
      <svg viewBox="0 0 60 60" aria-hidden="true">${marks[i]}</svg>
      <span><small>0${i + 1}　${s.style}型　${i === 0 ? '初心者におすすめ' : i === 1 ? 'じっくり守る' : '侵略戦におすすめ'}</small>
        <b>${s.title.replace(/^【スターター】/, '<em>$&</em>')}</b></span>
      <i aria-hidden="true"></i>
    </button>`,
  ).join('');
  function select(s) {
    active = s;
    dlg.style.setProperty('--tone', s.color);
    for (const btn of list.children)
      btn.setAttribute('aria-pressed', String(btn.dataset.starter === s.id));
    $('starterQuote').textContent = '「' + s.quote + '」';
    $('starterFirst').textContent = mode() === 'invasion' ? s.invasion : s.first;
    $('starterTactics').innerHTML =
      `<dt>難易度 ${'★'.repeat(s.level)}${'☆'.repeat(5 - s.level)}</dt><dd>通常戦では${s.goal}。</dd>
      <dt>最初の一手</dt><dd>${s.first}</dd>
      <dt>組み合わせ</dt><dd>${s.combo}</dd>
      <dt>注意点</dt><dd>${s.watch}</dd>
      <dt>侵略戦</dt><dd>${s.invasion}</dd>
      <dt>最初の改造案</dt><dd>${s.swap}</dd>
      <dt>ガチャで狙うなら</dt><dd>${s.upgrade}</dd>`;
    $('starterCards').innerHTML = Object.entries(s.deck)
      .map(([id, n]) => `<li><span>${NAMES[id]}</span><b>×${n}</b></li>`)
      .join('');
    $('starterGuide').open = false;
    $('starterContents').open = false;
    $('useStarter').textContent = '「' + s.title + '」で遊ぶ';
    syncCopy();
  }
  function syncCopy(error = '') {
    $('copyStatus').textContent = saving
      ? '保存中…'
      : error || (copied.has(active.id) ? '非公開で保存しました。' : '');
    $('savedStarter').hidden = !copied.has(active.id);
    copy.disabled = saving || copied.has(active.id);
  }
  for (const [i, btn] of Array.from(list.children).entries()) btn.onclick = () => select(STARTERS[i]);
  $('closeStarters').onclick = () => dlg.close();
  $('useStarter').onclick = () => {
    dlg.close();
    choose(active);
    $('deckHeading').scrollIntoView({ block: 'start' });
  };
  copy.onclick = async () => {
    if (saving || copied.has(active.id)) return;
    if (!navigator.onLine) {
      $('copyStatus').textContent = 'オンラインで複製できます。';
      return;
    }
    if (
      !confirm(
        '「' + active.title + '」を自分のデッキに非公開で1件保存しますか？ 編集中の内容は残ります。',
      )
    )
      return;
    const target = active;
    let problem = '';
    saving = true;
    syncCopy();
    try {
      const { uid } = await ensureSignedIn();
      const linked = read('profileLinked') === '1' && read('uid') === uid;
      const limit = linked ? 10 : 2;
      if ((await ownDeckCount(db, uid)) >= limit)
        throw Error('保存枠がいっぱいです（' + limit + '件）。複製せずに対戦できます。');
      await writeDeck(
        db,
        '',
        privateStarter(target, uid, $('playerName').value.trim().slice(0, 24), serverTimestamp()),
      );
      copied.add(target.id);
    } catch (error) {
      problem = error?.code
        ? '保存できませんでした。通信とログイン状態を確認してください。'
        : error.message;
    } finally {
      saving = false;
      syncCopy(target === active ? problem : '');
      if (target === active && dlg.open) $('copyStatus').scrollIntoView({ block: 'nearest' });
    }
  };
  return (current) => {
    if (dlg.open) return;
    select(current || (mode() === 'invasion' ? STARTERS[2] : STARTERS[0]));
    dlg.showModal();
    dlg.scrollTop = 0;
    save('tcg_starters_seen_v150', '1');
  };
}
