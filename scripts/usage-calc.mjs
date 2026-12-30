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

export const CONTEXT_WARN_TOKENS = 140_000;
export const CONTEXT_DANGER_TOKENS = 200_000;
export const CACHE_COLLAPSE_HIT_PCT = 60;
export const CACHE_COLLAPSE_MIN_INPUT = 50_000;
const CACHE_DROP_PREV_CTX = 40_000;
const CACHE_DROP_STEP_INPUT = 30_000;
const CACHE_DROP_RATIO = 0.7;
const CACHE_TTL_GAP_SEC = 180;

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

function isCompactionStep(step) {
  if (!step || typeof step !== 'object') return false;
  const t = String(step.type || '');
  if (/COMPACT|CHECKPOINT|SUMMARY/i.test(t)) return true;
  if (t === 'USER_INPUT' && typeof step.content === 'string' && /(?:^|\s)\/compact(?:\s|$)/i.test(step.content)) {
    return true;
  }
  return false;
}

function buildTurnSummary(userStep, turnSteps, turnIndex, nowMs, tracker = null) {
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
  let cacheMissEvents = 0;
  let cacheMissWastedTokens = 0;
  const cacheMissReasonSet = new Set();
  const perModel = {};

  let sawCompact = isCompactionStep(userStep);
  for (const step of turnSteps) {
    if (isCompactionStep(step)) {
      sawCompact = true;
      continue;
    }
    if (step?.type !== 'PLANNER_RESPONSE') continue;

    const inp = Math.max(0, Number(step.input_tokens || 0));
    const cac = Math.max(0, Number(step.cache_read_tokens || 0));
    const out = Math.max(0, Number(step.output_tokens || 0));
    const totalCtx = inp + cac;
    const model = String(step.model || 'unknown').trim() || 'unknown';
    const stepMs = parseIsoMs(step.created_at);

    inputTokens += inp;
    cacheReadTokens += cac;
    outputTokens += out;
    if (Array.isArray(step.tool_calls)) toolCallCount += step.tool_calls.length;
    if (!perModel[model]) {
      perModel[model] = { calls: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0 };
    }
    perModel[model].calls += 1;
    perModel[model].inputTokens += inp;
    perModel[model].cacheReadTokens += cac;
    perModel[model].outputTokens += out;

    if (tracker && tracker.prevTotalCtx >= CACHE_DROP_PREV_CTX) {
      const dropped = cac < tracker.prevTotalCtx * CACHE_DROP_RATIO && inp >= CACHE_DROP_STEP_INPUT;
      const shrunk = totalCtx < tracker.prevTotalCtx * 0.65;
      if (dropped && !sawCompact && !shrunk) {
        const wasted = Math.max(0, inp - Math.max(0, totalCtx - tracker.prevTotalCtx));
        if (wasted >= CACHE_DROP_STEP_INPUT) {
          cacheMissEvents += 1;
          cacheMissWastedTokens += wasted;
          const gapSec = tracker.prevRespMs !== null && stepMs !== null ? (stepMs - tracker.prevRespMs) / 1000 : null;
          if (tracker.prevModel && tracker.prevModel !== model) {
            cacheMissReasonSet.add('切模型');
          } else if (gapSec !== null && gapSec >= CACHE_TTL_GAP_SEC) {
            cacheMissReasonSet.add('停顿超TTL');
          } else {
            cacheMissReasonSet.add('中途失效');
          }
        }
      }
    }

    if (tracker) {
      tracker.prevTotalCtx = totalCtx;
      tracker.prevModel = model;
      tracker.prevRespMs = stepMs;
    }
    sawCompact = false;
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
    cacheMissEvents,
    cacheMissWastedTokens,
    cacheMissReasons: [...cacheMissReasonSet],
    cacheMissTracked: Boolean(tracker),
  };
}

/**
 * 提取 transcript 中全部普通轮次、压缩节点及全对话累计。
 */
