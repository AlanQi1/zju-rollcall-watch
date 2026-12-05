import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RollcallWatcher } from '../src/watcher.js';

// 监听器集成测试全量注入账号、登录、查询、应答、点位及通知；不连接网络。
const account = (extra = {}) => ({
  key: 'main', label: '测试主账号', username: '202600000001',
  password: 'fixture-watcher-only', enabled: true, autoAnswer: true, ...extra,
});
const rollcall = (extra = {}) => ({
  id: 101, isRadar: true, active: true, handled: false, expired: false,
  courseTitle: '测试课程', type: '雷达点名', ...extra,
});
const points = [
  { id: 'preferred', name: '测试默认点', lon: 120.1, lat: 30.3 },
  { id: 'other', name: '测试备用点', lon: 120.11, lat: 30.31 },
];

function fixture(t, options = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'rollcall-watcher-auto-test-'));
  const config = {
    intervalMs: 30_000, logLimit: 300, notify: true, renotifyMs: 0,
    autoAnswer: true, autoFallback: false, autoDefaultLocation: 'preferred',
    ...options.config,
  };
  const accounts = options.accounts || [account()];
  const calls = { login: [], query: [], answer: [], notify: [] };
  const locations = {
    resolve: (id) => points.find((p) => p.id === id) || null,
    all: () => points,
    snapshot: () => ({ locations: points, defaultId: null, default: null }),
  };
  const watcherOptions = {
    locations,
    accountProvider: () => ({ accounts, source: 'mock-fixture' }),
    login: async (credentials) => {
      calls.login.push(credentials);
      return { jar: { username: credentials.username } };
    },
    clientFactory: (jar) => ({
      rollcalls: async () => {
        calls.query.push(jar.username);
        return options.query ? options.query(jar.username, calls.query.length) : [rollcall()];
      },
      answerRadar: async (id, point) => {
        calls.answer.push({ username: jar.username, id, point });
        return options.answer ? options.answer(id, point, calls.answer.length) : { status: 200, json: { status: 'signed' } };
      },
    }),
    notify: async (payload) => { calls.notify.push(payload); return { shown: true }; },
  };
  if (options.autoSigner) watcherOptions.autoSigner = options.autoSigner;
  const watcher = new RollcallWatcher({ load: () => config }, dataDir, watcherOptions);
  // 不调用 start/schedule，避免真实定时器；这里只测试单次调度路径。
  watcher.running = options.running ?? true;
  t.after(() => { watcher.stop(); rmSync(dataDir, { recursive: true, force: true }); });
  return { watcher, config, accounts, calls };
}

for (const [name, options] of [
  ['暂停监听', { running: false }],
  ['总开关关闭', { config: { autoAnswer: false } }],
  ['账号不参与', { accounts: [account({ autoAnswer: false })] }],
  ['非雷达签到', { query: async () => [rollcall({ isRadar: false, type: '数字点名' })] }],
]) {
  test(`${name}：checkOnce 仍查询和通知但零写`, async (t) => {
    const { watcher, calls } = fixture(t, options);
    const result = await watcher.checkOnce();
    assert.equal(result.ok, true);
    assert.equal(calls.query.length, 1);
    assert.equal(calls.answer.length, 0);
    assert.equal(calls.notify.length, 1);
  });
}

test('自动成功采用同一会话，写成功记录并抑制该点名通知', async (t) => {
  const { watcher, calls } = fixture(t);
  const result = await watcher.checkOnce();
  assert.equal(result.ok, true);
  assert.equal(calls.login.length, 1);
  assert.equal(calls.answer.length, 1);
  assert.deepEqual(result.items, []);
  assert.equal(result.activeCount, 0);
  assert.equal(calls.notify.filter((n) => !n.autoSigned).length, 0, '已成功项目不再发待签到提醒');
  assert.equal(calls.notify.filter((n) => n.autoSigned).length, 1, '发送一次独立的成功结果通知');
  assert.equal(watcher.getStatus().autoHistory[0].state, 'success');
  assert.equal(watcher.autoSigner.history()[0].state, 'success');
  await watcher.checkOnce();
  assert.equal(calls.answer.length, 1, '下一次平台仍回传旧active也不重复应答');
  assert.equal(calls.notify.length, 1, '成功结果通知按attemptId独立去重');
});

