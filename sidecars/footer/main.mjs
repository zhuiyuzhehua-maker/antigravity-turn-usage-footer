/**
 * @fileoverview Antigravity Sidecar 入口（对话结尾用量同行显示）。
 * 零端口监听、只读读取本地遥测与 DB、通过回环 CDP 将精简用量渲染在回复底部 `1m ago` 同行。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Response, SidecarApp } from 'sidecar_sdk';
import { createFooterInjector } from './lib/cdp-injector.mjs';
import { createTurnStore } from './lib/turn-store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.join(__dirname, 'web');
const DATA_DIR = String(process.env.PLUGIN_DATA || '').trim();
const SETTINGS_PATH = DATA_DIR ? path.join(DATA_DIR, 'settings.json') : '';

const SECURITY_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

const LOOPBACK_HOST_RE = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i;
const ALLOWED_ORIGIN_RE = /^(?:https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?|vscode-file:\/\/vscode-app)$/i;

function isSafeLoopbackRequest(req) {
  if (!req) return true;
  const headers = req.headers || {};
  const host = String(headers.host || headers.Host || '').trim();
  if (host && !LOOPBACK_HOST_RE.test(host)) return false;
  const origin = String(headers.origin || headers.Origin || '').trim();
  if (origin && origin !== 'null' && !ALLOWED_ORIGIN_RE.test(origin)) return false;
  return true;
}

function readSavedSettings() {
  try {
    if (!SETTINGS_PATH || !existsSync(SETTINGS_PATH)) return { enabled: true, compactEnabled: true };
    const raw = JSON.parse(readFileSync(SETTINGS_PATH, 'utf8'));
    return {
      enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : true,
      compactEnabled: typeof raw?.compactEnabled === 'boolean' ? raw.compactEnabled : true,
    };
  } catch {
    return { enabled: true, compactEnabled: true };
  }
}

function saveSettings(next) {
  try {
    if (!SETTINGS_PATH) return;
    mkdirSync(path.dirname(SETTINGS_PATH), { recursive: true });
    writeFileSync(SETTINGS_PATH, JSON.stringify({
      enabled: Boolean(next?.enabled),
      compactEnabled: Boolean(next?.compactEnabled),
    }), 'utf8');
  } catch {}
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    contentType: 'application/json; charset=utf-8',
    headers: SECURITY_HEADERS,
  });
}

async function readWebFile(fileName) {
  return readFile(path.join(WEB_DIR, path.basename(fileName)), 'utf8');
}

const turnStore = createTurnStore();
const injector = createFooterInjector({ turnStore });
const savedSettings = readSavedSettings();
if (!savedSettings.enabled) {
  void injector.setEnabled(false);
}
if (!savedSettings.compactEnabled) {
  void injector.setCompactEnabled(false);
}
injector.start();

const app = new SidecarApp();

app.page('/', async () => new Response(await readWebFile('index.html'), {
  contentType: 'text/html; charset=utf-8',
  headers: SECURITY_HEADERS,
}));

app.page('/styles.css', async () => new Response(await readWebFile('styles.css'), {
  contentType: 'text/css; charset=utf-8',
  headers: SECURITY_HEADERS,
}));

app.page('/app.js', async () => new Response(await readWebFile('app.js'), {
  contentType: 'application/javascript; charset=utf-8',
  headers: SECURITY_HEADERS,
}));

app.api('/api/status', async (_data, req) => {
  if (!isSafeLoopbackRequest(req)) return jsonResponse({ ok: false, error: 'Forbidden' }, 403);
  return jsonResponse({ ok: true, ...injector.getStatus() });
}, 'GET');

app.api('/api/toggle', async (data, req) => {
  if (!isSafeLoopbackRequest(req)) return jsonResponse({ ok: false, error: 'Forbidden' }, 403);
  const next = typeof data?.enabled === 'boolean' ? data.enabled : !injector.isEnabled();
  saveSettings({ enabled: next, compactEnabled: injector.isCompactEnabled() });
  const snap = await injector.setEnabled(next);
  return jsonResponse({ ok: true, ...snap });
}, 'POST');

app.api('/api/toggle-compact', async (data, req) => {
  if (!isSafeLoopbackRequest(req)) return jsonResponse({ ok: false, error: 'Forbidden' }, 403);
  const next = typeof data?.compactEnabled === 'boolean' ? data.compactEnabled : !injector.isCompactEnabled();
  saveSettings({ enabled: injector.isEnabled(), compactEnabled: next });
  const snap = await injector.setCompactEnabled(next);
  return jsonResponse({ ok: true, ...snap });
}, 'POST');

app.api('/api/rescan', async (_data, req) => {
  if (!isSafeLoopbackRequest(req)) return jsonResponse({ ok: false, error: 'Forbidden' }, 403);
  turnStore.clearCache();
  const snap = await injector.syncOnce();
  return jsonResponse({ ok: true, ...snap });
}, 'POST');

const shutdown = () => {
  void injector.dispose().finally(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

app.run();
