#!/usr/bin/env node
/**
 * @fileoverview 本地只读调试/预览脚本：查看指定对话 ID 的全部轮次同行文案与悬浮详情。
 * 用法：node ./scripts/inspect-turn.mjs <conversationId>
 */

import { homedir } from 'node:os';
import { join } from 'node:path';
import { readConversationDbAllTurns, resolveConversationDbPath } from './conv-db.mjs';
import {
  computeTurnQuotaUsage,
  extractAllTurns,
  formatInlineFooterData,
  loadLiveQuotaSnapshot,
  loadPricingModels,
  loadQuotaRates,
  readTranscriptTailLines,
} from './usage-calc.mjs';

const convId = String(process.argv[2] || '').trim();
if (!convId || !/^[a-zA-Z0-9_-]{8,80}$/.test(convId)) {
  console.error('用法：node ./scripts/inspect-turn.mjs <conversationId>');
  process.exit(1);
}

const homeDir = homedir();
const transcriptPath = join(homeDir, '.gemini', 'antigravity', 'brain', convId, '.system_generated', 'logs', 'transcript.jsonl');
const steps = readTranscriptTailLines(transcriptPath);
const { turns, conv } = extractAllTurns(steps);
const dbPath = resolveConversationDbPath(convId, { homeDir });
const dbAll = dbPath ? readConversationDbAllTurns(dbPath) : null;
const { models: pricingModels } = loadPricingModels({ homeDir });
const quotaRates = loadQuotaRates({ homeDir });
const liveQuota = loadLiveQuotaSnapshot({ homeDir });

console.log(`turns=${turns.length}, dbTurns=${dbAll?.turns?.length ?? 0}, liveQuota=${Boolean(liveQuota)}`);
for (const turn of turns) {
  const dbTurn = dbAll?.turns?.find((d) => d.turnIndex === turn.turnIndex) ?? null;
  const usage = computeTurnQuotaUsage(turn, { pricingModels, quotaRates, liveQuota, dbTelemetry: dbAll, dbTurnOverride: dbTurn, convOverride: conv });
  const inline = formatInlineFooterData(usage);
  console.log(`\n[turn #${turn.turnIndex}] ${inline.text}`);
  for (const [k, v] of inline.tooltipRows) console.log(`  ${k}: ${v}`);
}
