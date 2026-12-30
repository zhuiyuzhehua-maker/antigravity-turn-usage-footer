/**
 * @fileoverview 只读读取 Antigravity 原生对话 SQLite 数据库（conversations/<id>.db），
 * 支持单轮与全对话多轮精确遥测提取（thinking/reply 拆分、TTFT、流式耗时/速度、上下文上限与压缩次数）。
 * 严格遵循：只读打开、无写入、无网络、无子进程、任何异常返回 null。
 */

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const MAX_PB_BYTES = 1024 * 1024;

function readVarint(buf, offset) {
  let value = 0;
  let shift = 0;
  let pos = offset;
  while (pos < buf.length && shift < 70) {
    const byte = buf[pos++];
    value += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) return [value, pos];
    shift += 7;
  }
  return [value, buf.length];
}

function parsePbMap(buf, wantedFields = null) {
  const map = new Map();
  if (!buf || buf.length === 0) return map;
  let offset = 0;
  while (offset < buf.length) {
    const [tag, afterTag] = readVarint(buf, offset);
    offset = afterTag;
    const field = Math.floor(tag / 8);
    const wire = tag & 7;
    if (field <= 0) break;
    let value;
    if (wire === 0) {
      [value, offset] = readVarint(buf, offset);
    } else if (wire === 1) {
      if (offset + 8 > buf.length) break;
      offset += 8;
      continue;
    } else if (wire === 2) {
      let len;
      [len, offset] = readVarint(buf, offset);
      if (len < 0 || offset + len > buf.length) break;
      value = buf.subarray(offset, offset + len);
      offset += len;
    } else if (wire === 5) {
      if (offset + 4 > buf.length) break;
      offset += 4;
      continue;
    } else {
      break;
    }
    if (wantedFields && !wantedFields.has(field)) continue;
    const list = map.get(field);
    if (list) list.push(value);
    else map.set(field, [value]);
  }
  return map;
}

function readDurationSec(fields, fieldNo) {
  if (!fields.has(fieldNo)) return null;
  const sub = parsePbMap(fields.get(fieldNo)[0], new Set([1, 2]));
  const sec = Number(sub.get(1)?.[0] || 0);
  const nanos = Number(sub.get(2)?.[0] || 0);
  if (!Number.isFinite(sec) || !Number.isFinite(nanos)) return null;
  const total = sec + nanos / 1e9;
  return total >= 0 && total < 3600 ? total : null;
}

function parseGenMetadataRow(idx, rawData) {
  const buf = Buffer.isBuffer(rawData) ? rawData : Buffer.from(rawData || []);
  if (buf.length === 0 || buf.length > MAX_PB_BYTES) return null;

  const top = parsePbMap(buf, new Set([1, 2]));
  if (!top.has(1)) return null;

  const stepIndices = [];
  for (const val of top.get(2) || []) {
    if (typeof val === 'number') {
      stepIndices.push(val);
    } else if (Buffer.isBuffer(val) || val instanceof Uint8Array) {
      let pos = 0;
      while (pos < val.length) {
        const [stepIdx, next] = readVarint(val, pos);
        stepIndices.push(stepIdx);
        pos = next;
      }
    }
  }

  const m1 = parsePbMap(top.get(1)[0], new Set([4, 9, 11, 12, 20, 21]));
  const usageBuf = m1.get(4)?.[0] || Buffer.alloc(0);
  const usage = parsePbMap(usageBuf, new Set([2, 3, 5, 9, 10]));

  const uncachedIn = Math.max(0, Number(usage.get(2)?.[0] || 0));
  const totalOutField = Math.max(0, Number(usage.get(3)?.[0] || 0));
  const cachedIn = Math.max(0, Number(usage.get(5)?.[0] || 0));
  const thinkingTokens = Math.max(0, Number(usage.get(9)?.[0] || 0));
  const replyTokens = Math.max(0, Number(usage.get(10)?.[0] || 0));
  const hasSplit = usage.has(9) || usage.has(10);
  const outputTokens = totalOutField > 0 ? totalOutField : thinkingTokens + replyTokens;
  const ttftSec = readDurationSec(m1, 11);
  const streamingSec = readDurationSec(m1, 12);

  let maxContextTokens = 0;
  if (m1.has(9)) {
    const m9 = parsePbMap(m1.get(9)[0], new Set([10]));
    if (m9.has(10)) {
      const m10 = parsePbMap(m9.get(10)[0], new Set([4]));
      if (m10.has(4)) {
        const n = Number(m10.get(4)[0] || 0);
        if (Number.isFinite(n) && n > 0) maxContextTokens = n;
      }
    }
  }

  let lastStepIndex = -1;
  if (m1.has(20)) {
    for (const kvBuf of m1.get(20)) {
      const kv = parsePbMap(kvBuf, new Set([1, 2]));
      const key = kv.has(1) ? Buffer.from(kv.get(1)[0]).toString('utf8') : '';
      if (key === 'last_step_index' && kv.has(2)) {
        const n = Number(Buffer.from(kv.get(2)[0]).toString('utf8'));
        if (Number.isFinite(n)) lastStepIndex = n;
        break;
      }
    }
  }

  const modelDisplayName = m1.has(21) ? Buffer.from(m1.get(21)[0]).toString('utf8').trim() : '';

  return {
    rowIdx: Number(idx),
    stepIndices,
    lastStepIndex,
    uncachedIn,
    cachedIn,
    contextTokens: uncachedIn + cachedIn,
    outputTokens,
    thinkingTokens: hasSplit ? thinkingTokens : null,
    replyTokens: hasSplit ? replyTokens : null,
    maxContextTokens,
    ttftSec,
    streamingSec,
    hasUsage: m1.has(4) && (usage.has(2) || usage.has(3) || usage.has(5)),
    modelDisplayName,
  };
}

