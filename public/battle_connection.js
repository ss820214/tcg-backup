// A listener update supersedes an in-flight refresh. Never replace a newer
// board with a late getDocFromServer result, even after a tab was hidden.
export function createBattleConnection({
  refresh,
  onFresh = () => {},
  onBlocked = () => {},
  identity = () => true,
  doc = document,
  win = window,
}) {
  let ready = false,
    refreshing = null,
    disposed = false,
    generation = 0;
  const banner = doc.createElement('div');
  banner.id = 'battleConnection';
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');
  banner.style.cssText =
    'position:sticky;top:0;z-index:2147483100;padding:10px 12px;background:#26384a;color:#f0f7ff;font:700 13px/1.5 system-ui;display:flex;gap:10px;align-items:center;justify-content:center;flex-wrap:wrap';
  const label = doc.createElement('span'),
    retry = doc.createElement('button');
  retry.type = 'button';
  retry.textContent = '接続を確認';
  retry.style.cssText =
    'min-height:44px;border:1px solid #8fbfcf;border-radius:8px;background:#183341;color:white;padding:6px 12px';
  banner.append(label, retry);
  doc.body.prepend(banner);
  const active = () => !disposed && !doc.hidden && win.navigator.onLine !== false && identity();
  const canAct = () => ready && active();
  const identityMessage = 'アカウントが切り替わりました。対戦準備から入り直してください。';
  function invalidate() {
    generation++;
    refreshing = null;
    retry.disabled = false;
  }
  function block(text) {
    if (disposed) return;
    invalidate();
    ready = false;
    banner.hidden = false;
    banner.style.display = 'flex';
    label.textContent = text;
    onBlocked();
  }
  function observe(snapshot) {
    if (disposed) return false;
    if (!identity()) {
      block(identityMessage);
      return false;
    }
    if (!active()) {
      offline();
      return false;
    }
    if (!snapshot?.exists()) {
      block('対戦データを待っています。');
      return false;
    }
    if (snapshot.metadata?.fromCache || snapshot.metadata?.hasPendingWrites) {
      block('盤面を同期中です。少しお待ちください。');
      return false;
    }
    invalidate();
    ready = true;
    banner.hidden = true;
    banner.style.display = 'none';
    onFresh(snapshot);
    return true;
  }
  function reconnect() {
    if (disposed || doc.hidden) return;
    if (!identity()) {
      block(identityMessage);
      return;
    }
    if (win.navigator.onLine === false) {
      offline();
      return;
    }
    if (refreshing) return refreshing;
    block('対戦を再同期しています…');
    const token = generation;
    retry.disabled = true;
    refreshing = Promise.resolve()
      .then(refresh)
      .then((snapshot) => {
        if (token === generation && observe(snapshot)) return snapshot;
      })
      .catch(() => {
        if (token === generation)
          block('再接続できませんでした。通信を確認して「接続を確認」を押してください。');
      });
    return refreshing;
  }
  function guard(event) {
    if (!identity()) block(identityMessage);
    if (!canAct() && event.target?.closest?.('#app,#mobileBattleNav,#handDrawer,#leftPane,#rightPane')) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }
  function offline() {
    block('オフラインです。接続後に同じ対戦を再開できます。');
  }
  const visibility = () => {
    if (doc.hidden) block('画面に戻ったら対戦を同期します。');
    else void reconnect();
  };
  const restore = (event) => {
    if (event.persisted) void reconnect();
  };
  const listeners = [
    [win, 'offline', offline],
    [win, 'online', reconnect],
    [win, 'pageshow', restore],
    [doc, 'visibilitychange', visibility],
    [doc, 'click', guard, true],
    [doc, 'pointerdown', guard, true],
    [retry, 'click', reconnect],
  ];
  for (const [el, name, fn, capture] of listeners) el.addEventListener(name, fn, capture);
  block('対戦データを同期しています…');
  return {
    canAct,
    observe,
    reconnect,
    fail: (error) => block(String(error?.message || '通信エラー。再接続してください。')),
    dispose() {
      if (disposed) return;
      disposed = true;
      ready = false;
      invalidate();
      for (const [el, name, fn, capture] of listeners) el.removeEventListener?.(name, fn, capture);
      banner.remove();
    },
  };
}
