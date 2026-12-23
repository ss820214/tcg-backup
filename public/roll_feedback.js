// The transaction owns the die. The renderer never draws a second number.
export function trackTargets(targets, name, actor) {
  const before = targets.map((u) => ({
    u,
    hp: u.hp,
    sp: u.sp,
    name: (actor?.id === u.id ? '自身・' : '') + name(u.cardId),
  }));
  return (showZero = false) =>
    before
      .map(({ u, hp, sp, name }) => {
        const delta = [];
        for (const [key, old] of [
          ['hp', hp],
          ['sp', sp],
        ]) {
          const n = Number(u[key]) - Number(old);
          if (Number.isFinite(n) && n)
            delta.push(key.toUpperCase() + (n > 0 ? '+' : '') + n + '（' + old + '→' + u[key] + '）');
        }
        if (!delta.length && showZero) delta.push('回復量 0');
        return [name, ...delta].join(' ');
      })
      .join(' ／ ');
}

export function recordRoll(
  state,
  roll,
  { actor = '', target = '', reason = '', from = '', healing = false } = {},
) {
  if (!roll || !Number.isInteger(roll.r) || roll.r < 1 || roll.r > 100) return;
  const history = Array.isArray(state.rollHistory) ? state.rollHistory.slice(-9) : [];
  const entry = {
    seq: (Number(history.at(-1)?.seq) || 0) + 1,
    at: roll.at,
    from: from || roll.from || '',
    actor,
    turn: Number(state.turnSeq) || 1,
    action: roll.actionName || roll.cardName || '判定',
    r: roll.r,
    condition: roll.rate != null ? roll.rate + '以下で成功' : roll.band || roll.label || '出目表',
    ok: !!(roll.hit ?? roll.ok),
    reason,
    healing,
    target: target.slice(0, 420),
  };
  history.push(entry);
  state.rollHistory = history;
}

export function rollSummary(e, seat) {
  const verdict = e.ok ? '成功' : '失敗';
  const who = e.from ? (e.from === seat ? '自分' : '相手') : '';
  const title = [who, e.actor, e.action].filter(Boolean).join('・');
  const detail = e.reason || (!e.ok ? (e.healing ? '回復せず' : '') : '');
  return {
    title,
    verdict,
    detail,
    text: [title, '出目 ' + e.r, e.condition, verdict, detail, e.target].filter(Boolean).join(' ／ '),
  };
}

export function createRollView() {
  const button = document.getElementById('rollReceipt');
  const panel = document.getElementById('battleRollFx');
  const dialog = document.getElementById('rollHistory');
  let last = '',
    first = true,
    reveal,
    hide;
  button.onclick = () => dialog.showModal();
  document.addEventListener(
    'pointerdown',
    () => {
      if (panel.dataset.ok) panel.hidden = true;
    },
    { capture: true, passive: true },
  );
  dialog.querySelector('button').onclick = () => dialog.close();
  dialog.onclick = (ev) => {
    if (ev.target === dialog) dialog.close();
  };
  function fill(el, value) {
    el.textContent = value;
  }
  return (st, seat) => {
    const entries = Array.isArray(st.rollHistory) ? st.rollHistory.slice(-10) : [];
    const e = entries.at(-1);
    if (!e) {
      button.hidden = true;
      panel.hidden = true;
      last = '';
      first = false;
      clearTimeout(reveal);
      clearTimeout(hide);
      return;
    }
    const key = [e.seq, e.at, e.from].join('/');
    if (key === last) return;
    last = key;
    const { title, verdict, detail, text } = rollSummary(e, seat);
    const list = dialog.querySelector('ol');
    list.replaceChildren();
    for (const item of entries.reverse()) {
      const li = document.createElement('li');
      const row = rollSummary(item, seat);
      for (const [tag, val] of [
        ['small', 'T' + item.turn + '　' + row.title],
        [
          'strong',
          ['出目 ' + item.r, item.condition, row.verdict, row.detail].filter(Boolean).join('  /  '),
        ],
        ['span', item.target],
      ]) {
        if (!val) continue;
        const el = document.createElement(tag);
        fill(el, val);
        li.append(el);
      }
      li.dataset.ok = String(item.ok);
      list.append(li);
    }
    clearTimeout(reveal);
    clearTimeout(hide);
    const stale = first && Date.now() - e.at > 6000;
    first = false;
    button.hidden = false;
    const receipt = () => {
      button.dataset.ok = String(e.ok);
      fill(button, e.r + ' ' + verdict + ' ›');
      button.title = text;
      button.setAttribute('aria-label', '判定履歴を開く。' + text);
    };
    if (stale) {
      receipt();
      return;
    }
    const slow = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    panel.hidden = false;
    delete panel.dataset.ok;
    delete button.dataset.ok;
    fill(button, '判定中');
    fill(panel.querySelector('small'), title);
    fill(panel.querySelector('b'), '？');
    fill(panel.querySelector('strong'), '判定中');
    fill(panel.querySelector('em'), e.condition);
    fill(panel.querySelector('p'), '');
    const finish = () => {
      receipt();
      panel.dataset.ok = String(e.ok);
      fill(panel.querySelector('b'), e.r);
      fill(panel.querySelector('strong'), [verdict, detail].filter(Boolean).join('・'));
      fill(panel.querySelector('p'), e.target);
      fill(document.getElementById('rollAnnounce'), text);
      hide = setTimeout(() => (panel.hidden = true), 3500);
    };
    if (slow) reveal = setTimeout(finish, 540);
    else finish();
  };
}
