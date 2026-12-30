/**
 * @fileoverview 按 cascadeId 只读读取并 mtime 缓存每轮用量、额度占比与悬浮明细，
 * 并精确匹配浏览器 DOM 工具栏的时间范围。
 */

import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readConversationDbAllTurns, resolveConversationDbPath } from '../../../scripts/conv-db.mjs';
import {
  computeTurnQuotaUsage,
  extractAllTurns,
  formatCompactInlineFooterData,
  formatInlineFooterData,
  loadLiveQuotaSnapshot,
  loadPricingModels,
  loadQuotaRates,
  readTranscriptTailLines,
} from '../../../scripts/usage-calc.mjs';

const META_TTL_MS = 30_000;
const MAX_CONV_CACHE = 40;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{8,80}$/;

function safeMtimeMs(filePath) {
  try {
    if (!filePath || !existsSync(filePath)) return 0;
    const st = statSync(filePath);
    return Math.round(st.mtimeMs) + st.size * 0.0001;
  } catch {
    return 0;
  }
}

/**
 * 为工具栏列表中的某一项匹配最准确的轮次或压缩节点数据。
 * 优先按时间戳区间重叠（tolerance ±15s）；若工具栏带有效时间戳但与所有节点均不重叠，
 * 绝不掉进 domIdx 兜底错配到上一轮（例如 /compact 压缩完成工具栏）。
 */
