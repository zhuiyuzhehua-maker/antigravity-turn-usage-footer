/**
 * @fileoverview turn-usage-footer 隔离单元与集成测试（独立临时目录，不触碰真实用户数据）。
 */

import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  computeTurnQuotaUsage,
  extractAllTurns,
  findModelPrice,
  formatInlineFooterData,
  loadLiveQuotaSnapshot,
  loadPricingModels,
  loadQuotaRates,
  normalizePricingCatalog,
} from '../scripts/usage-calc.mjs';
import { readConversationDbAllTurns } from '../scripts/conv-db.mjs';
import { createTurnStore, matchTurnForToolbar } from '../sidecars/footer/lib/turn-store.mjs';
import {
  buildApplyExpression,
  buildClearFootersExpression,
  buildCollectComposersExpression,
  buildCollectExpression,
  buildCompactApplyExpression,
  buildDisposeExpression,
} from '../sidecars/footer/lib/page-script.mjs';

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

function encodeVarint(num) {
  const bytes = [];
  let n = num >>> 0;
  while (n >= 0x80) {
    bytes.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  bytes.push(n);
  return Buffer.from(bytes);
}
function pbVarint(field, val) {
  return Buffer.concat([encodeVarint((field << 3) | 0), encodeVarint(val)]);
}
function pbBytes(field, buf) {
  return Buffer.concat([encodeVarint((field << 3) | 2), encodeVarint(buf.length), buf]);
}

const tempRoot = mkdtempSync(join(tmpdir(), 'turn-usage-footer-test-'));
try {
  const fakeGemini = join(tempRoot, '.gemini');
  const umData = join(fakeGemini, 'antigravity', 'sidecar_data', 'usage-monitor', 'panel', 'data');
  const capDir = join(fakeGemini, 'config', 'agy-capsule');
  const convDir = join(fakeGemini, 'antigravity', 'conversations');
  mkdirSync(umData, { recursive: true });
  mkdirSync(capDir, { recursive: true });
  mkdirSync(convDir, { recursive: true });

  const nowMs = Date.UTC(2026, 11, 27, 6, 0, 0);
  const nowSec = Math.floor(nowMs / 1000);

  writeFileSync(
    join(umData, 'remote_pricing_cache.json'),
    JSON.stringify({
      pricing: {
        'gemini-4-helium-high': { input: 1.5, cache: 0.075, output: 7.5, family: 'Gemini', short: 'helium-4-high' },
        'gemini-4-carbon-high': {
          input: 2,
          cache: 0.1,
          output: 10,
          family: 'Gemini',
          short: 'carbon-4-high',
          phases: [
            { untilMs: Date.UTC(2026, 11, 1), input: 2, cache: 0.1, output: 10 },
            { fromMs: Date.UTC(2026, 11, 1), input: 4, cache: 0.2, output: 20 },
          ],
        },
        'claude-sonnet-4-6': { input: 3, cache: 0.3, output: 15, family: 'Claude', short: 'sonnet' },
      },
    }),
    'utf8'
  );

  writeFileSync(
    join(umData, 'quota_reservation_state.json'),
    JSON.stringify({
      buckets: {
        'local::secret-user@example.com::Gemini::5h': {
          ratePctPerUsd: 3.3333,
          rateSamples: 60,
          modelRates: { 'Gemini Helium': { ratePctPerUsd: 3.3333, rateSamples: 50 } },
        },
        'local::secret-user@example.com::Gemini::weekly': {
          ratePctPerUsd: 0.8333,
          rateSamples: 35,
          modelRates: { 'Gemini Helium': { ratePctPerUsd: 0.8333, rateSamples: 30 } },
        },
        'local::secret-user@example.com::Claude & GPT::5h': { ratePctPerUsd: null, rateSamples: 0 },
      },
    }),
    'utf8'
  );

  writeFileSync(
    join(capDir, 'quota-export.json'),
    JSON.stringify({
      providers: [
        {
          name: 'Antigravity (Gemini)',
          updated_at: nowSec - 10,
          windows: [
            { label: '5h', used_percentage: 27.5, resets_at: nowSec + 3600 },
            { label: 'Week', used_percentage: 15.2, resets_at: nowSec + 86400 },
          ],
        },
      ],
    }),
    'utf8'
  );

  const env = { ANTIGRAVITY_GEMINI_DIR: fakeGemini };

  test('定价分阶段解析与模型归一化', () => {
    const { models, source } = loadPricingModels({ env, nowMs });
    assert.equal(source, 'remote-cache');
    assert.equal(findModelPrice('gemini-4-carbon-high', models)?.input, 4);
    assert.equal(findModelPrice('gemini-helium-high', models)?.input, 1.5);
    const before = normalizePricingCatalog(
      JSON.parse(readFileSync(join(umData, 'remote_pricing_cache.json'), 'utf8')),
      Date.UTC(2026, 10, 15)
    );
    assert.equal(findModelPrice('gemini-4-carbon-high', before)?.input, 2);
  });

  test('校准系数脱敏与无校准池诚实降级', () => {
    const rates = loadQuotaRates({ env });
    assert.equal(JSON.stringify(rates).includes('secret-user'), false);
    assert.equal(rates['Claude & GPT::5h'], undefined);
  });

  test('实时剩余额度加载与过期过滤', () => {
    const live = loadLiveQuotaSnapshot({ env, nowMs });
    assert.equal(live?.Gemini?.['5h']?.remainingPct, 72.5);
    assert.equal(loadLiveQuotaSnapshot({ env, nowMs: nowMs + 3600 * 1000 }), null);
  });

  test('多轮 transcript 提取与精确时间区间匹配', () => {
    const steps = [
      { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-27T05:50:00Z' },
      { step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-12-27T05:50:10Z', model: 'gemini-helium-high', input_tokens: 10000, cache_read_tokens: 20000, output_tokens: 500 },
      { step_index: 5, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-27T05:58:00Z' },
      { step_index: 6, type: 'PLANNER_RESPONSE', created_at: '2026-12-27T05:58:15Z', model: 'gemini-helium-high', input_tokens: 12000, cache_read_tokens: 40000, output_tokens: 1000, tool_calls: [{ name: 'read_file' }] },
      { step_index: 8, type: 'PLANNER_RESPONSE', created_at: '2026-12-27T05:58:50Z', model: 'gemini-helium-high', input_tokens: 8000, cache_read_tokens: 50000, output_tokens: 1500 },
    ];
    const { turns, conv } = extractAllTurns(steps, nowMs);
    assert.equal(turns.length, 2);
    assert.equal(turns[0].totalTokens, 30500);
    assert.equal(turns[1].calls, 2);
    assert.equal(turns[1].toolCallCount, 1);
    assert.equal(conv.calls, 3);

    const matched0 = matchTurnForToolbar({
      firstSec: Math.floor(Date.parse('2026-12-27T05:50:05Z') / 1000),
      lastSec: Math.floor(Date.parse('2026-12-27T05:50:12Z') / 1000),
      domIdx: 0,
    }, turns, 2);
    assert.equal(matched0?.turnIndex, 0);

    const matched1 = matchTurnForToolbar({
      firstSec: Math.floor(Date.parse('2026-12-27T05:58:12Z') / 1000),
      lastSec: Math.floor(Date.parse('2026-12-27T05:58:55Z') / 1000),
      domIdx: 1,
    }, turns, 2);
    assert.equal(matched1?.turnIndex, 1);
  });

  test('原生 DB 多轮分组解码（含 10 字节负数 varint -1 回归）', () => {
    const dbPath = join(convDir, 'conv_multi_1234.db');
    const db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_type INTEGER, status INTEGER)');
    db.exec('CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB)');
    db.prepare('INSERT INTO steps VALUES (0, 14, 3)').run();
    db.prepare('INSERT INTO steps VALUES (2, 23, 3)').run();
    db.prepare('INSERT INTO steps VALUES (10, 14, 3)').run();

    const makeRow = (stepIdx, inp, cache, out, think, reply, secStream) => {
      const usageBuf = Buffer.concat([pbVarint(2, inp), pbVarint(3, out), pbVarint(5, cache), pbVarint(9, think), pbVarint(10, reply)]);
      const ttftBuf = Buffer.concat([pbVarint(1, 2), pbVarint(2, 0)]);
      const streamBuf = Buffer.concat([pbVarint(1, secStream), pbVarint(2, 0)]);
      const m10 = pbVarint(4, 512000);
      const negOne = Buffer.from([0x10, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01]);
      const m9 = Buffer.concat([negOne, pbBytes(10, m10)]);
      const m1 = Buffer.concat([pbBytes(4, usageBuf), pbBytes(9, m9), pbBytes(11, ttftBuf), pbBytes(12, streamBuf), pbBytes(21, Buffer.from('Gemini Helium (High)', 'utf8'))]);
      return Buffer.concat([pbBytes(1, m1), pbVarint(2, stepIdx)]);
    };
    db.prepare('INSERT INTO gen_metadata VALUES (0, ?)').run(makeRow(1, 5000, 10000, 1000, 400, 600, 10));
    db.prepare('INSERT INTO gen_metadata VALUES (1, ?)').run(makeRow(11, 10000, 50000, 2000, 1200, 800, 20));
    db.close();

    const all = readConversationDbAllTurns(dbPath);
    assert.equal(all?.compactions, 1);
    assert.equal(all?.maxContextTokens, 512000);
    assert.equal(all?.turns.length, 2);
    assert.equal(all?.turns[0].turnIndex, 0);
    assert.equal(all?.turns[0].avgTps, 100);
    assert.equal(all?.turns[1].turnIndex, 1);
    assert.equal(all?.turns[1].thinkingTokens, 1200);
  });

  test('同行超精简文案格式与悬浮明细行完整且无多余 Markdown/Emoji', () => {
    const { models } = loadPricingModels({ env, nowMs });
    const rates = loadQuotaRates({ env });
    const live = loadLiveQuotaSnapshot({ env, nowMs });
    const turn = {
      turnIndex: 1,
      calls: 13,
      toolCallCount: 20,
      inputTokens: 153100,
      cacheReadTokens: 717600,
      outputTokens: 17600,
      totalTokens: 888300,
      wallClockSec: 157,
      perModel: { 'gemini-helium-high': { calls: 13, inputTokens: 153100, cacheReadTokens: 717600, outputTokens: 17600 } },
    };
    const dbTurn = {
      thinkingTokens: 6800,
      replyTokens: 10800,
      avgTps: 307.8,
      avgTtftSec: 7.4,
      latestContextTokens: 78200,
      maxContextTokens: 512000,
    };
    const usage = computeTurnQuotaUsage(turn, { pricingModels: models, quotaRates: rates, liveQuota: live, dbTurnOverride: dbTurn });
    const inline = formatInlineFooterData(usage);
    assert.ok(inline);
    assert.equal(inline.text.includes('`'), false, '同行纯文本不应含反引号');
    assert.equal(inline.text.includes('📊'), false, '同行纯文本不应含多余 emoji');
    assert.match(inline.text, /^· 888\.3k \(入153\.1k\/缓717\.6k\/出17\.6k\) · 命中82\.4% · 5h \d+\.\d+% · 周 \d+\.\d+% · 307\.8 tok\/s · 2m37s$/);
    const keys = inline.tooltipRows.map((r) => r[0]);
    assert.ok(keys.includes('本次用量'));
    assert.ok(keys.includes('额度占比'));
    assert.ok(keys.includes('速度 / 首字'));
    assert.ok(keys.includes('上下文'));
    assert.ok(keys.includes('当前剩余'));
    assert.equal(inline.alerts.context, null);
    assert.equal(inline.alerts.cache, null);
    assert.equal(inline.segments.map((s) => s.text).join(''), inline.text);
  });

  test('140k/200k 上下文分级预警与文案高亮片段', () => {
    const { models } = loadPricingModels({ env, nowMs });
    const rates = loadQuotaRates({ env });
    const baseTurn = {
      turnIndex: 2,
      calls: 2,
      toolCallCount: 1,
      inputTokens: 8000,
      cacheReadTokens: 280000,
      outputTokens: 1200,
      totalTokens: 289200,
      wallClockSec: 20,
      perModel: { 'gemini-helium-high': { calls: 2, inputTokens: 8000, cacheReadTokens: 280000, outputTokens: 1200 } },
    };

    // 139.9k 不触发预警
    const uSafe = computeTurnQuotaUsage(baseTurn, {
      pricingModels: models,
      quotaRates: rates,
      dbTurnOverride: { latestContextTokens: 139_900, maxContextTokens: 512_000 },
    });
    assert.equal(uSafe.contextAlert, null);
    assert.equal(formatInlineFooterData(uSafe).text.includes('上下文'), false);

    // 152.3k 触发 warn
    const uWarn = computeTurnQuotaUsage(baseTurn, {
      pricingModels: models,
      quotaRates: rates,
      dbTurnOverride: { latestContextTokens: 152_300, maxContextTokens: 512_000 },
    });
    assert.equal(uWarn.contextAlert?.level, 'warn');
    const inlineWarn = formatInlineFooterData(uWarn);
    assert.equal(inlineWarn.segments.map((s) => s.text).join(''), inlineWarn.text);
    assert.ok(inlineWarn.segments.some((s) => s.tone === 'warn' && s.text === '上下文152.3k 建议压缩'));
    const warnCtxRow = inlineWarn.tooltipRows.find((r) => r[0] === '上下文');
    assert.equal(warnCtxRow?.[2], 'warn');
    assert.ok(warnCtxRow?.[1].includes('140k'));

    // 215.4k 触发 danger
    const uDanger = computeTurnQuotaUsage(baseTurn, {
      pricingModels: models,
      quotaRates: rates,
      dbTurnOverride: { latestContextTokens: 215_400, maxContextTokens: 512_000 },
    });
    assert.equal(uDanger.contextAlert?.level, 'danger');
    const inlineDanger = formatInlineFooterData(uDanger);
    assert.equal(inlineDanger.segments.map((s) => s.text).join(''), inlineDanger.text);
    assert.ok(inlineDanger.segments.some((s) => s.tone === 'danger' && s.text === '上下文215.4k 建议换窗'));
    const dangerCtxRow = inlineDanger.tooltipRows.find((r) => r[0] === '上下文');
    assert.equal(dangerCtxRow?.[2], 'danger');
    assert.ok(dangerCtxRow?.[1].includes('200k'));
  });

  test('缓存雪崩精准识别（步级雪崩、整轮兜底）与冷启动/压缩防误报', () => {
    const { models } = loadPricingModels({ env, nowMs });
    const rates = loadQuotaRates({ env });

    const steps = [
      // Turn 0: 首轮多步正常热身（冷启动 25k + 读文件 25k + 收尾 5k，缓存一步未掉，平均命中 57.6%）-> 绝不误报
      { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-27T05:00:00Z', content: '你好' },
      { step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-12-27T05:00:05Z', model: 'gemini-helium-high', input_tokens: 25_000, cache_read_tokens: 0, output_tokens: 500, tool_calls: [{ name: 'read_file' }] },
      { step_index: 2, type: 'PLANNER_RESPONSE', created_at: '2026-12-27T05:00:10Z', model: 'gemini-helium-high', input_tokens: 25_000, cache_read_tokens: 25_000, output_tokens: 600, tool_calls: [{ name: 'read_file' }] },
      { step_index: 3, type: 'PLANNER_RESPONSE', created_at: '2026-12-27T05:00:15Z', model: 'gemini-helium-high', input_tokens: 5_000, cache_read_tokens: 50_000, output_tokens: 400 },
      // Turn 1: 正常热身到 180k
      { step_index: 4, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-27T05:01:00Z', content: '读代码' },
      { step_index: 5, type: 'PLANNER_RESPONSE', created_at: '2026-12-27T05:01:10Z', model: 'gemini-helium-high', input_tokens: 125_000, cache_read_tokens: 55_000, output_tokens: 1000 },
      // Turn 2: 停顿 10 分钟导致 180k 全量缓存失效（随后又跟 1 步高命中，整轮命中仍>50% 但步级必须抓到）
      { step_index: 6, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-27T05:11:30Z', content: '继续' },
      { step_index: 7, type: 'PLANNER_RESPONSE', created_at: '2026-12-27T05:11:40Z', model: 'gemini-helium-high', input_tokens: 182_000, cache_read_tokens: 0, output_tokens: 800, tool_calls: [{ name: 'read_file' }] },
      { step_index: 8, type: 'PLANNER_RESPONSE', created_at: '2026-12-27T05:11:50Z', model: 'gemini-helium-high', input_tokens: 4_000, cache_read_tokens: 182_000, output_tokens: 800 },
      // Turn 3: 中途切模型导致 186k 缓存失效
      { step_index: 9, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-27T05:12:00Z', content: '换模型继续' },
      { step_index: 10, type: 'PLANNER_RESPONSE', created_at: '2026-12-27T05:12:10Z', model: 'gemini-4-neon-medium', input_tokens: 188_000, cache_read_tokens: 0, output_tokens: 900 },
      // Turn 4: /compact 正常压缩回 12k -> 绝不误报
      { step_index: 11, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-27T05:13:00Z', content: '/compact' },
      { step_index: 12, type: 'PLANNER_RESPONSE', created_at: '2026-12-27T05:13:08Z', model: 'gemini-4-neon-medium', input_tokens: 12_000, cache_read_tokens: 0, output_tokens: 400 },
    ];

    const { turns } = extractAllTurns(steps, nowMs);
    assert.equal(turns.length, 5);

    // Turn 0 冷启动无告警
    const u0 = computeTurnQuotaUsage(turns[0], { pricingModels: models, quotaRates: rates });
    assert.equal(u0.cacheAlert, null);

    // Turn 2 停顿超 TTL 触发步级雪崩
    const u2 = computeTurnQuotaUsage(turns[2], { pricingModels: models, quotaRates: rates });
    assert.equal(u2.cacheMissEvents, 1);
    assert.ok(u2.cacheMissWastedTokens >= 180_000);
    assert.deepEqual(u2.cacheMissReasons, ['停顿超TTL']);
    assert.equal(u2.cacheAlert?.level, 'danger');
    const inline2 = formatInlineFooterData(u2);
    assert.equal(inline2.segments.map((s) => s.text).join(''), inline2.text);
    assert.ok(inline2.segments.some((s) => s.tone === 'danger' && s.text.includes('雪崩!')));
    const collapseRow2 = inline2.tooltipRows.find((r) => r[0] === '缓存雪崩');
    assert.equal(collapseRow2?.[2], 'danger');
    assert.ok(collapseRow2?.[1].includes('停顿超TTL'));

    // Turn 3 切模型触发雪崩
    const u3 = computeTurnQuotaUsage(turns[3], { pricingModels: models, quotaRates: rates });
    assert.deepEqual(u3.cacheMissReasons, ['切模型']);
    assert.equal(u3.cacheAlert?.level, 'danger');

    // Turn 4 正常 /compact 不误报
    const u4 = computeTurnQuotaUsage(turns[4], { pricingModels: models, quotaRates: rates });
    assert.equal(u4.cacheAlert, null);

    // 聚合兜底：无步级信息但非首轮低命中 + 高未缓存输入
    const uFallback = computeTurnQuotaUsage(
      {
        turnIndex: 3,
        calls: 2,
        inputTokens: 90_000,
        cacheReadTokens: 60_000,
        outputTokens: 1000,
        totalTokens: 151_000,
        perModel: { 'gemini-helium-high': { calls: 2, inputTokens: 90_000, cacheReadTokens: 60_000, outputTokens: 1000 } },
      },
      { pricingModels: models, quotaRates: rates }
    );
    assert.equal(uFallback.cacheAlert?.kind, 'low-hit');
    assert.equal(uFallback.cacheAlert?.level, 'danger');
  });

  test('turn-store 返回最新上下文水位供 /compact 按钮联动预警', () => {
    const store = createTurnStore({ homeDir: tempRoot, env });
    const cid = 'conv-compact-01';
    const logDir = join(fakeGemini, 'antigravity', 'brain', cid, '.system_generated', 'logs');
    mkdirSync(logDir, { recursive: true });
    writeFileSync(
      join(logDir, 'transcript.jsonl'),
      [
        JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-29T05:00:00Z', content: 'hi' }),
        JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-12-29T05:00:05Z', model: 'gemini-helium-high', input_tokens: 160_000, cache_read_tokens: 0, output_tokens: 500 }),
      ].join('\n'),
      'utf8'
    );
    const st = store.getLatestContextState(cid, nowMs);
    assert.ok(st);
    assert.equal(st.contextTokens, 160_000);
    assert.equal(st.alertLevel, 'warn');
    assert.ok(st.alertAdvice.includes('140k'));
    assert.equal(store.getLatestContextState('bad id!', nowMs), null);
  });

  test('/compact 后不复用上一轮警告，压缩节点独立显示且解除预警', () => {
    const store = createTurnStore({ homeDir: tempRoot, env });
    const cid = 'conv-compact-02';
    const logDir = join(fakeGemini, 'antigravity', 'brain', cid, '.system_generated', 'logs');
    mkdirSync(logDir, { recursive: true });
    const trFile = join(logDir, 'transcript.jsonl');

    const lines = [
      JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-30T08:15:00Z', content: '干活' }),
      JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-12-30T08:16:00Z', model: 'gemini-helium-high', input_tokens: 183_400, cache_read_tokens: 0, output_tokens: 800 }),
      JSON.stringify({ step_index: 2, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-30T08:26:51Z', content: '/compact' }),
      JSON.stringify({ step_index: 3, source: 'SYSTEM', type: 'CHECKPOINT', created_at: '2026-12-30T08:26:51Z', input_tokens: 3_100, cache_read_tokens: 183_400, output_tokens: 4_800, content: '# Resuming from a compaction' }),
    ];
    writeFileSync(trFile, lines.join('\n'), 'utf8');

    const stAfterCompact = store.getLatestContextState(cid, nowMs);
    assert.ok(stAfterCompact);
    assert.equal(stAfterCompact.compacted, true);
    assert.equal(stAfterCompact.contextTokens, 0);
    assert.equal(stAfterCompact.preCompactTokens, 183_400);
    assert.equal(stAfterCompact.alertLevel, '');
    assert.equal(stAfterCompact.compactions, 1);

    const t0Sec = Math.floor(Date.parse('2026-12-30T08:16:00Z') / 1000);
    const tcSec = Math.floor(Date.parse('2026-12-30T08:26:51Z') / 1000);
    const tUnknownSec = Math.floor(Date.parse('2026-12-30T08:35:00Z') / 1000);
    const updates = store.resolveUpdates([
      { key: `${cid}:prev`, cascadeId: cid, firstSec: t0Sec, lastSec: t0Sec, domIdx: 0 },
      { key: `${cid}:compact`, cascadeId: cid, firstSec: tcSec, lastSec: tcSec, domIdx: 1 },
      { key: `${cid}:unmatched`, cascadeId: cid, firstSec: tUnknownSec, lastSec: tUnknownSec, domIdx: 2 },
    ], nowMs);

    const uPrev = updates.find((u) => u.key === `${cid}:prev`);
    const uCompact = updates.find((u) => u.key === `${cid}:compact`);
    const uUnmatched = updates.find((u) => u.key === `${cid}:unmatched`);
    assert.ok(uPrev && uPrev.text.includes('建议压缩'));
    assert.ok(uCompact && uCompact.text.includes('已压缩上下文'));
    assert.equal(uCompact.text.includes('建议压缩'), false);
    assert.ok(uCompact.segments.some((s) => s.tone === 'ok'));
    assert.equal(uUnmatched, undefined, '时间戳不重叠的工具栏不得错配到上一轮');

    // 再发一条新消息后，自动重新测算并解除 compacted 态
    lines.push(
      JSON.stringify({ step_index: 4, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-30T08:30:00Z', content: '继续' }),
      JSON.stringify({ step_index: 5, type: 'PLANNER_RESPONSE', created_at: '2026-12-30T08:30:05Z', model: 'gemini-helium-high', input_tokens: 52_000, cache_read_tokens: 0, output_tokens: 400 }),
    );
    writeFileSync(trFile, lines.join('\n'), 'utf8');
    store.clearCache();
    const stNextTurn = store.getLatestContextState(cid, nowMs);
    assert.equal(stNextTurn.compacted, false);
    assert.equal(stNextTurn.contextTokens, 52_000);
    assert.equal(stNextTurn.alertLevel, '');
  });

  test('注入脚本安全红线：零 innerHTML 且语法合法', () => {
    const scripts = [
      buildCollectExpression(),
      buildCollectComposersExpression(),
      buildCompactApplyExpression(true, { 'abc-12345678': { contextTokens: 152_000, maxContextTokens: 512_000, contextPct: 29.7, alertLevel: 'warn', compactions: 1 } }),
      buildCompactApplyExpression(false, {}),
      buildClearFootersExpression(),
      buildApplyExpression([]),
      buildDisposeExpression(),
    ];
    for (const s of scripts) {
      assert.equal(/innerHTML|outerHTML|document\.write/i.test(s), false, '禁止 innerHTML 等危险 DOM 写入');
      assert.doesNotThrow(() => new Function(s));
    }
    const collectSrc = scripts[0];
    assert.ok(collectSrc.includes('overflow-wrap: anywhere'), '悬浮详情需支持自动换行防止溢出');
    assert.ok(collectSrc.includes('box-sizing: border-box'), '悬浮详情需启用 border-box 避免宽度溢出');
    assert.ok(collectSrc.includes('[data-mention-menu]'), 'slash 命令菜单需匹配原生 data-mention-menu');
    assert.ok(collectSrc.includes('rowTarget'), '点击需命中内部绑定 onClickCapture 的行元素');
    assert.ok(collectSrc.includes('data-uri^="slashCommand:'), '命令标签检测需匹配原生 data-uri="slashCommand:*"');
    assert.ok(collectSrc.includes('st?.compacted'), '压缩按钮需识别 compacted 状态并解除预警');
    assert.ok(collectSrc.includes('tuf-tone-ok'), '页脚需支持已压缩绿色状态样式');
  });

  console.log(`\nSUMMARY: ${passed}/${passed} passed, 0 failed`);
} finally {
  rmSync(tempRoot, { recursive: true, force: true });
}
