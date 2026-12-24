// node tests/browser/release.cjs (requires Playwright and its Chromium).
// All requests are intercepted. No connection, writes, or real accounts are used.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '../../public');
const origin = 'https://local.test/';
const errors = [];
let checks = 0;

async function setup(browser) {
  const p = await browser.newPage({
    viewport: { width: 360, height: 675 },
    hasTouch: true,
    isMobile: true,
    locale: 'ja-JP',
    reducedMotion: 'reduce',
  });
  p.setDefaultTimeout(12000);
  p.on('pageerror', (e) => errors.push(e.stack || e.message));
  p.on('console', (m) => {
    if (m.type() === 'error' && /battle render|onSnapshot|cpuDriver/.test(m.text()))
      errors.push(m.text());
  });
  await p.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.hostname === 'www.gstatic.com' && u.pathname.startsWith('/firebasejs/'))
      return r.fulfill({
        path: path.join(__dirname, 'firebase-fixture.js'),
        contentType: 'text/javascript',
        headers: { 'access-control-allow-origin': '*' },
      });
    if (u.origin + '/' !== origin) return r.abort();
    if (u.pathname === '/battle.html' && u.searchParams.get('player') !== 'a')
      return r.fulfill({ contentType: 'text/html', body: '<title>Room created</title>' });
    let f = path.resolve(root, '.' + decodeURIComponent(u.pathname));
    if (!f.startsWith(root + path.sep)) return r.abort();
    if (f.includes('home-mascot-')) f = path.join(root, 'assets/home/home-mascot-tokiori-20260911.png');
    if (!fs.existsSync(f)) {
      if (/\.(js|css|html)$/.test(f)) errors.push('Missing ' + u.pathname);
      return r.fulfill({ status: 404, body: '' });
    }
    return r.fulfill({ path: f });
  });
  await p.addInitScript(() => {
    const query = new URLSearchParams(location.search);
    const id = query.get('player') || 'a';
    window.testUid = 'test-' + id;
    const deck = {
      nabe_tate: 4,
      itou1: 4,
      normal_arm: 4,
      normal_bokusi: 4,
      kenkyuui: 4,
      s002: 4,
      s003: 4,
      s007: 2,
    };
    window.testDb = new Map(
      Object.keys(deck).map((key) => [
        'cards/' + key,
        { name: key, kind: 'unit', type: '水', hp: 40, sp: 20, cost: 1, actions: [] },
      ]),
    );
    if (query.has('sampleDecks')) {
      for (const [key, title] of Object.entries({
        a: 'abc',
        b: '2件目',
        c: '3件目',
        d: '下書き',
        e: 'Ａbc',
      }))
        testDb.set('decks/' + key, {
          title,
          deck,
          ownerUid: key === 'e' ? 'test-b' : 'test-a',
          visibility: key === 'd' ? 'private' : 'public',
        });
    }
    if (!query.has('room')) return;
    const gameMode = query.get('gameMode') || 'invasion';
    const room = 'rooms/1234/';
    testDb.set('rooms/1234', {
      gameMode,
      memberIds: ['a', 'b'],
      memberOwners: { a: 'test-a', b: 'test-b' },
      ownerUid: 'test-a',
      status: 'waiting',
    });
    for (const key of ['a', 'b'])
      testDb.set(room + 'players/' + key, { uid: 'test-' + key, ready: false, name: key, deck });
    if (!/game|victory/.test(location.pathname)) return;
    if (query.has('combat')) {
      testDb.set('cards/kenkyuui', {
        name: '研修医',
        kind: 'unit',
        type: '草',
        hp: 20,
        sp: 10,
        cost: 1,
        actions: [
          {
            id: 'hataku',
            name: 'はたく',
            hpDelta: -10,
            spDelta: 0,
            range: 'front1',
            rate: 40,
            cost: 1,
            dmg: 10,
          },
          {
            id: 'teate',
            name: '応急手当て',
            hpDelta: 10,
            spDelta: 0,
            range: 'front1',
            rate: 40,
            cost: 1,
            dmg: -10,
          },
          {
            id: 'self',
            name: '自己治療',
            hpDelta: 10,
            spDelta: 0,
            range: 'self',
            rate: 40,
            cost: 1,
            dmg: -10,
          },
        ],
      });
      testDb.set('cards/nabe_tate', {
        name: '守君フロント',
        kind: 'unit',
        type: '水',
        hp: 70,
        sp: 40,
        cost: 1,
        actions: [],
      });
    }
    testDb.set(room + 'game/match', {
      gameMode,
      seatA: 'a',
      seatB: 'b',
      field: 'danger',
      decks: { A: deck, B: deck },
      exSupport: { A: 'exA', B: 'exB' },
      participantUids: { A: 'test-a', B: 'test-b' },
    });
    if (location.pathname.endsWith('victory.html'))
      testDb.set(room + 'game/state', {
        gameMode,
        winner: 'A',
        turnSeq: 17,
        infil: { A: 3, B: 1 },
        units: [],
        log: [],
        kills: { A: 1, B: 2 },
      });
  });
  return p;
}
async function open(p, page) {
  await p.goto(origin + page, { waitUntil: 'domcontentloaded' });
  assert.deepEqual(errors, []);
}
async function publications(p) {
  await p.addInitScript(() => {
    window.fetch = async (input, init) => {
      const id = String(input).split('/').pop();
      const record = window.testDb.get('decks/' + id);
      if (init.method || !record) throw new Error('unexpected write');
      return new Response(
        JSON.stringify({
          updateTime: '2026-12-22T00:00:00Z',
          fields: { ownerUid: { stringValue: record.ownerUid }, deck: { mapValue: {} } },
        }),
      );
    };
  });
  await open(p, 'deck_list.html?sampleDecks=1');
  await p.waitForSelector('[data-edit]');
  assert.match(await p.innerText('#publicQuota'), /3 \/ 3/);
  assert.equal(await p.locator('[data-edit]').count(), 4);
  const card = p.locator('.deckCard').filter({ hasText: '下書き' });
  await card.locator('[data-edit]').click();
  await card.locator('[data-vis]').selectOption('public');
  await card.locator('[data-title]').fill('Ａ Ｂ Ｃ');
  await card.locator('[data-save-meta]').click();
  await card.locator('.editFeedback').filter({ hasText: '同じ名前' }).waitFor();
  await card.locator('[data-title]').fill('4件目');
  await card.locator('[data-save-meta]').click();
  await card.locator('.editFeedback').filter({ hasText: '3件まで' }).waitFor();
  assert.equal(await p.evaluate(() => testDb.get('decks/d').visibility), 'private');
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.click('#tabPublic');
  await p.locator('#boardTitle').filter({ hasText: '公開デッキ' }).waitFor();
  assert.equal(await p.locator('.deckName').count(), 3);
  assert.equal(await p.locator('[data-edit]').count(), 0);
  checks += 4;
}
async function home(p) {
  await open(p, 'index.html');
  await p.waitForSelector('html[data-deck-boot-state=ready]', { state: 'attached', timeout: 30000 });
  for (const [width, height] of [
    [320, 568],
    [360, 670],
    [390, 844],
    [412, 915],
    [768, 1024],
    [640, 320],
    [844, 390],
  ]) {
    await p.setViewportSize({ width, height });
    await p.waitForTimeout(240);
    const failures = await p.evaluate(() => {
      const issues = [];
      const controls = [
        ...document.querySelectorAll(
          '.deckHomeBtn,.deckStartDuel,.deckStartPostBtn,.deckStartToolsBtn,.deckHomeBeginnerBtn,#obHomeVersion',
        ),
      ];
      if (controls.length !== 11) issues.push('count: ' + controls.length);
      const seen = [];
      for (const el of controls) {
        const r = el.getBoundingClientRect();
        if (
          r.left < 0 ||
          r.right > innerWidth + 1 ||
          r.top < 0 ||
          r.bottom > innerHeight + 1 ||
          r.height < (el.id ? 12 : 43.9)
        )
          issues.push(el.outerHTML.slice(0, 70));
        if (
          seen.some(
            (a) =>
              Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top) > 1 &&
              Math.min(a.right, r.right) - Math.max(a.left, r.left) > 1,
          )
        )
          issues.push('overlap: ' + el.className);
        if (
          !el.id &&
          !el.disabled &&
          !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        )
          issues.push('covered: ' + el.className);
        seen.push(r);
      }
      for (const label of document.querySelectorAll('.deckHomeBtn .deckHomeLabel'))
        if (label.scrollWidth > label.clientWidth + 1) issues.push('label: ' + label.textContent);
      return issues;
    });
    assert.deepEqual(failures, [], width + 'x' + height + ' ' + JSON.stringify(failures));
    checks++;
  }
  await p.setViewportSize({ width: 320, height: 568 });
  for (const [trigger, panel] of [
    ['[data-beginner-toggle]', '#deckHomeBeginnerPanel'],
    ['[data-start-tools-toggle]', '#deckStartToolsPanel'],
  ]) {
    await p.locator(trigger).tap();
    await p.locator(panel).waitFor({ state: 'visible' });
    const box = await p.locator(panel).boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 320 && box.y + box.height <= 568, JSON.stringify(box));
    await p.keyboard.press('Escape');
    await p.locator(panel).waitFor({ state: 'hidden' });
    checks++;
  }
  await p.locator('.deckStartDuel').tap();
  await p.waitForURL('**/play.html');
  await open(p, 'index.html');
  await p.waitForSelector('html[data-deck-boot-state=ready]', { state: 'attached', timeout: 30000 });
  await p.locator('[data-beginner-toggle]').tap();
  await p.locator('[data-home-action=starters]').tap();
  await p.waitForSelector('#starters[open]');
  await open(p, 'deck_list.html');
  await p.locator('a[href*="starters=1"]').tap();
  await p.waitForSelector('#starters[open]');
  checks += 2;
}
async function starters(p) {
  await open(p, 'play.html');
  await p.waitForSelector('#starters[open]');
  assert.equal(await p.locator('[data-starter]').count(), 3);
  for (const width of [320, 360, 375, 390, 412]) {
    await p.setViewportSize({ width, height: 675 });
    await p.click('[data-starter=escape]');
    assert.equal(await p.textContent('[data-starter=escape] b'), '【スターター】定時退社大作戦');
    assert.ok(
      await p.evaluate(() =>
        [...document.querySelectorAll('#starterOptions button, #useStarter')].every(
          (el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
        ),
      ),
      'starter labels ' + width,
    );
  }
  await p.setViewportSize({ width: 320, height: 675 });
  if (process.env.CAPTURE_STARTERS) await p.screenshot({ path: process.env.CAPTURE_STARTERS });
  await p.keyboard.press('Escape');
  assert.ok(await p.isDisabled('#solo'));
  await p.evaluate(() => {
    localStorage.setItem('tcg_deck_local_v20260202_30', '{"draft":2}');
    localStorage.setItem('tcg_cloud_deck_last_id_v20260204', 'keep');
    localStorage.setItem('tcg_ex_support_v20260202_30', 'existing');
  });
  await p.check('input[value=invasion]');
  await p.click('#openStarters');
  assert.equal(await p.locator('[data-starter=escape]').getAttribute('aria-pressed'), 'true');
  await p.click('#closeStarters');
  p.on('dialog', async (d) => d.accept());
  for (const [id, title, w, h] of [
    ['strike', '【スターター】脳死特攻', 320, 568],
    ['guard', '【スターター】耐久テンプレ', 390, 844],
    ['escape', '【スターター】定時退社大作戦', 640, 320],
  ]) {
    await p.setViewportSize({ width: w, height: h });
    await p.click('#openStarters');
    await p.click('[data-starter=' + id + ']');
    assert.equal(await p.textContent('[data-starter=' + id + '] b'), title);
    assert.equal(await p.textContent('#useStarter'), '「' + title + '」で遊ぶ');
    await p.click('#starterContents summary');
    assert.equal(await p.locator('#starterCards li').count(), 8);
    await p.click('#starterGuide summary');
    assert.ok(
      await p.evaluate(() => {
        const d = document.querySelector('#starters');
        return d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().bottom <= innerHeight;
      }),
    );
    await p.click('#copyStarter');
    if (id !== 'escape') {
      await p.waitForSelector('#savedStarter:visible');
      assert.ok(await p.isDisabled('#copyStarter'));
    } else await p.locator('#copyStatus').filter({ hasText: 'いっぱい' }).waitFor();
    await p.click('#useStarter');
    assert.equal(await p.innerText('#deckTitle'), title);
    assert.equal(await p.innerText('#deckCount'), '30 / 30');
    assert.ok(await p.isEnabled('#solo'));
    if (id !== 'escape') await p.click('#refreshDeck');
    checks++;
  }
  const result = await p.evaluate(() => [
    localStorage.getItem('tcg_deck_local_v20260202_30'),
    localStorage.getItem('tcg_cloud_deck_last_id_v20260204'),
    localStorage.getItem('tcg_ex_support_v20260202_30'),
    [...testDb]
      .filter(([k]) => k.startsWith('decks/'))
      .map(([, v]) => [v.title, v.visibility, v.deckSize]),
  ]);
  assert.deepEqual(result, [
    '{"draft":2}',
    'keep',
    'existing',
    [
      ['【スターター】脳死特攻', 'private', 30],
      ['【スターター】耐久テンプレ', 'private', 30],
    ],
  ]);
  await p.click('#solo');
  await p.waitForURL('**/battle.html?**', { waitUntil: 'commit' });
  assert.equal(new URL(p.url()).searchParams.get('gameMode'), 'invasion');
  checks++;
}
async function play(p) {
  const key = 'tcg_deck_local_v20260202_30';
  await p.addInitScript((key) => {
    localStorage.setItem(key, '{"draft":3}');
    localStorage.setItem('tcg_ex_support_v20260202_30', 'old-ex');
  }, key);
  await open(p, 'play.html');
  await p.waitForSelector('[data-play-ready]');
  assert.ok(await p.isDisabled('#solo'));
  await p.click('#practiceDeck');
  assert.ok(await p.isEnabled('#solo'));
  await p.click('#refreshDeck');
  assert.ok(await p.isDisabled('#solo'));
  await p.click('#practiceDeck');
  assert.equal(await p.evaluate((k) => localStorage.getItem(k), key), '{"draft":3}');
  assert.equal(await p.evaluate(() => localStorage.getItem('tcg_ex_support_v20260202_30')), 'old-ex');
  await p.fill('#joinCode', '００００');
  await p.press('#joinCode', 'Enter');
  await p.waitForFunction(() => document.querySelector('#message').innerText.includes('0000'));
  await p.context().setOffline(true);
  await p.waitForFunction(() => document.querySelector('#solo').disabled);
  await p.context().setOffline(false);
  await p.waitForFunction(() => !document.querySelector('#solo').disabled);
  for (const [width, height] of [
    [320, 568],
    [360, 675],
    [412, 915],
  ]) {
    await p.setViewportSize({ width, height });
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    checks++;
  }
  await p.check('input[value=invasion]');
  await p.locator('#solo').evaluate((b) => b.click());
  await p.waitForTimeout(50);
  await p.waitForURL('**/battle.html?**', { waitUntil: 'commit' });
  const query = new URL(p.url()).searchParams;
  assert.equal(query.get('gameMode'), 'invasion');
  assert.equal(query.get('solo'), '1');
  checks++;
}
async function lobby(p) {
  await open(p, 'battle.html?room=1234&player=a&solo=1');
  await p.click('#readyBtn');
  await p.waitForFunction(() => testDb.get('rooms/1234/players/a').ready);
  assert.equal(await p.evaluate(() => testDb.has('rooms/1234/players/cpu')), false);
  await p.click('#readyBtn');
  await p.waitForFunction(() => !testDb.get('rooms/1234/players/a').ready);
  checks++;
}
async function aid(p) {
  await open(p, 'play.html?assist=1');
  await p.waitForSelector('#aidList article');
  assert.equal(await p.locator('#aidList article').count(), 3);
  assert.equal(await p.innerText('#deckCount'), '30 / 30');
  assert.ok((await p.isHidden('#create')) && (await p.isHidden('#joinForm')));
  assert.ok(await p.isEnabled('#solo'));
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await p.locator('#refreshDeck').tap();
  assert.ok((await p.isVisible('#tryAid')) && (await p.isVisible('#create')));
  await p.locator('#tryAid').tap();
  assert.ok(await p.isVisible('#aidList'));
  checks++;
  await p.locator('#solo').tap();
  await p.waitForURL('**/battle.html?**', { waitUntil: 'commit' });
  assert.equal(new URL(p.url()).searchParams.get('solo'), '1');
  await open(p, 'game.html?room=1234&player=a&gameMode=default');
  await p.waitForFunction(
    () =>
      document.querySelectorAll('#board .cell[data-x]').length === 35 &&
      document.querySelector('#battleConnection')?.hidden,
  );
  const state = () => p.evaluate(() => testDb.get('rooms/1234/game/state'));
  const cell = (x, y) => p.locator('.cell[data-x="' + x + '"][data-y="' + y + '"]');
  async function reset(cards, mana = 6, r = 25) {
    await p.evaluate(
      async ({ cards, mana, r }) => {
        const { updateDoc } =
          await import('https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js');
        Math.random = () => (r - 0.5) / 100;
        const units = cards.map(([cardId, x, y, owner = 'A'], i) => ({
          id: 'u' + i,
          cardId,
          x,
          y,
          owner,
          hp: 30,
          sp: 20,
          maxHp: 30,
          maxSp: 20,
          status: {},
          fatigue: false,
          panic: false,
        }));
        await updateDoc('rooms/1234/game/state', {
          turn: 'A',
          units,
          hands: { A: ['aid_lamp'], B: [] },
          mana: { A: { cur: mana, max: 6 }, B: { cur: 6, max: 6 } },
        });
      },
      { cards, mana, r },
    );
    await p.waitForFunction(
      (n) => document.querySelectorAll('#board .uOwner').length === n,
      cards.length,
    );
  }
  async function choose(x, y, index) {
    const pos = await cell(x, y).boundingBox();
    await p.mouse.move(pos.x + pos.width / 2, pos.y + pos.height / 2);
    await p.mouse.down();
    await p.waitForTimeout(580);
    await p.mouse.up();
    await p.locator('button[data-mode=attack]').tap({ timeout: 2200 });
    const card = p.locator('.actionOrbitCard').nth(index);
    await card.tap({ timeout: 2400 });
    return card;
  }
  const apply = p.locator('.battleAttackApply');
  const discounts = (s) => s.units.map((u) => u.status?.manaAid?.v || 0);
  await reset([
    ['aid_baton', 2, 4],
    ['aid_sprout', 1, 5],
    ['aid_baton', 3, 5, 'B'],
  ]);
  await p.locator('#handDrawerToggle').tap();
  await p.locator('.stackHandCard').first().tap();
  if (await p.isVisible('#handDrawer .stackHandCard')) await p.locator('#handDrawerToggle').tap();
  await cell(2, 5).tap();
  await p.waitForFunction(() => testDb.get('rooms/1234/game/state').units.length === 4, null, {
    timeout: 2400,
  });
  assert.deepEqual(discounts(await state()), [1, 1, 0, 0]);
  checks++;
  const single = [
    ['aid_sprout', 2, 4],
    ['aid_baton', 2, 3],
    ['aid_lamp', 2, 2, 'B'],
  ];
  await reset(single, 2);
  await choose(2, 4, 0);
  await cell(2, 3).tap();
  assert.equal(await apply.innerText(), '支援決定');
  await apply.tap();
  assert.deepEqual(discounts(await state()), [0, 2, 0]);
  assert.equal((await state()).mana.A.cur, 1);
  assert.match(await p.innerText('#battleRollFx'), /次の技−2/);
  checks++;
  await choose(2, 3, 1);
  await cell(2, 2).tap();
  assert.match(await p.innerText('#battleAttackConfirmDock'), /1マナ/);
  await apply.tap();
  const after = await state();
  assert.equal(after.mana.A.cur, 0);
  assert.deepEqual(discounts(after), [0, 0, 0]);
  assert.equal(after.lastRoll.actionName, '音速タクト');
  checks++;
  await reset(single, 6, 86);
  await choose(2, 4, 0);
  await cell(2, 3).tap();
  await apply.tap();
  assert.deepEqual(discounts(await state()), [0, 0, 0]);
  assert.equal((await state()).lastRoll.hit, false);
  checks++;
  await reset([
    ['aid_baton', 2, 4],
    ['aid_lamp', 1, 3],
    ['aid_lamp', 2, 3],
    ['aid_lamp', 3, 3, 'B'],
  ]);
  await choose(2, 4, 0);
  await apply.tap();
  assert.deepEqual(discounts(await state()), [0, 1, 1, 0]);
  checks++;
  await p.locator('#endTurn').evaluate((button) => button.click());
  await p.waitForFunction(() => testDb.get('rooms/1234/game/state').turn === 'B');
  assert.deepEqual(discounts(await state()), [0, 0, 0, 0]);
  checks++;
}

async function combat(p) {
  await open(p, 'game.html?room=1234&player=a&gameMode=default&combat=1');
  await p.waitForFunction(
    () =>
      document.querySelectorAll('#board .cell[data-x]').length === 35 &&
      document.querySelector('#battleConnection')?.hidden,
  );
  async function reset(roll, enemy = false, status = {}, hp = 40) {
    await p.evaluate(
      async ({ roll, enemy, status, hp }) => {
        const { updateDoc } =
          await import('https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js');
        const path = 'rooms/1234/game/state';
        Math.random = () => (roll - 0.5) / 100;
        const base = {
          owner: 'A',
          x: 2,
          y: 4,
          hp: 10,
          sp: 10,
          maxHp: 20,
          maxSp: 10,
          fatigue: false,
          panic: false,
        };
        await updateDoc(path, {
          turn: 'A',
          mana: { A: { cur: 6, max: 6 }, B: { cur: 6, max: 6 } },
          units: [
            { ...base, id: 'doc', cardId: 'kenkyuui' },
            {
              ...base,
              id: 'tank',
              cardId: 'nabe_tate',
              owner: enemy ? 'B' : 'A',
              y: 3,
              status,
              hp,
              maxHp: 70,
              sp: 40,
              maxSp: 40,
            },
          ],
        });
      },
      { roll, enemy, status, hp },
    );
    await p.waitForFunction(() =>
      document.querySelector('.cell[data-x="2"][data-y="4"]')?.innerText.includes('研修医'),
    );
  }
  const at = (y) => p.locator('.cell[data-x="2"][data-y="' + y + '"]');
  async function select(index) {
    const pos = await at(4).boundingBox();
    await p.mouse.move(pos.x + 30, pos.y + 32);
    await p.mouse.down();
    await p.waitForTimeout(740);
    await p.mouse.up();
    await p.locator('button[data-mode=attack]').tap({ timeout: 2000 });
    await p.locator('.actionOrbitCard').nth(index).tap({ timeout: 2000 });
    await at(3).tap();
  }
  const apply = p.locator('.battleAttackApply'),
    dock = p.locator('#battleAttackConfirmDock');
  const fx = p.locator('#battleRollFx'),
    receipt = p.locator('#rollReceipt');
  async function verify(r, verdict, values, reason) {
    await apply.tap({ timeout: 2000 });
    await p.waitForFunction(
      (expected) => document.querySelector('#rollReceipt')?.innerText.includes(expected),
      r + ' ' + verdict,
      { timeout: 2400 },
    );
    const state = await p.evaluate(() => testDb.get('rooms/1234/game/state'));
    assert.deepEqual(
      state.units.map((u) => u.hp),
      values,
    );
    assert.equal(state.lastRoll.r, r);
    assert.equal(await fx.locator('b').innerText(), String(r));
    assert.match(await fx.innerText(), reason);
    assert.ok(await fx.isVisible());
    checks++;
  }
  await reset(40, false, { evade: { v: 100 } });
  await select(1);
  assert.match(await dock.innerText(), /守君フロント/);
  assert.equal(await apply.innerText(), '回復決定');
  await verify(40, '成功', [10, 50], /守君フロント HP\+10（40→50）/);
  assert.equal(await p.evaluate(() => testDb.get('rooms/1234/game/state').lastHit.targetId), 'tank');
  assert.ok(await p.locator('#deviceModeBadge').isVisible());
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await reset(41, true);
  await select(1);
  assert.ok(await apply.isDisabled());
  assert.match(await dock.innerText(), /味方を選択/);
  await p.locator('.battleAttackCancel').tap();
  await select(0);
  await verify(41, '失敗', [10, 40], /命中せず/);
  assert.match(await fx.innerText(), /40以下で成功/);

  await fx.waitFor({ state: 'hidden', timeout: 5000 });
  await receipt.tap();
  assert.equal(await p.locator('#rollHistory li').count(), 2);
  assert.match(await p.locator('#rollHistory li').first().innerText(), /出目 41.*失敗/);
  await p.locator('#rollHistory button').tap();
  checks++;
  await reset(20, true, { evade: { v: 100 } });
  await select(0);
  await verify(20, '失敗', [10, 40], /回避された/);
  await reset(40);
  await select(2);
  assert.match(await dock.innerText(), /自身・研修医/);
  await verify(40, '成功', [20, 40], /自身・研修医/);
  await reset(10, false, {}, 70);
  await select(1);
  await verify(10, '成功', [10, 70], /回復量 0/);
  await reset(41);
  await select(1);
  await verify(41, '失敗', [10, 40], /回復せず/);
  await reset(99);
  await select(1);
  const beforeHit = await p.evaluate(() => testDb.get('rooms/1234/game/state').lastHit.at);
  await verify(99, '失敗', [10, 40], /ファンブル/);
  assert.equal(await p.evaluate(() => testDb.get('rooms/1234/game/state').lastHit.at), beforeHit);
  await reset(12, false, { lostSoul: { v: 1 } });
  await select(1);
  await verify(12, '成功', [10, 40], /失魂で補助無効/);
  await reset(5, true);
  await select(0);
  await verify(5, '成功', [10, 20], /クリティカル/);
}

async function board(p) {
  await p.setViewportSize({ width: 360, height: 675 });
  for (const [id, mode] of [
    ['a', 'default'],
    ['a', 'invasion'],
    ['b', 'invasion'],
  ]) {
    await open(p, 'game.html?room=1234&player=' + id + '&gameMode=' + mode);
    await p.waitForFunction(
      (n) =>
        document.querySelectorAll('#board .cell[data-x]').length === n &&
        document.querySelector('#battleConnection')?.hidden,
      mode === 'default' ? 35 : 81,
    );
    const state = await p.evaluate(() => testDb.get('rooms/1234/game/state'));
    assert.equal(state.fieldId, 'danger');
    assert.deepEqual(state.ex, { A: 'exA', B: 'exB' });
    assert.equal(state.hands.A.length, 5);
    assert.equal(state.decks.B.length, 25);
    checks++;
    if (mode === 'default') {
      assert.ok(await p.isHidden('#invasionTools'));
      continue;
    }
    if (id === 'b') {
      await p.evaluate(async () => {
        const { updateDoc } =
          await import('https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js');
        await updateDoc('rooms/1234/game/state', { turn: 'B', turnSeq: 2 });
      });
    }
    await p.locator('[data-fence-tool=h]').tap();
    await p.locator('.cell[data-x="2"][data-y="3"]').tap();
    await p.waitForFunction(() => document.querySelectorAll('.invasionFence').length === 2);
    const result = await p.evaluate(() => testDb.get('rooms/1234/game/state'));
    assert.equal(result.fences[0].y, id === 'a' ? 3 : 4);
    assert.equal(result.mana[id.toUpperCase()].cur, 0);
    const visible = await p.evaluate(
      () =>
        document.querySelector('#board').getBoundingClientRect().bottom <=
        document.querySelector('#mobileBattleNav').getBoundingClientRect().top,
    );
    assert.ok(visible, 'last row clear of mobile controls');
    await p.context().setOffline(true);
    await p.waitForSelector('#battleConnection');
    await p.context().setOffline(false);
    await p.waitForSelector('#battleConnection', { state: 'hidden' });
    checks++;
  }
}
async function result(p) {
  await open(p, 'victory.html?room=1234&player=a&winner=B&seat=B&turnSeq=700');
  await p.waitForFunction(() => document.getElementById('turnV')?.textContent === '17');
  assert.equal(await p.textContent('#infilV'), '3');
  assert.match(await p.innerText('body'), /VICTORY|勝利/);
  checks++;
}
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--disable-gpu'],
  });
  try {
    for (const scenario of [
      starters,
      publications,
      play,
      lobby,
      board,
      aid,
      combat,
      sides,
      result,
      home,
    ]) {
      const p = await setup(browser);
      try {
        await scenario(p);
        assert.deepEqual(errors, []);
        console.log('PASS', scenario.name);
      } catch (error) {
        console.error('FAIL', scenario.name, errors.slice(-3));
        throw error;
      } finally {
        await p.close();
      }
    }
    console.log('PASS', checks, 'browser checks');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
async function sides(p) {
  for (const [player, mode, w, h] of [
    ['a', 'default', 360, 675],
    ['b', 'invasion', 360, 675],
    ['a', 'invasion', 320, 568],
    ['b', 'default', 320, 568],
    ['a', 'default', 1280, 860],
  ]) {
    await p.setViewportSize({ width: w, height: h });
    await open(p, 'game.html?combat=1&room=1234&player=' + player + '&gameMode=' + mode);
    await p.waitForFunction(
      () =>
        document.querySelector('#board .cell[data-x]') &&
        document.querySelector('#battleConnection')?.hidden,
    );
    await p.evaluate(async () => {
      const { updateDoc } =
        await import('https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js');
      const units = ['A', 'B', 'A', 'B', 'A', 'B'].map((owner, i) => ({
        owner,
        id: String(i),
        cardId: 'nabe_tate',
        x: (i % 3) + 1,
        y: Math.floor(i / 3) + 2,
        hp: 60,
        sp: 40,
        maxHp: 70,
        maxSp: 40,
        fatigue: i === 2,
        status: i === 3 ? { manaAid: { v: 1 } } : {},
      }));
      await updateDoc('rooms/1234/game/state', { turn: 'A', units });
    });
    await p.waitForSelector('.uOwner', { state: 'attached' });
    assert.equal(await p.locator('.uOwner:visible').count(), 6);
    assert.equal(await p.locator('.sideText').getByText('自分', { exact: true }).count(), 3);
    const valid = await p.evaluate((player) => {
      const units = testDb.get('rooms/1234/game/state').units;
      return [...document.querySelectorAll('.unitBox')].every((box) => {
        const label = box.querySelector('.sideText');
        const name = box.querySelector('.uName').getBoundingClientRect();
        const cell = box.closest('.cell');
        const flip = player === 'b';
        const max = document.querySelectorAll('#board .cell').length === 81 ? 8 : 4;
        const unit = units.find(
          (u) =>
            u.x === +cell.dataset.x &&
            u.y === (flip ? (max === 8 ? 8 : 6) - cell.dataset.y : +cell.dataset.y),
        );
        const correct = unit?.owner === player.toUpperCase() ? '自分' : '相手';
        return (
          !!unit &&
          label.textContent === correct &&
          label.getBoundingClientRect().bottom <= name.top + 1 &&
          name.bottom <= box.querySelector('.uHPWrap').getBoundingClientRect().top + 1 &&
          box.querySelector('.uHPWrap').getBoundingClientRect().bottom <=
            box.getBoundingClientRect().bottom + 1
        );
      });
    }, player);
    assert.ok(valid, mode + ' ' + w);
    checks++;
  }
}
