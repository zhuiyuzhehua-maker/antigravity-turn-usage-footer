/**
 * @fileoverview 对话用量统计、5h/周额度占比与同行紧凑文案/悬浮详情纯计算模块（只读、无网络、无子进程、无隐私泄露）。
 */

import { existsSync, openSync, readFileSync, readSync, closeSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** 兜底单价表（单位：USD / 1M tokens），仅在本地定价缓存不可用时使用。 */
const FALLBACK_PRICING = Object.freeze({
  'gemini-4-helium': { input: 1.5, cache: 0.075, output: 7.5, family: 'Gemini', short: 'helium-4' },
  'gemini-helium': { input: 1.5, cache: 0.075, output: 7.5, family: 'Gemini', short: 'helium' },
  'gemini-4-hydrogen': { input: 1.5, cache: 0.075, output: 7.5, family: 'Gemini', short: 'hydrogen-4' },
  'gemini-hydrogen': { input: 1.5, cache: 0.075, output: 7.5, family: 'Gemini', short: 'hydrogen' },
  'gemini-4-neon': { input: 3, cache: 0.15, output: 15, family: 'Gemini', short: 'neon-4' },
  'gemini-neon': { input: 3, cache: 0.15, output: 15, family: 'Gemini', short: 'neon' },
  'gemini-4-carbon': { input: 4, cache: 0.2, output: 20, family: 'Gemini', short: 'carbon-4' },
  'gemini-carbon': { input: 4, cache: 0.2, output: 20, family: 'Gemini', short: 'carbon' },
  'claude-opus-4-6-thinking': { input: 5, cache: 0.5, output: 25, family: 'Claude', short: 'opus' },
  'claude-sonnet-4-6': { input: 3, cache: 0.3, output: 15, family: 'Claude', short: 'sonnet' },
});

const MAX_TRANSCRIPT_TAIL_BYTES = 4 * 1024 * 1024;
const MAX_JSON_BYTES = 4 * 1024 * 1024;

function readJsonSafe(filePath) {
  try {
    if (!filePath || !existsSync(filePath)) return null;
    const st = statSync(filePath);
    if (!st.isFile() || st.size <= 0 || st.size > MAX_JSON_BYTES) return null;
    const raw = readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function readTranscriptTailLines(transcriptPath, maxBytes = MAX_TRANSCRIPT_TAIL_BYTES) {
  if (!transcriptPath || typeof transcriptPath !== 'string') return [];
  try {
    if (!existsSync(transcriptPath)) return [];
    const st = statSync(transcriptPath);
    if (!st.isFile() || st.size <= 0) return [];
    let text = '';
    if (st.size <= maxBytes) {
      text = readFileSync(transcriptPath, 'utf8');
    } else {
      const fd = openSync(transcriptPath, 'r');
      try {
        const start = st.size - maxBytes;
        const buf = Buffer.allocUnsafe(maxBytes);
        const bytesRead = readSync(fd, buf, 0, maxBytes, start);
        text = buf.subarray(0, bytesRead).toString('utf8');
        const firstNewline = text.indexOf('\n');
        if (firstNewline >= 0) text = text.slice(firstNewline + 1);
      } finally {
        closeSync(fd);
      }
    }
    const out = [];
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const obj = JSON.parse(trimmed);
        if (obj && typeof obj === 'object') out.push(obj);
      } catch {
        // 忽略尾部半行
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function normalizePricingCatalog(rawCatalog, nowMs = Date.now()) {
  const models = {};
  for (const [id, entry] of Object.entries(FALLBACK_PRICING)) {
    models[id] = { id, ...entry };
  }
  const source = rawCatalog?.pricing && typeof rawCatalog.pricing === 'object'
    ? rawCatalog.pricing
    : rawCatalog?.models && typeof rawCatalog.models === 'object'
      ? rawCatalog.models
      : null;
  if (!source) return models;

  for (const [rawId, entry] of Object.entries(source)) {
    if (!entry || typeof entry !== 'object') continue;
    let input = Number(entry.input);
    let cache = Number(entry.cache);
    let output = Number(entry.output);
    if (Array.isArray(entry.phases) && entry.phases.length > 0) {
      const matched = entry.phases.find((ph) => {
        const fromOk = !ph?.fromMs || nowMs >= Number(ph.fromMs);
        const untilOk = !ph?.untilMs || nowMs < Number(ph.untilMs);
        return fromOk && untilOk;
      });
      if (matched) {
        if (Number.isFinite(Number(matched.input))) input = Number(matched.input);
        if (Number.isFinite(Number(matched.cache))) cache = Number(matched.cache);
        if (Number.isFinite(Number(matched.output))) output = Number(matched.output);
      }
    }
    if (!Number.isFinite(input) || !Number.isFinite(output)) continue;
    models[rawId.toLowerCase()] = {
      id: rawId,
      input: Math.max(0, input),
      cache: Number.isFinite(cache) && cache >= 0 ? cache : input * 0.1,
      output: Math.max(0, output),
      family: typeof entry.family === 'string' ? entry.family : '',
      short: typeof entry.short === 'string' ? entry.short : '',
    };
  }
  return models;
}

export function loadPricingModels({ homeDir = homedir(), env = process.env, nowMs = Date.now() } = {}) {
  const geminiBase = String(env?.ANTIGRAVITY_GEMINI_DIR || '').trim() || join(homeDir, '.gemini');
  const candidates = [
    join(geminiBase, 'antigravity', 'sidecar_data', 'usage-monitor', 'panel', 'data', 'remote_pricing_cache.json'),
    join(geminiBase, 'config', 'plugins', 'usage-monitor', 'pricing-catalog.json'),
  ];
  for (const p of candidates) {
    const raw = readJsonSafe(p);
    if (raw) {
      return { models: normalizePricingCatalog(raw, nowMs), source: p.endsWith('remote_pricing_cache.json') ? 'remote-cache' : 'catalog' };
    }
  }
  return { models: normalizePricingCatalog(null, nowMs), source: 'fallback' };
}

export function inferQuotaPool(modelName, priceEntry = null) {
  const family = String(priceEntry?.family || '').toLowerCase();
  const id = String(modelName || '').toLowerCase();
  if (family === 'gemini' || /gemini|orchestrator-(?:carbon|neon|argon|worker-neon)/.test(id)) return 'Gemini';
  if (family === 'claude' || family === 'openai' || family === 'gpt' || /claude|opus|sonnet|gpt|o[134]-/.test(id)) return 'Claude & GPT';
  return 'Gemini';
}

export function findModelPrice(modelName, pricingModels) {
  const raw = String(modelName || '').trim().toLowerCase();
  if (!raw || !pricingModels) return null;

  const stripped = raw.replace(/^models\//, '').replace(/\s*\([^)]*\)\s*$/, '').trim();
  const hyphenated = stripped.replace(/\s+/g, '-');
  for (const k of [raw, stripped, hyphenated]) {
    if (pricingModels[k]) return pricingModels[k];
  }

  const base = hyphenated.replace(/-(?:xhigh|max|high|medium|low|tiered|preview)$/, '');
  if (pricingModels[base]) return pricingModels[base];

  const elemMatch = /^gemini-(?:4-)?(argon|carbon|neon|hydrogen|helium|helix)\b/.exec(base);
  if (elemMatch) {
    const elem = elemMatch[1];
    for (const candidate of [`gemini-4-${elem}`, `gemini-${elem}`]) {
      if (pricingModels[candidate]) return pricingModels[candidate];
    }
  }
  return null;
}

export function loadQuotaRates({ homeDir = homedir(), env = process.env } = {}) {
  const geminiBase = String(env?.ANTIGRAVITY_GEMINI_DIR || '').trim() || join(homeDir, '.gemini');
  const filePath = join(geminiBase, 'antigravity', 'sidecar_data', 'usage-monitor', 'panel', 'data', 'quota_reservation_state.json');
  const raw = readJsonSafe(filePath);
  const best = {};
  if (!raw?.buckets || typeof raw.buckets !== 'object') return best;

  for (const [rawKey, bucket] of Object.entries(raw.buckets)) {
    if (!bucket || typeof bucket !== 'object') continue;
    const rate = Number(bucket.ratePctPerUsd);
    const samples = Number(bucket.rateSamples || 0);
    if (!Number.isFinite(rate) || rate <= 0) continue;

    const parts = String(rawKey).split('::');
    if (parts.length < 4) continue;
    const isLocal = parts[0] === 'local';
    const windowKey = parts[parts.length - 1];
    const poolKey = parts[parts.length - 2];
    if (windowKey !== '5h' && windowKey !== 'weekly') continue;

    const slot = `${poolKey}::${windowKey}`;
    const score = (isLocal ? 100000 : 0) + samples;
    const prev = best[slot];
    if (!prev || score > prev._score) {
      const modelRates = {};
      if (bucket.modelRates && typeof bucket.modelRates === 'object') {
        for (const [m, info] of Object.entries(bucket.modelRates)) {
          const mr = Number(info?.ratePctPerUsd);
          const ms = Number(info?.rateSamples || 0);
          if (Number.isFinite(mr) && mr > 0 && ms >= 3) {
            modelRates[String(m).toLowerCase()] = { ratePctPerUsd: mr, rateSamples: ms };
          }
        }
      }
      best[slot] = { ratePctPerUsd: rate, rateSamples: samples, modelRates, _score: score };
    }
  }

  const out = {};
  for (const [slot, val] of Object.entries(best)) {
    out[slot] = {
      ratePctPerUsd: val.ratePctPerUsd,
      rateSamples: val.rateSamples,
      modelRates: val.modelRates,
    };
  }
  return out;
}

export function loadLiveQuotaSnapshot({ homeDir = homedir(), env = process.env, nowMs = Date.now() } = {}) {
  const geminiBase = String(env?.ANTIGRAVITY_GEMINI_DIR || '').trim() || join(homeDir, '.gemini');
  const filePath = join(geminiBase, 'config', 'agy-capsule', 'quota-export.json');
  const raw = readJsonSafe(filePath);
  if (!raw || !Array.isArray(raw.providers)) return null;

  const nowSec = Math.floor(nowMs / 1000);
  const pools = {};
  for (const provider of raw.providers) {
    const name = String(provider?.name || '');
    const updatedAt = Number(provider?.updated_at || 0);
    if (!updatedAt || nowSec - updatedAt > 1800) continue;
    const poolKey = /claude|gpt/i.test(name) ? 'Claude & GPT' : /gemini/i.test(name) ? 'Gemini' : name;
    if (!Array.isArray(provider?.windows)) continue;
    const winMap = {};
    for (const w of provider.windows) {
      const label = w?.label === '5h' ? '5h' : w?.label === 'Week' ? 'weekly' : '';
      const usedPct = Number(w?.used_percentage);
      const resetsAt = Number(w?.resets_at || 0);
      if (!label || !Number.isFinite(usedPct)) continue;
      if (resetsAt && resetsAt <= nowSec) continue;
      winMap[label] = {
        usedPct: Math.max(0, Math.min(100, usedPct)),
        remainingPct: Math.max(0, Math.min(100, Math.round((100 - usedPct) * 10) / 10)),
        updatedAt,
      };
    }
    if (Object.keys(winMap).length > 0) pools[poolKey] = winMap;
  }
  return Object.keys(pools).length > 0 ? pools : null;
}

function parseIsoMs(value) {
  if (typeof value !== 'string' || !value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function buildTurnSummary(userStep, turnSteps, turnIndex, nowMs) {
  const responses = turnSteps.filter((s) => s?.type === 'PLANNER_RESPONSE');
  if (responses.length === 0) return null;

  const lastResponse = responses[responses.length - 1];
  const firstResponse = responses[0];
  const hasToolCalls = Array.isArray(lastResponse?.tool_calls) && lastResponse.tool_calls.length > 0;
  const isFinal = !hasToolCalls;

  let inputTokens = 0;
  let cacheReadTokens = 0;
  let outputTokens = 0;
  let toolCallCount = 0;
  const perModel = {};

  for (const r of responses) {
    const inp = Math.max(0, Number(r.input_tokens || 0));
    const cac = Math.max(0, Number(r.cache_read_tokens || 0));
    const out = Math.max(0, Number(r.output_tokens || 0));
    const model = String(r.model || 'unknown').trim() || 'unknown';
    inputTokens += inp;
    cacheReadTokens += cac;
    outputTokens += out;
    if (Array.isArray(r.tool_calls)) toolCallCount += r.tool_calls.length;
    if (!perModel[model]) {
      perModel[model] = { calls: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0 };
    }
    perModel[model].calls += 1;
    perModel[model].inputTokens += inp;
    perModel[model].cacheReadTokens += cac;
    perModel[model].outputTokens += out;
  }

  const userMs = parseIsoMs(userStep?.created_at);
  const firstRespMs = parseIsoMs(firstResponse?.created_at);
  const endRespMs = parseIsoMs(lastResponse?.created_at);
  const lastStepMs = parseIsoMs(turnSteps[turnSteps.length - 1]?.created_at) ?? endRespMs;
  const wallEnd =
    endRespMs !== null && lastStepMs !== null
      ? Math.max(endRespMs, lastStepMs)
      : endRespMs ?? lastStepMs ?? nowMs;
  const wallClockSec = userMs !== null && wallEnd !== null ? Math.max(0, (wallEnd - userMs) / 1000) : null;

  return {
    turnIndex,
    turnStartStepIndex: Number.isFinite(Number(userStep?.step_index)) ? Number(userStep.step_index) : 0,
    lastResponseStepIndex: Number.isFinite(Number(lastResponse?.step_index)) ? Number(lastResponse.step_index) : 0,
    userCreatedSec: userMs !== null ? Math.floor(userMs / 1000) : null,
    firstResponseSec: firstRespMs !== null ? Math.floor(firstRespMs / 1000) : null,
    lastResponseSec: endRespMs !== null ? Math.floor(endRespMs / 1000) : null,
    isFinal,
    calls: responses.length,
    toolCallCount,
    inputTokens,
    cacheReadTokens,
    outputTokens,
    totalTokens: inputTokens + cacheReadTokens + outputTokens,
    wallClockSec: wallClockSec !== null && wallClockSec < 86_400 ? wallClockSec : null,
    perModel,
    lastContextTokens: Math.max(0, Number(lastResponse?.input_tokens || 0)) + Math.max(0, Number(lastResponse?.cache_read_tokens || 0)),
  };
}

/**
 * 提取 transcript 中全部轮次及全对话累计。
 */
export function extractAllTurns(steps, nowMs = Date.now()) {
  if (!Array.isArray(steps) || steps.length === 0) return { turns: [], conv: null };

  const userPositions = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s?.type === 'USER_INPUT' || s?.source === 'USER_EXPLICIT') {
      userPositions.push(i);
    }
  }
  if (userPositions.length === 0) return { turns: [], conv: null };

  const turns = [];
  for (let t = 0; t < userPositions.length; t++) {
    const start = userPositions[t];
    const end = t + 1 < userPositions.length ? userPositions[t + 1] : steps.length;
    const summary = buildTurnSummary(steps[start], steps.slice(start + 1, end), t, nowMs);
    if (summary) turns.push(summary);
  }

  let convCalls = 0;
  let convInput = 0;
  let convCache = 0;
  let convOutput = 0;
  const convPerModel = {};
  for (const s of steps) {
    if (s?.type !== 'PLANNER_RESPONSE') continue;
    const inp = Math.max(0, Number(s.input_tokens || 0));
    const cac = Math.max(0, Number(s.cache_read_tokens || 0));
    const out = Math.max(0, Number(s.output_tokens || 0));
    const model = String(s.model || 'unknown').trim() || 'unknown';
    convCalls += 1;
    convInput += inp;
    convCache += cac;
    convOutput += out;
    if (!convPerModel[model]) {
      convPerModel[model] = { calls: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0 };
    }
    convPerModel[model].calls += 1;
    convPerModel[model].inputTokens += inp;
    convPerModel[model].cacheReadTokens += cac;
    convPerModel[model].outputTokens += out;
  }

  return {
    turns,
    conv: convCalls > 0
      ? {
          calls: convCalls,
          inputTokens: convInput,
          cacheReadTokens: convCache,
          outputTokens: convOutput,
          totalTokens: convInput + convCache + convOutput,
          perModel: convPerModel,
        }
      : null,
  };
}

export function extractLatestTurn(steps, nowMs = Date.now()) {
  const { turns, conv } = extractAllTurns(steps, nowMs);
  if (turns.length === 0) return null;
  return { ...turns[turns.length - 1], conv };
}

function resolveModelRate(rateEntry, modelName) {
  if (!rateEntry) return null;
  const m = String(modelName || '').toLowerCase();
  for (const [k, info] of Object.entries(rateEntry.modelRates || {})) {
    const tokens = k.replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((t) => t.length >= 3 && t !== 'gemini');
    if (tokens.length > 0 && tokens.every((t) => m.includes(t))) return info;
  }
  return { ratePctPerUsd: rateEntry.ratePctPerUsd, rateSamples: rateEntry.rateSamples };
}

function computeModelMapCostAndPct(perModel, pricingModels, quotaRates) {
  let totalCostUsd = 0;
  let pricedCalls = 0;
  let pct5h = 0;
  let pctWeekly = 0;
  let has5hRate = false;
  let hasWeeklyRate = false;
  let sample5h = 0;
  let sampleWeekly = 0;
  const poolsUsed = new Set();

  for (const [modelName, stats] of Object.entries(perModel || {})) {
    const price = findModelPrice(modelName, pricingModels);
    const pool = inferQuotaPool(modelName, price);
    poolsUsed.add(pool);
    if (!price) continue;

    const costUsd =
      (stats.inputTokens * price.input +
        stats.cacheReadTokens * price.cache +
        stats.outputTokens * price.output) /
      1_000_000;
    totalCostUsd += costUsd;
    pricedCalls += stats.calls;

    const r5 = resolveModelRate(quotaRates?.[`${pool}::5h`], modelName);
    if (r5?.ratePctPerUsd > 0) {
      pct5h += costUsd * r5.ratePctPerUsd;
      has5hRate = true;
      sample5h = Math.max(sample5h, r5.rateSamples || 0);
    }
    const rw = resolveModelRate(quotaRates?.[`${pool}::weekly`], modelName);
    if (rw?.ratePctPerUsd > 0) {
      pctWeekly += costUsd * rw.ratePctPerUsd;
      hasWeeklyRate = true;
      sampleWeekly = Math.max(sampleWeekly, rw.rateSamples || 0);
    }
  }

  return {
    totalCostUsd,
    priced: pricedCalls > 0,
    pct5h: has5hRate ? pct5h : null,
    pctWeekly: hasWeeklyRate ? pctWeekly : null,
    sample5h,
    sampleWeekly,
    pool: poolsUsed.has('Gemini') ? 'Gemini' : [...poolsUsed][0] || 'Gemini',
  };
}

export function computeTurnQuotaUsage(turn, { pricingModels, quotaRates, liveQuota = null, dbTelemetry = null, dbTurnOverride = null, convOverride = null } = {}) {
  if (!turn) return null;

  const turnPricing = computeModelMapCostAndPct(turn.perModel, pricingModels, quotaRates);
  const convSource = dbTelemetry?.conv?.totalTokens >= (convOverride?.totalTokens ?? turn.conv?.totalTokens ?? 0)
    ? dbTelemetry.conv
    : (convOverride ?? turn.conv);
  const convPricing = convSource ? computeModelMapCostAndPct(convSource.perModel, pricingModels, quotaRates) : null;

  const primaryPool = turnPricing.pool;
  const live = liveQuota?.[primaryPool] || null;
  const cacheDenominator = turn.inputTokens + turn.cacheReadTokens;
  const cacheHitPct = cacheDenominator > 0 ? (turn.cacheReadTokens / cacheDenominator) * 100 : null;

  const dbTurn = dbTurnOverride !== undefined ? dbTurnOverride : (dbTelemetry?.turn || null);
  const contextTokens = dbTurn?.latestContextTokens || dbTelemetry?.latestContextTokens || turn.lastContextTokens || 0;
  const maxContextTokens = dbTurn?.maxContextTokens || dbTelemetry?.maxContextTokens || 0;
  const contextPct = maxContextTokens > 0 && contextTokens > 0 ? Math.min(100, (contextTokens / maxContextTokens) * 100) : null;

  return {
    turnIndex: turn.turnIndex ?? 0,
    userCreatedSec: turn.userCreatedSec ?? null,
    firstResponseSec: turn.firstResponseSec ?? null,
    lastResponseSec: turn.lastResponseSec ?? null,
    calls: turn.calls,
    toolCallCount: turn.toolCallCount || 0,
    inputTokens: turn.inputTokens,
    cacheReadTokens: turn.cacheReadTokens,
    outputTokens: turn.outputTokens,
    thinkingTokens: dbTurn?.thinkingTokens ?? null,
    replyTokens: dbTurn?.replyTokens ?? null,
    totalTokens: turn.totalTokens,
    cacheHitPct,
    wallClockSec: turn.wallClockSec ?? null,
    totalStreamSec: dbTurn?.totalStreamSec ?? null,
    avgTps: dbTurn?.avgTps ?? null,
    lastTps: dbTurn?.lastTps ?? null,
    avgTtftSec: dbTurn?.avgTtftSec ?? null,
    lastTtftSec: dbTurn?.lastTtftSec ?? null,
    contextTokens,
    maxContextTokens,
    contextPct,
    compactions: dbTelemetry?.compactions ?? 0,
    totalCostUsd: turnPricing.totalCostUsd,
    priced: turnPricing.priced,
    pool: primaryPool,
    pct5h: turnPricing.pct5h,
    pctWeekly: turnPricing.pctWeekly,
    sample5h: turnPricing.sample5h,
    sampleWeekly: turnPricing.sampleWeekly,
    modelNames: Object.keys(turn.perModel || {}),
    conv: convSource
      ? {
          calls: convSource.calls,
          totalTokens: convSource.totalTokens,
          costUsd: convPricing?.totalCostUsd ?? null,
          pct5h: convPricing?.pct5h ?? null,
          pctWeekly: convPricing?.pctWeekly ?? null,
        }
      : null,
    liveRemaining5h: live?.['5h']?.remainingPct ?? null,
    liveRemainingWeekly: live?.weekly?.remainingPct ?? null,
  };
}

function fmtTok(n) {
  const num = Number(n || 0);
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(Math.round(num));
}

function fmtPct(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '--';
  if (v > 0 && v < 0.01) return '<0.01%';
  return `${v.toFixed(2)}%`;
}

function fmtDur(sec) {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec < 0) return '';
  if (sec >= 60) {
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return `${m}m${s}s`;
  }
  return sec >= 10 ? `${sec.toFixed(0)}s` : `${sec.toFixed(1)}s`;
}

/**
 * 生成与 Antigravity 底部 `1m ago` 完全同字号同色同行的超精简单行文本 + 悬浮详情表格。
 */
export function formatInlineFooterData(usage) {
  if (!usage) return null;

  const bits = [
    `${fmtTok(usage.totalTokens)} (入${fmtTok(usage.inputTokens)}/缓${fmtTok(usage.cacheReadTokens)}/出${fmtTok(usage.outputTokens)})`,
  ];

  if (usage.cacheHitPct !== null) {
    bits.push(`命中${usage.cacheHitPct.toFixed(1)}%`);
  }

  if (usage.priced && (usage.pct5h !== null || usage.pctWeekly !== null)) {
    const q = [];
    if (usage.pct5h !== null) q.push(`5h ${fmtPct(usage.pct5h)}`);
    if (usage.pctWeekly !== null) q.push(`周 ${fmtPct(usage.pctWeekly)}`);
    bits.push(q.join(' · '));
  } else if (usage.priced) {
    bits.push(`≈ $${usage.totalCostUsd.toFixed(3)}`);
  }

  if (usage.avgTps !== null) bits.push(`${usage.avgTps.toFixed(1)} tok/s`);
  if (usage.wallClockSec !== null) bits.push(fmtDur(usage.wallClockSec));

  const outDetail =
    usage.thinkingTokens !== null && usage.replyTokens !== null && (usage.thinkingTokens > 0 || usage.replyTokens > 0)
      ? `${fmtTok(usage.outputTokens)} (思考 ${fmtTok(usage.thinkingTokens)} / 回复 ${fmtTok(usage.replyTokens)})`
      : fmtTok(usage.outputTokens);
  const hitDetail = usage.cacheHitPct !== null ? ` (命中 ${usage.cacheHitPct.toFixed(1)}%)` : '';
  const rows = [
    ['本次用量', `${fmtTok(usage.totalTokens)} tokens${usage.priced ? ` (≈ $${usage.totalCostUsd.toFixed(3)})` : ''}`],
    ['输入 / 缓存', `${fmtTok(usage.inputTokens)} / ${fmtTok(usage.cacheReadTokens)}${hitDetail}`],
    ['输出', outDetail],
  ];

  if (usage.priced && (usage.pct5h !== null || usage.pctWeekly !== null)) {
    rows.push(['额度占比', `5h ${fmtPct(usage.pct5h)} · 周 ${fmtPct(usage.pctWeekly)}`]);
  } else if (usage.priced) {
    rows.push(['额度占比', `${usage.pool} 暂无校准样本`]);
  }

  const speedParts = [];
  if (usage.avgTps !== null) speedParts.push(`均速 ${usage.avgTps.toFixed(1)} tok/s`);
  if (usage.avgTtftSec !== null) speedParts.push(`首字 ${usage.avgTtftSec.toFixed(1)}s`);
  if (speedParts.length > 0) rows.push(['速度 / 首字', speedParts.join(' · ')]);

  const callParts = [`${usage.calls} 次调用`];
  if (usage.toolCallCount > 0) callParts.push(`${usage.toolCallCount} 次工具`);
  if (usage.wallClockSec !== null) callParts.push(`耗时 ${fmtDur(usage.wallClockSec)}`);
  rows.push(['执行', callParts.join(' · ')]);

  if (usage.contextTokens > 0) {
    const ctx = usage.maxContextTokens > 0
      ? `${fmtTok(usage.contextTokens)} / ${fmtTok(usage.maxContextTokens)}${usage.contextPct !== null ? ` (${usage.contextPct.toFixed(1)}%)` : ''}`
      : fmtTok(usage.contextTokens);
    rows.push(['上下文', usage.compactions > 0 ? `${ctx} · 压缩 ${usage.compactions} 次` : ctx]);
  }

  if (usage.conv && usage.conv.totalTokens > usage.totalTokens) {
    const convQ = usage.conv.pct5h !== null && usage.conv.pctWeekly !== null
      ? ` · 5h ${fmtPct(usage.conv.pct5h)} / 周 ${fmtPct(usage.conv.pctWeekly)}`
      : '';
    rows.push(['全对话累计', `${fmtTok(usage.conv.totalTokens)}${convQ}`]);
  }

  if (usage.liveRemaining5h !== null || usage.liveRemainingWeekly !== null) {
    const rem = [];
    if (usage.liveRemaining5h !== null) rem.push(`5h ${usage.liveRemaining5h.toFixed(1)}%`);
    if (usage.liveRemainingWeekly !== null) rem.push(`周 ${usage.liveRemainingWeekly.toFixed(1)}%`);
    rows.push(['当前剩余', rem.join(' · ')]);
  }

  if (usage.modelNames?.length > 0) {
    rows.push(['模型', usage.modelNames.join(', ')]);
  }

  return {
    text: `· ${bits.join(' · ')}`,
    tooltipRows: rows,
    firstResponseSec: usage.firstResponseSec,
    lastResponseSec: usage.lastResponseSec,
    userCreatedSec: usage.userCreatedSec,
    turnIndex: usage.turnIndex,
  };
}

/**
 * 保留纯文本预览函数（供命令行工具使用）。
 */
export function formatUsageFooterMarkdown(usage) {
  const inline = formatInlineFooterData(usage);
  return inline ? inline.text : '';
}