test('不同账号相同点名id各自自动应答，未参与/停用账号零写', async (t) => {
  const { watcher, calls } = fixture(t, {
    accounts: [
      account(),
      account({ key: 'a2', username: '202600000002', label: '测试副账号' }),
      account({ key: 'a3', username: '202600000003', autoAnswer: false }),
      account({ key: 'a4', username: '202600000004', enabled: false }),
    ],
  });
  await watcher.checkOnce();
  assert.equal(calls.answer.length, 2);
  assert.deepEqual(new Set(calls.answer.map((c) => c.username)), new Set(['202600000001', '202600000002']));
  assert.equal(calls.query.includes('202600000004'), false);
  assert.equal(calls.notify.filter((n) => n.autoSigned).length, 2);
  assert.equal(calls.notify.filter((n) => !n.autoSigned).length, 1);
});

test('pending 后平台返回handled的完整列表仍交给observe，暂停也能确认成功', async (t) => {
  let handled = false;
  const { watcher, calls } = fixture(t, {
    query: async () => handled ? [rollcall({ active: false, handled: true })] : (calls.query.length === 1 ? [rollcall()] : []),
    answer: async () => ({ status: 200, json: { success: true } }),
  });
  await watcher.checkOnce();
  assert.equal(watcher.autoSigner.history()[0].state, 'pending');
  handled = true;
  watcher.running = false;
  const result = await watcher.checkOnce();
  assert.equal(result.activeCount, 0);
  assert.equal(watcher.autoSigner.history()[0].state, 'success');
  assert.equal(calls.answer.length, 1);
});

test('失败自动应答保留人工通知，通知带结果说明', async (t) => {
  const { watcher, calls } = fixture(t, {
    answer: async () => ({ status: 200, json: { error_code: 'fixture-too-far', distance: 600 } }),
  });
  await watcher.checkOnce();
  assert.equal(calls.answer.length, 1);
  assert.equal(calls.notify.length, 1);
  assert.match(calls.notify[0].detail, /fixture-too-far|未确认|60/);
});

for (const mode of ['stop', 'config', 'disable', 'participation', 'password', 'location', 'remove']) {
  test(`在首个应答后 ${mode} 变化，canContinue 阻止后续fallback`, async (t) => {
    let f;
    f = fixture(t, {
      config: { autoFallback: true },
      answer: async () => {
        if (mode === 'stop') f.watcher.stop();
        if (mode === 'config') f.config.autoAnswer = false;
        if (mode === 'disable') f.accounts[0] = { ...f.accounts[0], enabled: false };
        if (mode === 'participation') f.accounts[0] = { ...f.accounts[0], autoAnswer: false };
        if (mode === 'password') f.accounts[0] = { ...f.accounts[0], password: 'changed-fixture-password' };
        if (mode === 'location') f.accounts[0] = { ...f.accounts[0], location: 'other' };
        if (mode === 'remove') f.accounts.splice(0);
        return { status: 200, json: { error_code: 'too_far', distance: 600 } };
      },
    });
    await f.watcher.checkOnce();
    assert.equal(f.calls.answer.length, 1);
    assert.equal(f.watcher.autoSigner.busy, false);
  });
}

test('自动服务异常不打断其他通知/账号查询', async (t) => {
  const autoSigner = {
    busy: false, history: () => [], observe: () => {},
    run: async () => { throw new Error('fixture auto service failure'); },
  };
  const { watcher, calls } = fixture(t, { autoSigner });
  const result = await watcher.checkOnce();
  assert.equal(result.ok, true);
  assert.equal(calls.notify.length, 1);
  assert.equal(result.items[0].autoState, 'failed');
  assert.ok(watcher.logs.some((r) => r.message.includes('fixture auto service failure')));
});

async function flushMicrotasks(rounds = 8) {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

test('延迟 5 秒自动签到：检测到立即正常提醒，5 秒到期先回读再自动签到并弹成功卡片', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { watcher, calls } = fixture(t, { config: { autoDelaySeconds: 5 } });
  const result = await watcher.checkOnce();
  assert.equal(result.ok, true);
  assert.equal(calls.answer.length, 0, '检测到时不应立刻提交');
  assert.equal(calls.notify.length, 1, '签到提醒应按正常时间立刻弹出');
  assert.equal(calls.notify[0].autoSigned, undefined);
  assert.match(calls.notify[0].detail, /5 秒后自动签到/);
  assert.equal(watcher.delayedAutoSigns.size, 1);
  assert.equal(watcher.getStatus().autoSigning, true);

  // 4.99 秒时仍不提交；中途重复检查不重复创建定时器
  t.mock.timers.tick(4999);
  await flushMicrotasks();
  assert.equal(calls.answer.length, 0);
  await watcher.checkOnce();
  assert.equal(watcher.delayedAutoSigns.size, 1);
  assert.equal(calls.notify.length, 1, '普通提醒保持去重');

  // 满 5 秒后先回读一次平台状态再提交，并弹出绿色自动签到成功卡片
  const queriesBeforeFire = calls.query.length;
  t.mock.timers.tick(1);
  await flushMicrotasks(15);
  assert.ok(calls.query.length > queriesBeforeFire, '到期提交前应先回读平台状态');
  assert.equal(calls.answer.length, 1);
  assert.equal(watcher.getStatus().activeRollcalls.length, 0);
  assert.equal(watcher.autoSigner.history()[0].state, 'success');
  assert.equal(calls.notify.filter((n) => n.autoSigned).length, 1);
  assert.equal(watcher.getStatus().autoSigning, false);
});

