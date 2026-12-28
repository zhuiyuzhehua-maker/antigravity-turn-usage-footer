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
import { matchTurnForToolbar } from '../sidecars/footer/lib/turn-store.mjs';
import { buildCollectExpression, buildApplyExpression, buildDisposeExpression } from '../sidecars/footer/lib/page-script.mjs';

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
  });

  test('注入脚本安全红线：零 innerHTML 且语法合法', () => {
    const scripts = [buildCollectExpression(), buildApplyExpression([]), buildDisposeExpression()];
    for (const s of scripts) {
      assert.equal(/innerHTML|outerHTML|document\.write/i.test(s), false, '禁止 innerHTML 等危险 DOM 写入');
      assert.doesNotThrow(() => new Function(s));
    }
  });

  console.log(`\nSUMMARY: ${passed}/${passed} passed, 0 failed`);
} finally {
  rmSync(tempRoot, { recursive: true, force: true });
}