export function extractAllTurns(steps, nowMs = Date.now()) {
  if (!Array.isArray(steps) || steps.length === 0) {
    return { turns: [], compactTurns: [], compactedAfterLatestTurn: false, lastCompact: null, conv: null };
  }

  const userPositions = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s?.type === 'USER_INPUT' || s?.source === 'USER_EXPLICIT') {
      userPositions.push(i);
    }
  }
  if (userPositions.length === 0) {
    return { turns: [], compactTurns: [], compactedAfterLatestTurn: false, lastCompact: null, conv: null };
  }

  const tracker = { prevTotalCtx: 0, prevModel: '', prevRespMs: null };
  const turns = [];
  const compactTurns = [];
  let compactionCount = 0;
  let lastPlannerPos = -1;
  let lastCompactPos = -1;

  for (let t = 0; t < userPositions.length; t++) {
    const start = userPositions[t];
    const end = t + 1 < userPositions.length ? userPositions[t + 1] : steps.length;
    const userStep = steps[start];
    const slice = steps.slice(start + 1, end);

    let hasPlanner = false;
    let checkpointIdx = -1;
    for (let j = 0; j < slice.length; j++) {
      const st = slice[j];
      if (st?.type === 'PLANNER_RESPONSE') {
        hasPlanner = true;
        lastPlannerPos = start + 1 + j;
      } else if (/COMPACT|CHECKPOINT|SUMMARY/i.test(String(st?.type || ''))) {
        checkpointIdx = start + 1 + j;
        lastCompactPos = checkpointIdx;
      }
    }

    if (hasPlanner) {
      const summary = buildTurnSummary(userStep, slice, t, nowMs, tracker);
      if (summary) turns.push(summary);
    } else if (checkpointIdx >= 0 || isCompactionStep(userStep)) {
      const cp = checkpointIdx >= 0 ? steps[checkpointIdx] : null;
      const userMs = parseIsoMs(userStep?.created_at);
      const cpMs = parseIsoMs(cp?.created_at) ?? userMs;
      const sec = cpMs !== null ? Math.floor(cpMs / 1000) : (userMs !== null ? Math.floor(userMs / 1000) : null);
      const userSec = userMs !== null ? Math.floor(userMs / 1000) : sec;
      const cpInput = Math.max(0, Number(cp?.input_tokens || 0)) + Math.max(0, Number(cp?.cache_read_tokens || 0));
      const prevTurnCtx = turns.length > 0 ? Math.max(0, Number(turns[turns.length - 1]?.lastContextTokens || 0)) : 0;
      compactionCount += 1;
      compactTurns.push({
        kind: 'compact',
        turnIndex: t,
        compactionNumber: compactionCount,
        turnStartStepIndex: Number.isFinite(Number(userStep?.step_index)) ? Number(userStep.step_index) : start,
        checkpointStepIndex: Number.isFinite(Number(cp?.step_index)) ? Number(cp.step_index) : checkpointIdx,
        userCreatedSec: userSec,
        firstResponseSec: sec,
        lastResponseSec: sec,
        preCompactTokens: prevTurnCtx || cpInput,
        summaryOutputTokens: Math.max(0, Number(cp?.output_tokens || 0)),
      });
    }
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

  const compactedAfterLatestTurn = lastCompactPos >= 0 && lastCompactPos > lastPlannerPos;
  const lastCompact = compactTurns.length > 0 ? compactTurns[compactTurns.length - 1] : null;

  return {
    turns,
    compactTurns,
    compactedAfterLatestTurn,
    lastCompact,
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

  let contextAlert = null;
  if (contextTokens >= CONTEXT_DANGER_TOKENS) {
    contextAlert = {
      level: 'danger',
      threshold: CONTEXT_DANGER_TOKENS,
      tokens: contextTokens,
      shortText: `上下文${fmtTok(contextTokens)} 建议换窗`,
      advice: '已超 200k 高危线，建议开新会话',
    };
  } else if (contextTokens >= CONTEXT_WARN_TOKENS) {
    contextAlert = {
      level: 'warn',
      threshold: CONTEXT_WARN_TOKENS,
      tokens: contextTokens,
      shortText: `上下文${fmtTok(contextTokens)} 建议压缩`,
      advice: '已达 140k 预警线，建议 /compact 或开新窗',
    };
  }

  const cacheMissEvents = Math.max(0, Number(turn.cacheMissEvents || 0));
  const cacheMissWastedTokens = Math.max(0, Number(turn.cacheMissWastedTokens || 0));
  const cacheMissReasons = Array.isArray(turn.cacheMissReasons) ? turn.cacheMissReasons : [];
  let cacheAlert = null;
  if (cacheMissEvents > 0 && cacheMissWastedTokens >= CACHE_DROP_STEP_INPUT) {
    const lowHit = cacheHitPct !== null && cacheHitPct < CACHE_COLLAPSE_HIT_PCT;
    const level = cacheMissWastedTokens >= 100_000 || lowHit ? 'danger' : 'warn';
    cacheAlert = {
      level,
      kind: 'step-drop',
      events: cacheMissEvents,
      wastedTokens: cacheMissWastedTokens,
      reasons: cacheMissReasons,
      badge: lowHit ? '雪崩!' : `重读${fmtTok(cacheMissWastedTokens)}!`,
    };
  } else if (
    !turn.cacheMissTracked &&
    (turn.turnIndex ?? 0) > 0 &&
    cacheHitPct !== null &&
    cacheHitPct < CACHE_COLLAPSE_HIT_PCT &&
    turn.inputTokens >= CACHE_COLLAPSE_MIN_INPUT
  ) {
    cacheAlert = {
      level: 'danger',
      kind: 'low-hit',
      events: 1,
      wastedTokens: turn.inputTokens,
      reasons: ['命中偏低'],
      badge: '雪崩!',
    };
  }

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
    cacheMissEvents,
    cacheMissWastedTokens,
    cacheMissReasons,
    contextAlert,
    cacheAlert,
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
 * 生成与 Antigravity 底部 `1m ago` 完全同字号同色同行的超精简单行文本 + 结构化高亮片段 + 悬浮详情表格。
 */
export function formatInlineFooterData(usage) {
  if (!usage) return null;

  const partItems = [
    {
      text: `${fmtTok(usage.totalTokens)} (入${fmtTok(usage.inputTokens)}/缓${fmtTok(usage.cacheReadTokens)}/出${fmtTok(usage.outputTokens)})`,
      tone: 'muted',
    },
  ];

  if (usage.cacheHitPct !== null) {
    if (usage.cacheAlert) {
      partItems.push({
        text: `命中${usage.cacheHitPct.toFixed(1)}%(${usage.cacheAlert.badge})`,
        tone: usage.cacheAlert.level,
      });
    } else {
      partItems.push({ text: `命中${usage.cacheHitPct.toFixed(1)}%`, tone: 'muted' });
    }
  }

  if (usage.priced && (usage.pct5h !== null || usage.pctWeekly !== null)) {
    const q = [];
    if (usage.pct5h !== null) q.push(`5h ${fmtPct(usage.pct5h)}`);
    if (usage.pctWeekly !== null) q.push(`周 ${fmtPct(usage.pctWeekly)}`);
    partItems.push({ text: q.join(' · '), tone: 'muted' });
  } else if (usage.priced) {
    partItems.push({ text: `≈ $${usage.totalCostUsd.toFixed(3)}`, tone: 'muted' });
  }

  if (usage.avgTps !== null) partItems.push({ text: `${usage.avgTps.toFixed(1)} tok/s`, tone: 'muted' });
  if (usage.wallClockSec !== null) partItems.push({ text: fmtDur(usage.wallClockSec), tone: 'muted' });

  if (usage.contextAlert) {
    partItems.push({
      text: usage.contextAlert.shortText,
      tone: usage.contextAlert.level,
    });
  }

  // 合并相邻同 tone 片段，减少 DOM 子节点数量
  const segments = [];
  const pushSeg = (text, tone = 'muted') => {
    if (!text) return;
    const prev = segments[segments.length - 1];
    if (prev && prev.tone === tone) {
      prev.text += text;
    } else {
      segments.push({ text, tone });
    }
  };
  pushSeg('· ', 'muted');
  for (let i = 0; i < partItems.length; i++) {
    if (i > 0) pushSeg(' · ', 'muted');
    pushSeg(partItems[i].text, partItems[i].tone);
  }
  const fullText = segments.map((s) => s.text).join('');

  const outDetail =
    usage.thinkingTokens !== null && usage.replyTokens !== null && (usage.thinkingTokens > 0 || usage.replyTokens > 0)
      ? `${fmtTok(usage.outputTokens)} (思考 ${fmtTok(usage.thinkingTokens)} / 回复 ${fmtTok(usage.replyTokens)})`
      : fmtTok(usage.outputTokens);
  const hitDetail = usage.cacheHitPct !== null ? ` (命中 ${usage.cacheHitPct.toFixed(1)}%)` : '';
  const rows = [
    ['本次用量', `${fmtTok(usage.totalTokens)} tokens${usage.priced ? ` (≈ $${usage.totalCostUsd.toFixed(3)})` : ''}`],
    usage.cacheAlert
      ? ['输入 / 缓存', `${fmtTok(usage.inputTokens)} / ${fmtTok(usage.cacheReadTokens)}${hitDetail}`, usage.cacheAlert.level]
      : ['输入 / 缓存', `${fmtTok(usage.inputTokens)} / ${fmtTok(usage.cacheReadTokens)}${hitDetail}`],
    ['输出', outDetail],
  ];

  if (usage.cacheAlert) {
    const reasonText = usage.cacheAlert.reasons?.length ? ` · ${usage.cacheAlert.reasons.join('/')}` : '';
    const detail =
      usage.cacheAlert.kind === 'step-drop'
        ? `触发 ${usage.cacheAlert.events} 次 · 重读约 ${fmtTok(usage.cacheAlert.wastedTokens)} 全价输入${reasonText}`
        : `命中率过低 · 本轮全价输入 ${fmtTok(usage.inputTokens)}（防停顿超5分/中途切模型）`;
    rows.push(['缓存雪崩', detail, usage.cacheAlert.level]);
  }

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
    const ctxBase = usage.maxContextTokens > 0
      ? `${fmtTok(usage.contextTokens)} / ${fmtTok(usage.maxContextTokens)}${usage.contextPct !== null ? ` (${usage.contextPct.toFixed(1)}%)` : ''}`
      : fmtTok(usage.contextTokens);
    const ctxParts = [ctxBase];
    if (usage.compactions > 0) ctxParts.push(`压缩 ${usage.compactions} 次`);
    if (usage.contextAlert) ctxParts.push(usage.contextAlert.advice);
    rows.push(
      usage.contextAlert
        ? ['上下文', ctxParts.join(' · '), usage.contextAlert.level]
        : ['上下文', ctxParts.join(' · ')]
    );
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
    text: fullText,
    segments,
    alerts: {
      context: usage.contextAlert,
      cache: usage.cacheAlert,
    },
    tooltipRows: rows,
    firstResponseSec: usage.firstResponseSec,
    lastResponseSec: usage.lastResponseSec,
    userCreatedSec: usage.userCreatedSec,
    turnIndex: usage.turnIndex,
  };
}

/**
 * 生成 `/compact` 压缩完成节点的精简同行显示与悬浮详情（绝不复用上一轮 token 或预警）。
 */
export function formatCompactInlineFooterData(compactTurn, { maxContextTokens = 0, totalCompactions = 0 } = {}) {
  if (!compactTurn) return null;
  const num = Number(compactTurn.compactionNumber || totalCompactions || 0);
  const preTokens = Math.max(0, Number(compactTurn.preCompactTokens || 0));
  const outTokens = Math.max(0, Number(compactTurn.summaryOutputTokens || 0));
  const maxCtx = Math.max(0, Number(maxContextTokens || 0));

  const segments = [
    { text: '· ', tone: 'muted' },
    { text: '已压缩上下文', tone: 'ok' },
    { text: num > 0 ? ` (第 ${num} 次) · 下轮自动重算` : ' · 下轮自动重算', tone: 'muted' },
  ];
  const fullText = segments.map((s) => s.text).join('');

  const rows = [['操作', '上下文压缩 (/compact)', 'ok']];
  if (num > 0) rows.push(['历史压缩', `第 ${num} 次`]);
  if (preTokens > 0) {
    const pct = maxCtx > 0 ? Math.min(100, (preTokens / maxCtx) * 100) : null;
    const base = maxCtx > 0
      ? `${fmtTok(preTokens)} / ${fmtTok(maxCtx)}${pct !== null ? ` (${pct.toFixed(1)}%)` : ''}`
      : fmtTok(preTokens);
    rows.push(['压缩前上下文', base]);
  }
  if (outTokens > 0) rows.push(['摘要输出', `${fmtTok(outTokens)} tokens`]);
  rows.push(['状态', '已完成压缩，下轮回复时自动重新测算最新上下文', 'ok']);

  return {
    kind: 'compact',
    text: fullText,
    segments,
    alerts: { context: null, cache: null },
    tooltipRows: rows,
    firstResponseSec: compactTurn.firstResponseSec ?? null,
    lastResponseSec: compactTurn.lastResponseSec ?? null,
    userCreatedSec: compactTurn.userCreatedSec ?? null,
    turnIndex: compactTurn.turnIndex ?? 0,
  };
}

/**
 * 保留纯文本预览函数（供命令行工具使用）。
 */
export function formatUsageFooterMarkdown(usage) {
  const inline = formatInlineFooterData(usage);
  return inline ? inline.text : '';
}