test('延迟 5 秒期间用户已在手机端手动签到，到期回读确认已签后零写且不误弹自动成功', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let manuallySigned = false;
  const { watcher, calls } = fixture(t, {
    config: { autoDelaySeconds: 5 },
    query: async () => [rollcall({ active: !manuallySigned, handled: manuallySigned })],
  });
  await watcher.checkOnce();
  assert.equal(calls.notify.length, 1);
  assert.equal(calls.answer.length, 0);

  manuallySigned = true;
  t.mock.timers.tick(5000);
  await flushMicrotasks(15);
  assert.equal(calls.answer.length, 0, '手动已签后绝不重复提交');
  assert.equal(calls.notify.filter((n) => n.autoSigned).length, 0, '不应误发自动签到成功通知');
  assert.equal(watcher.getStatus().activeRollcalls.length, 0);
});

test('延迟 5 秒期间点名已结束，到期回读确认过期后零写跳过', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let expired = false;
  const { watcher, calls } = fixture(t, {
    config: { autoDelaySeconds: 5 },
    query: async () => [rollcall({ active: !expired, expired })],
  });
  await watcher.checkOnce();
  expired = true;
  t.mock.timers.tick(5000);
  await flushMicrotasks(15);
  assert.equal(calls.answer.length, 0);
  assert.equal(watcher.getStatus().activeRollcalls.length, 0);
});

test('延迟等待期间暂停监听、关闭开关或停用账号均立即取消自动提交（零写）', async (t) => {
  for (const mode of ['stop', 'configOff', 'disableAccount']) {
    await t.test(mode, async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const f = fixture(t, { config: { autoDelaySeconds: 5 } });
      await f.watcher.checkOnce();
      assert.equal(f.watcher.delayedAutoSigns.size, 1);
      if (mode === 'stop') f.watcher.stop();
      if (mode === 'configOff') { f.config.autoAnswer = false; f.watcher.pruneDelayedAutoSigns(); }
      if (mode === 'disableAccount') { f.accounts[0] = { ...f.accounts[0], enabled: false }; f.watcher.pruneDelayedAutoSigns(); }
      assert.equal(f.watcher.delayedAutoSigns.size, 0);
      t.mock.timers.tick(5000);
      await flushMicrotasks(15);
      assert.equal(f.calls.answer.length, 0);
    });
  }
});

test('多账号同时检测到同一场雷达点名：均立即提醒，各账号独立 5 秒后并发自动提交', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { watcher, calls } = fixture(t, {
    config: { autoDelaySeconds: 5 },
    accounts: [
      account(),
      account({ key: 'a2', username: '202600000002', label: '测试副账号' }),
    ],
  });
  await watcher.checkOnce();
  assert.equal(calls.answer.length, 0);
  assert.equal(calls.notify.filter((n) => !n.autoSigned).length, 2, '两个账号都应立即弹出提醒');
  assert.equal(watcher.delayedAutoSigns.size, 2);

  t.mock.timers.tick(5000);
  await flushMicrotasks(20);
  assert.equal(calls.answer.length, 2);
  assert.deepEqual(new Set(calls.answer.map((c) => c.username)), new Set(['202600000001', '202600000002']));
  assert.equal(calls.notify.filter((n) => n.autoSigned).length, 2);
});

test('首次延迟提交失败后，第 2 轮重试不再叠加首次 5 秒延迟', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { watcher, calls } = fixture(t, {
    config: { autoDelaySeconds: 5 },
    answer: async () => ({ status: 200, json: { error_code: 'too_far', distance: 600 } }),
  });
  await watcher.checkOnce();
  assert.equal(calls.answer.length, 0);
  t.mock.timers.tick(5000);
  await flushMicrotasks(15);
  assert.equal(calls.answer.length, 1);
  // 首轮已有 rounds === 1，shouldDelay 应返回 false
  assert.equal(watcher.autoSigner.shouldDelay(account(), rollcall()), false);
});
