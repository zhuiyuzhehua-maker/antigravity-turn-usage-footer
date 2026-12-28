#!/usr/bin/env node
/**
 * @fileoverview Antigravity PostInvocation Hook 入口。
 * 当每轮对话最终回复（无 tool_calls）结束时，注入仅用户可见的用量页脚（systemMessage: ""，不发送给模型，0 额外 token）。
 * 严格 fail-open：任何异常均静默输出 `{}` 并以 0 退出。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { readConversationDbTelemetry, resolveConversationDbPath } from './conv-db.mjs';
import {
  computeTurnQuotaUsage,
  extractLatestTurn,
  formatUsageFooterMarkdown,
  loadLiveQuotaSnapshot,
  loadPricingModels,
  loadQuotaRates,
  readTranscriptTailLines,
} from './usage-calc.mjs';

const MAX_STDIN_BYTES = 2 * 1024 * 1024;
const STDIN_TIMEOUT_MS = 500;
const MAX_STATE_ENTRIES = 80;

function readStdinJson(stream = process.stdin) {
  if (!stream || stream.isTTY) return Promise.resolve(null);
  return new Promise((resolveDone) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stream.off?.('data', onData);
      stream.off?.('end', finish);
      stream.off?.('error', finish);
      try { stream.pause?.(); } catch {}
      if (chunks.length === 0 || total > MAX_STDIN_BYTES) {
        resolveDone(null);
        return;
      }
      try {
        const text = Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '').trim();
        const obj = text ? JSON.parse(text) : null;
        resolveDone(obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : null);
      } catch {
        resolveDone(null);
      }
    };
    const timer = setTimeout(finish, STDIN_TIMEOUT_MS);
    timer.unref?.();
    const onData = (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
      total += buf.length;
      if (total > MAX_STDIN_BYTES) {
        finish();
        return;
      }
      chunks.push(buf);
    };
    stream.on('data', onData);
    stream.on('end', finish);
    stream.on('error', finish);
    stream.resume?.();
  });
}

function resolveStatePath(payload) {
  const artifactDir = String(payload?.artifactDirectoryPath || '').trim();
  if (artifactDir) {
    return join(artifactDir, 'scratch', '.turn_usage_footer_state.json');
  }
  return join(homedir(), '.gemini', 'antigravity', 'sidecar_data', 'turn-usage-footer', 'state.json');
}

function readState(statePath) {
  try {
    if (!existsSync(statePath)) return {};
    const parsed = JSON.parse(readFileSync(statePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeState(statePath, state) {
  try {
    const entries = Object.entries(state);
    const trimmed = entries.length > MAX_STATE_ENTRIES
      ? Object.fromEntries(entries.slice(entries.length - MAX_STATE_ENTRIES))
      : state;
    mkdirSync(dirname(statePath), { recursive: true });
    writeFileSync(statePath, JSON.stringify(trimmed), 'utf8');
  } catch {
    // 忽略状态落盘失败，不阻塞对话
  }
}

export function handlePostInvocationPayload(payload, options = {}) {
  if (!payload || typeof payload !== 'object') return {};
  const transcriptPath = String(payload.transcriptPath || '').trim();
  if (!transcriptPath) return {};

  const nowMs = options.nowMs ?? Date.now();
  const steps = readTranscriptTailLines(transcriptPath);
  const turn = extractLatestTurn(steps, nowMs);
  if (!turn || !turn.isFinal) return {};

  const convId = String(payload.conversationId || 'unknown').trim() || 'unknown';
  const renderKey = `${turn.turnStartStepIndex}:${turn.lastResponseStepIndex}`;
  const statePath = options.statePath || resolveStatePath(payload);
  const state = readState(statePath);
  if (state[convId] === renderKey) return {};

  const homeDir = options.homeDir ?? homedir();
  const env = options.env ?? process.env;
  const { models: pricingModels } = loadPricingModels({ homeDir, env, nowMs });
  const quotaRates = loadQuotaRates({ homeDir, env });
  const liveQuota = loadLiveQuotaSnapshot({ homeDir, env, nowMs });

  const dbPath = options.dbPath ?? resolveConversationDbPath(convId, { homeDir, env });
  const dbTelemetry = dbPath ? readConversationDbTelemetry(dbPath) : null;

  const usage = computeTurnQuotaUsage(turn, { pricingModels, quotaRates, liveQuota, dbTelemetry });
  const markdown = formatUsageFooterMarkdown(usage);
  if (!markdown) return {};

  state[convId] = renderKey;
  writeState(statePath, state);

  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: '',
          metadata: {
            user_markdown: markdown,
          },
        },
      },
    ],
  };
}

async function main() {
  try {
    const payload = await readStdinJson();
    const result = handlePostInvocationPayload(payload);
    process.stdout.write(JSON.stringify(result));
  } catch {
    process.stdout.write('{}');
  }
}

const isDirect = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isDirect) {
  main();
}