function summarizeGroup(rows) {
  let calls = 0;
  let inputTokens = 0;
  let cacheReadTokens = 0;
  let outputTokens = 0;
  let thinkingTokens = 0;
  let replyTokens = 0;
  let hasSplit = false;
  let ttftSum = 0;
  let ttftCount = 0;
  let streamSum = 0;
  let speedOutSum = 0;
  let lastTps = null;
  let lastTtftSec = null;
  let lastStreamSec = null;
  let latestContextTokens = 0;
  let maxContextTokens = 0;
  let modelDisplayName = '';
  const perModel = {};

  for (const r of rows) {
    calls += 1;
    inputTokens += r.uncachedIn;
    cacheReadTokens += r.cachedIn;
    outputTokens += r.outputTokens;
    if (r.thinkingTokens !== null || r.replyTokens !== null) {
      hasSplit = true;
      thinkingTokens += r.thinkingTokens || 0;
      replyTokens += r.replyTokens || 0;
    }
    if (r.ttftSec !== null && r.ttftSec >= 0) {
      ttftSum += r.ttftSec;
      ttftCount += 1;
      lastTtftSec = r.ttftSec;
    }
    if (r.streamingSec !== null && r.streamingSec > 0.05 && r.outputTokens > 0) {
      streamSum += r.streamingSec;
      speedOutSum += r.outputTokens;
      lastStreamSec = r.streamingSec;
      lastTps = r.outputTokens / r.streamingSec;
    }
    if (r.contextTokens > 0) latestContextTokens = r.contextTokens;
    if (r.maxContextTokens > 0) maxContextTokens = r.maxContextTokens;
    if (r.modelDisplayName) modelDisplayName = r.modelDisplayName;

    const mKey = r.modelDisplayName || 'unknown';
    if (!perModel[mKey]) {
      perModel[mKey] = { calls: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0 };
    }
    perModel[mKey].calls += 1;
    perModel[mKey].inputTokens += r.uncachedIn;
    perModel[mKey].cacheReadTokens += r.cachedIn;
    perModel[mKey].outputTokens += r.outputTokens;
  }

  return {
    calls,
    inputTokens,
    cacheReadTokens,
    outputTokens,
    thinkingTokens: hasSplit ? thinkingTokens : null,
    replyTokens: hasSplit ? replyTokens : null,
    totalTokens: inputTokens + cacheReadTokens + outputTokens,
    avgTtftSec: ttftCount > 0 ? ttftSum / ttftCount : null,
    lastTtftSec,
    totalStreamSec: streamSum > 0 ? streamSum : null,
    avgTps: streamSum > 0.05 && speedOutSum > 0 ? speedOutSum / streamSum : null,
    lastTps,
    lastStreamSec,
    latestContextTokens,
    maxContextTokens,
    contextPct: maxContextTokens > 0 && latestContextTokens > 0
      ? Math.min(100, (latestContextTokens / maxContextTokens) * 100)
      : null,
    modelDisplayName,
    perModel,
  };
}