export function matchTurnForToolbar(toolbar, turns, totalToolbars = 0) {
  if (!Array.isArray(turns) || turns.length === 0) return null;

  const firstSec = Number(toolbar?.firstSec);
  const lastSec = Number(toolbar?.lastSec);
  const hasTimestamps = Number.isFinite(firstSec) && firstSec > 0 && Number.isFinite(lastSec) && lastSec > 0;
  if (hasTimestamps) {
    let best = null;
    let bestScore = -Infinity;
    for (const t of turns) {
      const tStart = t.userCreatedSec ?? t.firstResponseSec;
      const tEnd = t.lastResponseSec ?? t.firstResponseSec;
      if (!Number.isFinite(tStart) || !Number.isFinite(tEnd)) continue;
      // 区间重叠长度越大越优
      const overlap = Math.min(lastSec + 15, tEnd + 15) - Math.max(firstSec - 15, tStart - 15);
      const startDist = Math.abs((t.firstResponseSec ?? tStart) - firstSec);
      const endDist = Math.abs(tEnd - lastSec);
      const score = (overlap > 0 ? 10000 + overlap : -10000) - startDist * 2 - endDist;
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best && bestScore > -10000 ? best : null;
  }

  // 兜底仅在工具栏缺失时间戳时启用，且排除 compact 节点避免错位
  const normalTurns = turns.filter((t) => t?.kind !== 'compact');
  const domIdx = Number(toolbar?.domIdx);
  if (Number.isInteger(domIdx) && domIdx >= 0 && normalTurns.length > 0) {
    if (totalToolbars > 0 && totalToolbars <= normalTurns.length) {
      const fromEnd = totalToolbars - 1 - domIdx;
      const idx = normalTurns.length - 1 - fromEnd;
      if (idx >= 0 && idx < normalTurns.length) return normalTurns[idx];
    }
    if (domIdx < normalTurns.length) return normalTurns[domIdx];
  }
  return null;
}

export function createTurnStore({ homeDir = homedir(), env = process.env } = {}) {
  const convCache = new Map();
  let metaAt = 0;
  let cachedMeta = null;

  function getMeta(nowMs) {
    if (cachedMeta && nowMs - metaAt < META_TTL_MS) return cachedMeta;
    const { models: pricingModels } = loadPricingModels({ homeDir, env, nowMs });
    const quotaRates = loadQuotaRates({ homeDir, env });
    const liveQuota = loadLiveQuotaSnapshot({ homeDir, env, nowMs });
    metaAt = nowMs;
    cachedMeta = { pricingModels, quotaRates, liveQuota, key: JSON.stringify(liveQuota || null) };
    return cachedMeta;
  }

  function getTurnsForConversation(cascadeId, nowMs = Date.now()) {
    const id = String(cascadeId || '').trim();
    if (!SAFE_ID_RE.test(id)) return [];

    const geminiBase = String(env?.ANTIGRAVITY_GEMINI_DIR || '').trim() || join(homeDir, '.gemini');
    const transcriptPath = join(geminiBase, 'antigravity', 'brain', id, '.system_generated', 'logs', 'transcript.jsonl');
    const dbPath = resolveConversationDbPath(id, { homeDir, env });
    const dbWalPath = dbPath ? `${dbPath}-wal` : '';

    const meta = getMeta(nowMs);
    const sig = `${safeMtimeMs(transcriptPath)}|${safeMtimeMs(dbPath)}|${safeMtimeMs(dbWalPath)}|${meta.key}`;
    const hit = convCache.get(id);
    if (hit && hit.sig === sig) {
      return hit.items;
    }

    const steps = readTranscriptTailLines(transcriptPath);
    const { turns, compactTurns = [], compactedAfterLatestTurn = false, lastCompact = null, conv } = extractAllTurns(steps, nowMs);
    const dbAll = dbPath ? readConversationDbAllTurns(dbPath) : null;
    const maxCtxGlobal = dbAll?.maxContextTokens || 0;
    const totalCompactions = Math.max(Number(dbAll?.compactions || 0), compactTurns.length);

    const items = [];
    let latestContext = null;
    for (const turn of turns) {
      const dbTurn = dbAll?.turns?.find((d) => d.turnIndex === turn.turnIndex) ?? null;
      const usage = computeTurnQuotaUsage(turn, {
        pricingModels: meta.pricingModels,
        quotaRates: meta.quotaRates,
        liveQuota: meta.liveQuota,
        dbTelemetry: dbAll,
        dbTurnOverride: dbTurn,
        convOverride: conv,
      });
      if (usage.contextTokens > 0 || usage.maxContextTokens > 0) {
        latestContext = {
          contextTokens: usage.contextTokens,
          maxContextTokens: usage.maxContextTokens,
          contextPct: usage.contextPct,
          alertLevel: usage.contextAlert?.level || '',
          alertAdvice: usage.contextAlert?.advice || '',
          compactions: Math.max(Number(usage.compactions || 0), totalCompactions),
          compacted: false,
        };
      }
      const inline = formatInlineFooterData(usage);
      if (inline) items.push(inline);
    }

    for (const ct of compactTurns) {
      const compactInline = formatCompactInlineFooterData(ct, {
        maxContextTokens: latestContext?.maxContextTokens || maxCtxGlobal,
        totalCompactions,
      });
      if (compactInline) items.push(compactInline);
    }
    items.sort((a, b) => (a.turnIndex ?? 0) - (b.turnIndex ?? 0));

    const compactedNow = Boolean(dbAll?.compactedAfterLatestTurn || compactedAfterLatestTurn);
    if (compactedNow) {
      const preTokens = latestContext?.contextTokens || lastCompact?.preCompactTokens || dbAll?.latestContextTokens || 0;
      const mt = latestContext?.maxContextTokens || maxCtxGlobal;
      latestContext = {
        contextTokens: 0,
        preCompactTokens: preTokens,
        maxContextTokens: mt,
        contextPct: null,
        preCompactPct: mt > 0 && preTokens > 0 ? Math.min(100, (preTokens / mt) * 100) : null,
        alertLevel: '',
        alertAdvice: '',
        compactions: totalCompactions,
        compacted: true,
      };
    } else if (!latestContext && dbAll && (dbAll.latestContextTokens > 0 || dbAll.maxContextTokens > 0)) {
      const ct = dbAll.latestContextTokens || 0;
      const mt = dbAll.maxContextTokens || 0;
      const pct = mt > 0 && ct > 0 ? Math.min(100, (ct / mt) * 100) : null;
      const alertLevel = ct >= 200_000 ? 'danger' : ct >= 140_000 ? 'warn' : '';
      latestContext = {
        contextTokens: ct,
        maxContextTokens: mt,
        contextPct: pct,
        alertLevel,
        alertAdvice: alertLevel === 'danger'
          ? '已达 200k 预警线，强烈建议压缩或开新窗'
          : alertLevel === 'warn'
            ? '已达 140k 预警线，建议 /compact 或开新窗'
            : '',
        compactions: totalCompactions,
        compacted: false,
      };
    }

    if (convCache.size >= MAX_CONV_CACHE) {
      const oldestKey = convCache.keys().next().value;
      if (oldestKey !== undefined) convCache.delete(oldestKey);
    }
    convCache.set(id, { sig, items, latestContext });
    return items;
  }

  function getLatestContextState(cascadeId, nowMs = Date.now()) {
    const id = String(cascadeId || '').trim();
    if (!SAFE_ID_RE.test(id)) return null;
    getTurnsForConversation(id, nowMs);
    const hit = convCache.get(id);
    return hit?.latestContext ?? null;
  }

  function resolveUpdates(toolbars, nowMs = Date.now()) {
    if (!Array.isArray(toolbars) || toolbars.length === 0) return [];
    const byConvCount = new Map();
    for (const tb of toolbars) {
      const cid = String(tb?.cascadeId || '').trim();
      byConvCount.set(cid, (byConvCount.get(cid) || 0) + 1);
    }

    const updates = [];
    for (const tb of toolbars) {
      const turns = getTurnsForConversation(tb?.cascadeId, nowMs);
      const matched = matchTurnForToolbar(tb, turns, byConvCount.get(String(tb?.cascadeId || '').trim()) || 0);
      if (!matched) continue;
      updates.push({
        key: tb.key,
        text: matched.text,
        segments: matched.segments,
        tooltipRows: matched.tooltipRows,
      });
    }
    return updates;
  }

  return { getTurnsForConversation, getLatestContextState, resolveUpdates, clearCache: () => convCache.clear() };
}
