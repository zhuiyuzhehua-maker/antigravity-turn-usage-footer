/**
 * @fileoverview 注入 Antigravity 聊天页面底部工具栏（与 `1m ago` 同行同字号同色）的纯 DOM 脚本生成器。
 * 严格遵循 R4：零 innerHTML、仅用 createElement / textContent、可干净卸载。
 */

export const RUNTIME_GLOBAL = '__tufInlineFooterRuntime__';
export const STYLE_ID = 'tuf-inline-footer-style';
export const TOOLTIP_ID = 'tuf-inline-footer-tooltip';

/**
 * 构建安装/收集工具栏的表达式，返回页面上所有回复底部工具栏元数据。
 */
export function buildCollectExpression() {
  return `(() => {
    try {
      const G = ${JSON.stringify(RUNTIME_GLOBAL)};
      if (!window[G]) {
        const style = document.getElementById(${JSON.stringify(STYLE_ID)}) || document.createElement('style');
        style.id = ${JSON.stringify(STYLE_ID)};
        style.textContent = \`
          #${TOOLTIP_ID} {
            position: fixed;
            z-index: 2147483000;
            pointer-events: none;
            display: none;
            min-width: 260px;
            max-width: 400px;
            padding: 8px 11px;
            border-radius: 8px;
            font-size: 12px;
            line-height: 1.55;
            color: var(--popover-foreground, #e4e4e7);
            background: var(--popover, rgba(24, 24, 27, 0.96));
            border: 1px solid var(--border, rgba(255, 255, 255, 0.12));
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
            backdrop-filter: blur(10px);
            font-variant-numeric: tabular-nums;
          }
          #${TOOLTIP_ID} .tuf-row {
            display: flex;
            justify-content: space-between;
            gap: 14px;
          }
          #${TOOLTIP_ID} .tuf-k {
            color: var(--muted-foreground, #8e8e93);
            white-space: nowrap;
            flex: none;
          }
          #${TOOLTIP_ID} .tuf-v {
            color: var(--popover-foreground, #e4e4e7);
            text-align: right;
            white-space: nowrap;
          }
          [data-tuf-inline] {
            cursor: default;
            font-variant-numeric: tabular-nums;
          }
          [data-tuf-inline]:hover {
            color: var(--foreground, #d4d4d8);
          }
        \`;
        if (!style.parentNode) document.head.appendChild(style);

        const tip = document.getElementById(${JSON.stringify(TOOLTIP_ID)}) || document.createElement('div');
        tip.id = ${JSON.stringify(TOOLTIP_ID)};
        if (!tip.parentNode) document.body.appendChild(tip);

        const rowsMap = new Map();
        const showTip = (el) => {
          const key = el.getAttribute('data-tuf-inline');
          const rows = rowsMap.get(key);
          if (!Array.isArray(rows) || rows.length === 0) return;
          while (tip.firstChild) tip.removeChild(tip.firstChild);
          for (const pair of rows) {
            const row = document.createElement('div');
            row.className = 'tuf-row';
            const kEl = document.createElement('span');
            kEl.className = 'tuf-k';
            kEl.textContent = String(pair[0] || '');
            const vEl = document.createElement('span');
            vEl.className = 'tuf-v';
            vEl.textContent = String(pair[1] || '');
            row.appendChild(kEl);
            row.appendChild(vEl);
            tip.appendChild(row);
          }
          tip.style.display = 'block';
          const rect = el.getBoundingClientRect();
          const tw = tip.offsetWidth || 300;
          const th = tip.offsetHeight || 160;
          let left = rect.left;
          let top = rect.top - th - 8;
          if (left + tw > window.innerWidth - 10) left = Math.max(10, window.innerWidth - tw - 10);
          if (left < 10) left = 10;
          if (top < 10) top = Math.min(window.innerHeight - th - 10, rect.bottom + 8);
          tip.style.left = left + 'px';
          tip.style.top = top + 'px';
        };
        const hideTip = () => { tip.style.display = 'none'; };

        const onOver = (e) => {
          const t = e.target && e.target.closest ? e.target.closest('[data-tuf-inline]') : null;
          if (t) showTip(t);
        };
        const onOut = (e) => {
          const t = e.target && e.target.closest ? e.target.closest('[data-tuf-inline]') : null;
          if (t) hideTip();
        };
        document.addEventListener('pointerover', onOver, true);
        document.addEventListener('pointerout', onOut, true);
        window.addEventListener('scroll', hideTip, true);

        const toSec = (ts) => {
          if (!ts) return null;
          if (typeof ts === 'number' && Number.isFinite(ts)) return ts > 1e12 ? Math.floor(ts / 1000) : Math.floor(ts);
          if (typeof ts === 'object' && ts.seconds !== undefined) {
            const n = Number(ts.seconds);
            return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
          }
          if (typeof ts === 'string') {
            const ms = Date.parse(ts);
            return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
          }
          return null;
        };

        window[G] = {
          rowsMap,
          collect() {
            const nodes = document.querySelectorAll('[data-testid="cascade-system-message-toolbar"]');
            const pathMatch = location.pathname.match(/\\/c\\/([a-zA-Z0-9_-]+)/);
            const fallbackCid = pathMatch ? pathMatch[1] : '';
            const out = [];
            let i = 0;
            for (const tb of nodes) {
              const row = tb.firstElementChild;
              if (!row) continue;
              const fk = Object.keys(tb).find((k) => k.startsWith('__reactFiber$'));
              let cascadeId = '';
              let steps = null;
              if (fk) {
                for (let f = tb[fk], d = 0; f && d < 12; f = f.return, d++) {
                  const p = f.memoizedProps;
                  if (!p) continue;
                  if (!steps && Array.isArray(p.steps)) steps = p.steps;
                  if (!cascadeId && typeof p.cascadeId === 'string' && p.cascadeId) cascadeId = p.cascadeId;
                }
              }
              cascadeId = cascadeId || fallbackCid;
              if (!cascadeId) continue;
              let firstSec = null;
              let lastSec = null;
              let execId = '';
              if (Array.isArray(steps) && steps.length > 0) {
                for (const s of steps) {
                  const sec = toSec(s?.metadata?.createdAt);
                  if (sec !== null) {
                    if (firstSec === null || sec < firstSec) firstSec = sec;
                    if (lastSec === null || sec > lastSec) lastSec = sec;
                  }
                  if (!execId && typeof s?.metadata?.executionId === 'string' && s.metadata.executionId) {
                    execId = s.metadata.executionId;
                  }
                }
              }
              const key = execId ? (cascadeId + ':' + execId) : (cascadeId + ':' + (firstSec || i) + ':' + i);
              tb.setAttribute('data-tuf-tb-key', key);
              out.push({ key, cascadeId, firstSec, lastSec, domIdx: i });
              i++;
            }
            return out;
          },
          apply(updates) {
            if (!Array.isArray(updates)) return 0;
            const byKey = new Map();
            for (const u of updates) {
              if (u && typeof u.key === 'string') byKey.set(u.key, u);
            }
            const tbs = document.querySelectorAll('[data-testid="cascade-system-message-toolbar"]');
            let applied = 0;
            const aliveKeys = new Set();
            for (const tb of tbs) {
              const key = tb.getAttribute('data-tuf-tb-key');
              if (!key) continue;
              const u = byKey.get(key);
              if (!u) continue;
              aliveKeys.add(key);
              const row = tb.firstElementChild;
              if (!row) continue;
              let span = row.querySelector('[data-tuf-inline]');
              if (!span) {
                span = document.createElement('span');
                // 复用 Antigravity 时间戳 span 完全一致的类名：同字号、同色、同行、自动换行
                span.className = 'text-sm text-muted-foreground select-none px-1 whitespace-nowrap';
                row.appendChild(span);
              }
              if (span.getAttribute('data-tuf-inline') !== key) {
                span.setAttribute('data-tuf-inline', key);
              }
              if (span.textContent !== u.text) {
                span.textContent = u.text;
              }
              rowsMap.set(key, Array.isArray(u.tooltipRows) ? u.tooltipRows : []);
              applied++;
            }
            for (const k of [...rowsMap.keys()]) {
              if (!aliveKeys.has(k)) rowsMap.delete(k);
            }
            return applied;
          },
          dispose() {
            document.removeEventListener('pointerover', onOver, true);
            document.removeEventListener('pointerout', onOut, true);
            window.removeEventListener('scroll', hideTip, true);
            document.querySelectorAll('[data-tuf-inline]').forEach((el) => el.remove());
            document.querySelectorAll('[data-tuf-tb-key]').forEach((el) => el.removeAttribute('data-tuf-tb-key'));
            document.getElementById(${JSON.stringify(TOOLTIP_ID)})?.remove();
            document.getElementById(${JSON.stringify(STYLE_ID)})?.remove();
            delete window[G];
          },
        };
      }
      return window[G].collect();
    } catch {
      return [];
    }
  })()`;
}

export function buildApplyExpression(updates) {
  return `(() => {
    const rt = window[${JSON.stringify(RUNTIME_GLOBAL)}];
    return rt ? rt.apply(${JSON.stringify(updates || [])}) : 0;
  })()`;
}

export function buildDisposeExpression() {
  return `(() => {
    const rt = window[${JSON.stringify(RUNTIME_GLOBAL)}];
    if (rt && typeof rt.dispose === 'function') rt.dispose();
    return true;
  })()`;
}