/**
 * 读取指定对话 DB 的全部轮次遥测与全对话累计信息。
 * @param {string} dbPath
 * @returns {object|null}
 */
export function readConversationDbAllTurns(dbPath) {
  if (!dbPath || typeof dbPath !== 'string' || !existsSync(dbPath)) return null;
  let db = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const hasGen = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='gen_metadata'").get();
    const hasSteps = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='steps'").get();
    if (!hasGen || !hasSteps) return null;

    const userRows = db.prepare('SELECT idx FROM steps WHERE step_type = 14 AND status != 11 ORDER BY idx ASC').all();
    const userIndices = userRows.map((r) => Number(r.idx));
    const compRow = db.prepare('SELECT COUNT(*) AS cnt, MAX(idx) AS maxIdx FROM steps WHERE step_type = 23').get();
    const compactions = Number(compRow?.cnt || 0);
    const lastCompactionStepIdx = compRow?.maxIdx !== null && compRow?.maxIdx !== undefined ? Number(compRow.maxIdx) : -1;
    const lastPlannerRow = db.prepare('SELECT MAX(idx) AS maxIdx FROM steps WHERE step_type = 15').get();
    const lastPlannerStepIdx = lastPlannerRow?.maxIdx !== null && lastPlannerRow?.maxIdx !== undefined ? Number(lastPlannerRow.maxIdx) : -1;
    const compactedAfterLatestTurn = lastCompactionStepIdx >= 0 && lastCompactionStepIdx > lastPlannerStepIdx;

    const rows = db.prepare('SELECT idx, data FROM gen_metadata WHERE length(data) <= ? ORDER BY idx ASC').all(MAX_PB_BYTES);
    const parsed = [];
    for (const row of rows) {
      const item = parseGenMetadataRow(row.idx, row.data);
      if (item && item.hasUsage) parsed.push(item);
    }
    if (parsed.length === 0) return null;

    const conv = summarizeGroup(parsed);

    // 按 userIndices 划分每轮
    const turns = [];
    for (let i = 0; i < userIndices.length; i++) {
      const startIdx = userIndices[i];
      const nextIdx = i + 1 < userIndices.length ? userIndices[i + 1] : Infinity;
      const bucket = parsed.filter((r) => {
        const anchor = r.stepIndices.length > 0 ? Math.min(...r.stepIndices) : r.lastStepIndex;
        return anchor > startIdx && anchor < nextIdx;
      });
      if (bucket.length > 0) {
        turns.push({
          turnIndex: i,
          userStepIdx: startIdx,
          ...summarizeGroup(bucket),
        });
      }
    }

    return {
      compactions,
      lastCompactionStepIdx,
      lastPlannerStepIdx,
      compactedAfterLatestTurn,
      latestContextTokens: conv.latestContextTokens,
      maxContextTokens: conv.maxContextTokens,
      contextPct: conv.contextPct,
      conv,
      turns,
      turn: turns.length > 0 ? turns[turns.length - 1] : null,
    };
  } catch {
    return null;
  } finally {
    try { db?.close(); } catch {}
  }
}

/**
 * 兼容旧入口：读取最新轮次精确遥测与全对话累计信息。
 */
export function readConversationDbTelemetry(dbPath) {
  return readConversationDbAllTurns(dbPath);
}

/**
 * 根据 conversationId 解析 Antigravity 默认对话 DB 路径。
 */
export function resolveConversationDbPath(conversationId, { homeDir = homedir(), env = process.env } = {}) {
  const id = String(conversationId || '').trim();
  if (!id || !/^[a-zA-Z0-9_-]{8,80}$/.test(id)) return '';
  const geminiBase = String(env?.ANTIGRAVITY_GEMINI_DIR || '').trim() || join(homeDir, '.gemini');
  const candidate = join(geminiBase, 'antigravity', 'conversations', `${id}.db`);
  return existsSync(candidate) ? candidate : '';
}
