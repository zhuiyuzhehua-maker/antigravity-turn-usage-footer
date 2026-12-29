/**
 * @fileoverview 轻量回环 CDP 连接与同行页脚同步器（无端口监听、不改 app.asar）。
 */

import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { homedir } from 'node:os';
import path from 'node:path';
import {
  buildApplyExpression,
  buildClearFootersExpression,
  buildCollectComposersExpression,
  buildCollectExpression,
  buildCompactApplyExpression,
  buildDisposeExpression,
} from './page-script.mjs';

const LOOPBACK_WS_RE = /^ws:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+\//i;
const LOOPBACK_APP_RE = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+(?:\/|$)/i;
const EXCLUDED_URL_RE = /^(?:devtools|chrome-extension|chrome|about|vscode-webview|data|blob):/i;
const SYNC_INTERVAL_MS = 1500;

function getPortCandidates(env = process.env, platform = process.platform, homeDir = homedir()) {
  const list = [];
  if (platform === 'win32') {
    const appData = env?.APPDATA || path.join(homeDir, 'AppData', 'Roaming');
    list.push(path.join(appData, 'Antigravity', 'DevToolsActivePort'));
  } else if (platform === 'darwin') {
    list.push(path.join(homeDir, 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort'));
  } else {
    const xdg = env?.XDG_CONFIG_HOME || path.join(homeDir, '.config');
    list.push(path.join(xdg, 'Antigravity', 'DevToolsActivePort'));
  }
  return list;
}

function parsePort(raw) {
  const first = String(raw || '').split(/\r?\n/)[0]?.trim() || '';
  if (!/^\d+$/.test(first)) return null;
  const n = Number(first);
  return Number.isInteger(n) && n > 0 && n <= 65535 ? n : null;
}

function isCandidateTarget(target) {
  if (!target || target.type !== 'page') return false;
  const wsUrl = String(target.webSocketDebuggerUrl || '').trim();
  const pageUrl = String(target.url || '').trim();
  if (!LOOPBACK_WS_RE.test(wsUrl)) return false;
  if (!pageUrl || EXCLUDED_URL_RE.test(pageUrl)) return false;
  return LOOPBACK_APP_RE.test(pageUrl);
}

function fetchTargets(port, timeoutMs = 1500) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (err, val) => {
      if (done) return;
      done = true;
      if (err) reject(err);
      else resolve(val);
    };
    const req = http.get(
      { hostname: '127.0.0.1', port, path: '/json/list', agent: false, headers: { Connection: 'close' } },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          finish(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { body += c; });
        res.on('end', () => {
          try {
            const list = JSON.parse(body);
            finish(null, Array.isArray(list) ? list : []);
          } catch {
            finish(new Error('Invalid JSON'));
          }
        });
        res.on('error', finish);
      }
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error('Timeout')));
    req.on('error', finish);
  });
}

function evalCdp(wsUrl, expression, timeoutMs = 2500) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let settled = false;
    const id = Math.floor(Math.random() * 1e8) + 1;
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch {}
      if (err) reject(err);
      else resolve(val);
    };
    const timer = setTimeout(() => finish(new Error('CDP eval timeout')), timeoutMs);
    timer.unref?.();
    ws.addEventListener('open', () => {
      try {
        ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
      } catch (e) {
        finish(e);
      }
    });
    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data || ''));
        if (msg.id !== id) return;
        finish(null, msg.result?.result?.value);
      } catch {
        // 忽略无关事件
      }
    });
    ws.addEventListener('error', (err) => finish(err instanceof Error ? err : new Error('CDP WS error')));
  });
}

export function createFooterInjector({ turnStore }) {
  let enabled = true;
  let compactEnabled = true;
  let timer = null;
  let syncing = false;
  let lastStatus = {
    enabled: true,
    compactEnabled: true,
    connectedPages: 0,
    renderedCount: 0,
    compactCount: 0,
    lastSyncAt: null,
    lastError: '',
  };

  async function findTargets() {
    for (const filePath of getPortCandidates()) {
      try {
        if (!existsSync(filePath)) continue;
        const port = parsePort(readFileSync(filePath, 'utf8'));
        if (!port) continue;
        const list = await fetchTargets(port);
        const filtered = list.filter(isCandidateTarget);
        if (filtered.length > 0) return filtered;
      } catch {
        // 继续尝试下一个候选
      }
    }
    return [];
  }

  async function syncOnce() {
    if (syncing) return { ...lastStatus };
    syncing = true;
    try {
      const targets = await findTargets();
      if (!enabled && !compactEnabled) {
        for (const t of targets) {
          try { await evalCdp(t.webSocketDebuggerUrl, buildDisposeExpression()); } catch {}
        }
        lastStatus = {
          enabled: false,
          compactEnabled: false,
          connectedPages: targets.length,
          renderedCount: 0,
          compactCount: 0,
          lastSyncAt: new Date().toISOString(),
          lastError: '',
        };
        return { ...lastStatus };
      }

      let rendered = 0;
      let compactCount = 0;
      const collectExpr = buildCollectExpression();
      for (const t of targets) {
        try {
          const toolbars = await evalCdp(t.webSocketDebuggerUrl, collectExpr);
          if (enabled) {
            if (Array.isArray(toolbars) && toolbars.length > 0) {
              const updates = turnStore.resolveUpdates(toolbars);
              if (updates.length > 0) {
                const count = await evalCdp(t.webSocketDebuggerUrl, buildApplyExpression(updates));
                rendered += Number(count || 0);
              }
            }
          } else {
            await evalCdp(t.webSocketDebuggerUrl, buildClearFootersExpression());
          }

          if (compactEnabled) {
            const cids = await evalCdp(t.webSocketDebuggerUrl, buildCollectComposersExpression());
            const statesByCid = {};
            if (Array.isArray(cids)) {
              for (const cid of cids) {
                if (typeof cid !== 'string' || !cid) continue;
                const st = typeof turnStore.getLatestContextState === 'function'
                  ? turnStore.getLatestContextState(cid)
                  : null;
                if (st) statesByCid[cid] = st;
              }
            }
            const mounted = await evalCdp(t.webSocketDebuggerUrl, buildCompactApplyExpression(true, statesByCid));
            compactCount += Number(mounted || 0);
          } else {
            await evalCdp(t.webSocketDebuggerUrl, buildCompactApplyExpression(false, {}));
          }
        } catch {
          // 单窗口异常不影响其它窗口
        }
      }

      lastStatus = {
        enabled,
        compactEnabled,
        connectedPages: targets.length,
        renderedCount: rendered,
        compactCount,
        lastSyncAt: new Date().toISOString(),
        lastError: '',
      };
      return { ...lastStatus };
    } catch (err) {
      lastStatus = { ...lastStatus, lastError: String(err?.message || err || 'unknown') };
      return { ...lastStatus };
    } finally {
      syncing = false;
    }
  }

  async function setEnabled(next) {
    enabled = Boolean(next);
    return syncOnce();
  }

  async function setCompactEnabled(next) {
    compactEnabled = Boolean(next);
    return syncOnce();
  }

  function start() {
    if (timer) return;
    void syncOnce();
    timer = setInterval(() => {
      void syncOnce();
    }, SYNC_INTERVAL_MS);
    timer.unref?.();
  }

  async function dispose() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    enabled = false;
    compactEnabled = false;
    await syncOnce();
  }

  return {
    start,
    dispose,
    syncOnce,
    setEnabled,
    setCompactEnabled,
    isEnabled: () => enabled,
    isCompactEnabled: () => compactEnabled,
    getStatus: () => ({ ...lastStatus }),
  };
}
