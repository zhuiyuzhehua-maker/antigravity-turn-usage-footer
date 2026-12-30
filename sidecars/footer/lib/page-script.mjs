/**
 * @fileoverview 注入 Antigravity 聊天页面底部工具栏（与 `1m ago` 同行同字号同色）
 * 以及对话框底栏 `/compact` 一键压缩胶囊按钮的纯 DOM 脚本生成器。
 * 严格遵循 R4：零 innerHTML、仅用 createElement / createElementNS / textContent、可干净卸载。
 */

export const RUNTIME_GLOBAL = '__tufInlineFooterRuntime__';
export const RUNTIME_VERSION = 6;
export const STYLE_ID = 'tuf-inline-footer-style';
export const TOOLTIP_ID = 'tuf-inline-footer-tooltip';
export const COMPACT_ATTR = 'data-tuf-compact-btn';

const RUNTIME_CSS = `
  #${TOOLTIP_ID} {
    position: fixed;
    z-index: 2147483000;
    pointer-events: none;
    display: none;
    box-sizing: border-box;
    width: max-content;
    min-width: min(240px, calc(100vw - 20px));
    max-width: min(380px, calc(100vw - 20px));
    max-height: calc(100vh - 20px);
    overflow: hidden;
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
    align-items: flex-start;
    gap: 12px;
  }
  #${TOOLTIP_ID} .tuf-k {
    color: var(--muted-foreground, #8e8e93);
    white-space: nowrap;
    flex: 0 0 auto;
  }
  #${TOOLTIP_ID} .tuf-v {
    color: var(--popover-foreground, #e4e4e7);
    text-align: right;
    white-space: normal;
    overflow-wrap: anywhere;
    word-break: break-word;
    min-width: 0;
    flex: 1 1 auto;
  }
  #${TOOLTIP_ID} .tuf-v.tuf-tone-warn {
    color: #f59e0b;
    font-weight: 500;
  }
  #${TOOLTIP_ID} .tuf-v.tuf-tone-danger {
    color: #f87171;
    font-weight: 600;
  }
  #${TOOLTIP_ID} .tuf-v.tuf-tone-ok {
    color: #34d399;
    font-weight: 500;
  }
  [data-tuf-inline] {
    cursor: default;
    font-variant-numeric: tabular-nums;
  }
  [data-tuf-inline]:hover {
    color: var(--foreground, #d4d4d8);
  }
  [data-tuf-inline] .tuf-tone-warn {
    color: #e5900b;
    font-weight: 500;
  }
  [data-tuf-inline] .tuf-tone-danger {
    color: #ef4444;
    font-weight: 600;
  }
  [data-tuf-inline] .tuf-tone-ok {
    color: #34d399;
    font-weight: 500;
  }
  .agy-composer-footer > [${COMPACT_ATTR}] {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 24px;
    min-width: 24px;
    margin: 0 4px;
    padding: 0 8px;
    border-radius: 9999px;
    border: 1px solid var(--border, rgba(128, 128, 128, 0.2));
    background: transparent;
    color: var(--muted-foreground, #87888f);
    font-family: inherit;
    font-size: 12px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    user-select: none;
    outline: none;
    -webkit-app-region: no-drag;
    transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease, transform 0.08s ease, opacity 0.14s ease;
  }
  .agy-composer-footer > [${COMPACT_ATTR}]:hover {
    background: var(--secondary, rgba(128, 128, 128, 0.14));
    color: var(--foreground, #f4f4f5);
    border-color: color-mix(in srgb, var(--foreground, #ffffff) 16%, transparent);
  }
  .agy-composer-footer > [${COMPACT_ATTR}]:active {
    transform: scale(0.96);
  }
  .agy-composer-footer > [${COMPACT_ATTR}]:focus-visible {
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary, #2f71e3) 45%, transparent);
  }
  .agy-composer-footer > [${COMPACT_ATTR}] .tuf-cb-icon {
    width: 13px;
    height: 13px;
    flex: none;
    display: block;
  }
  .agy-composer-footer > [${COMPACT_ATTR}][data-tuf-narrow="true"] {
    width: 24px;
    padding: 0;
  }
  .agy-composer-footer > [${COMPACT_ATTR}][data-tuf-narrow="true"] .tuf-cb-label {
    display: none;
  }
  .agy-composer-footer > [${COMPACT_ATTR}][data-tuf-level="warn"] {
    color: #f59e0b;
    border-color: color-mix(in srgb, #f59e0b 40%, transparent);
    background: color-mix(in srgb, #f59e0b 10%, transparent);
  }
  .agy-composer-footer > [${COMPACT_ATTR}][data-tuf-level="warn"]:hover {
    color: #fbbf24;
    border-color: color-mix(in srgb, #f59e0b 60%, transparent);
    background: color-mix(in srgb, #f59e0b 18%, transparent);
  }
  .agy-composer-footer > [${COMPACT_ATTR}][data-tuf-level="danger"] {
    color: #f87171;
    border-color: color-mix(in srgb, #ef4444 45%, transparent);
    background: color-mix(in srgb, #ef4444 12%, transparent);
  }
  .agy-composer-footer > [${COMPACT_ATTR}][data-tuf-level="danger"]:hover {
    color: #fca5a5;
    border-color: color-mix(in srgb, #ef4444 65%, transparent);
    background: color-mix(in srgb, #ef4444 20%, transparent);
  }
  .agy-composer-footer > [${COMPACT_ATTR}][data-tuf-phase="busy"] {
    opacity: 0.85;
    cursor: progress;
  }
  .agy-composer-footer > [${COMPACT_ATTR}][data-tuf-phase="busy"] .tuf-cb-icon {
    animation: tuf-cb-pulse 0.9s ease-in-out infinite;
  }
  .agy-composer-footer > [${COMPACT_ATTR}][data-tuf-phase="sent"] {
    color: #34d399;
    border-color: color-mix(in srgb, #10b981 42%, transparent);
    background: color-mix(in srgb, #10b981 12%, transparent);
  }
  .agy-composer-footer > [${COMPACT_ATTR}][data-tuf-phase="error"] {
    color: #f87171;
    border-color: color-mix(in srgb, #ef4444 45%, transparent);
    background: color-mix(in srgb, #ef4444 10%, transparent);
  }
  .agy-composer-footer > [${COMPACT_ATTR}][data-tuf-running="true"] {
    opacity: 0.6;
  }
  @keyframes tuf-cb-pulse {
    0%, 100% { transform: scaleY(1); opacity: 0.8; }
    50% { transform: scaleY(0.72); opacity: 1; }
  }
`;

/**
 * 构建安装/收集工具栏与对话框状态的表达式。
 * 返回页面上所有回复底部工具栏元数据（保持旧版返回值兼容）。
 */
export function buildCollectExpression() {
  return `(() => {
    try {
      const G = ${JSON.stringify(RUNTIME_GLOBAL)};
      const VER = ${JSON.stringify(RUNTIME_VERSION)};
      const COMPACT_ATTR = ${JSON.stringify(COMPACT_ATTR)};
      const NON_MAIN_SEL = '[data-side-panel-composer], [data-testid="side-question-tab-content"], [data-testid="subagent-tab-composer"], [data-testid="voice-dock-composer"]';
      const SVG_NS = 'http://www.w3.org/2000/svg';

      if (window[G] && (Number(window[G].version) || 0) < VER && typeof window[G].dispose === 'function') {
        try { window[G].dispose(); } catch {}
      }
      if (!window[G]) {
        const style = document.getElementById(${JSON.stringify(STYLE_ID)}) || document.createElement('style');
        style.id = ${JSON.stringify(STYLE_ID)};
        style.textContent = ${JSON.stringify(RUNTIME_CSS)};
        if (!style.parentNode) document.head.appendChild(style);

        const tip = document.getElementById(${JSON.stringify(TOOLTIP_ID)}) || document.createElement('div');
        tip.id = ${JSON.stringify(TOOLTIP_ID)};
        if (!tip.parentNode) document.body.appendChild(tip);

        const rowsMap = new Map();
        const compactStateMap = new Map();
        const compactBtnMeta = new WeakMap();
        let compactEnabled = false;
        let tipAnchor = null;
        let toastTimer = null;

        const fmtTok = (n) => {
          const v = Number(n || 0);
          if (!Number.isFinite(v) || v <= 0) return '0';
          if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M';
          if (v >= 1e3) return (v / 1e3).toFixed(1) + 'k';
          return String(Math.round(v));
        };

        const positionTip = (el) => {
          if (!el || !document.body.contains(el)) return;
          const rect = el.getBoundingClientRect();
          const tipRect = tip.getBoundingClientRect();
          const tw = tipRect.width || tip.offsetWidth || 260;
          const th = tipRect.height || tip.offsetHeight || 96;
          let left = rect.left;
          let top = rect.top - th - 8;
          if (el.hasAttribute(COMPACT_ATTR)) {
            left = rect.left + rect.width / 2 - tw / 2;
          }
          if (left + tw > window.innerWidth - 10) left = Math.max(10, window.innerWidth - tw - 10);
          if (left < 10) left = 10;
          if (top < 10) top = Math.min(window.innerHeight - th - 10, rect.bottom + 8);
          if (top < 10) top = 10;
          tip.style.left = Math.round(left) + 'px';
          tip.style.top = Math.round(top) + 'px';
        };

        const expandTipRows = (rows) => {
          const out = [];
          for (const pair of rows) {
            const k = String(pair[0] || '');
            const v = String(pair[1] || '');
            const tone = pair[2] === 'warn' || pair[2] === 'danger' || pair[2] === 'ok' ? pair[2] : '';
            if ((k === '上下文' || k === '缓存雪崩') && v.length > 26 && v.includes(' · ')) {
              const idx = v.indexOf(' · ');
              const head = v.slice(0, idx).trim();
              const tail = v.slice(idx + 3).trim();
              if (head && tail) {
                out.push([k, head, tone]);
                out.push([k === '上下文' ? '建议' : '详情', tail, tone]);
                continue;
              }
            }
            out.push([k, v, tone]);
          }
          return out;
        };

        const renderTipRows = (el, rows) => {
          if (!Array.isArray(rows) || rows.length === 0) return;
          while (tip.firstChild) tip.removeChild(tip.firstChild);
          for (const pair of expandTipRows(rows)) {
            const row = document.createElement('div');
            row.className = 'tuf-row';
            const kEl = document.createElement('span');
            kEl.className = 'tuf-k';
            kEl.textContent = pair[0];
            const vEl = document.createElement('span');
            const tone = pair[2] ? ' tuf-tone-' + pair[2] : '';
            vEl.className = 'tuf-v' + tone;
            vEl.textContent = pair[1];
            row.appendChild(kEl);
            row.appendChild(vEl);
            tip.appendChild(row);
          }
          tipAnchor = el;
          tip.style.display = 'block';
          positionTip(el);
        };

        const showToast = (el, title, detail, tone = 'warn', durationMs = 2400) => {
          clearTimeout(toastTimer);
          renderTipRows(el, [[title, detail, tone]]);
          toastTimer = setTimeout(() => {
            if (tipAnchor === el) {
              tip.style.display = 'none';
              tipAnchor = null;
            }
          }, durationMs);
        };

        const showTip = (el) => {
          if (el.hasAttribute(COMPACT_ATTR)) {
            const rows = buildCompactTooltipRows(el);
            renderTipRows(el, rows);
            return;
          }
          const key = el.getAttribute('data-tuf-inline');
          const rows = rowsMap.get(key);
          renderTipRows(el, rows);
        };

        const hideTip = () => {
          clearTimeout(toastTimer);
          tip.style.display = 'none';
          tipAnchor = null;
        };

        const onOver = (e) => {
          const t = e.target && e.target.closest ? e.target.closest('[data-tuf-inline], [' + COMPACT_ATTR + ']') : null;
          if (t) showTip(t);
        };
        const onOut = (e) => {
          const t = e.target && e.target.closest ? e.target.closest('[data-tuf-inline], [' + COMPACT_ATTR + ']') : null;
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

        const createSvgIcon = (kind) => {
          const svg = document.createElementNS(SVG_NS, 'svg');
          svg.setAttribute('viewBox', '0 0 16 16');
          svg.setAttribute('fill', 'none');
          svg.setAttribute('stroke', 'currentColor');
          svg.setAttribute('stroke-width', '1.6');
          svg.setAttribute('stroke-linecap', 'round');
          svg.setAttribute('stroke-linejoin', 'round');
          svg.setAttribute('aria-hidden', 'true');
          svg.setAttribute('class', 'tuf-cb-icon');
          const paths = kind === 'check'
            ? ['M3.2 8.4l3 3 6.6-6.8']
            : ['M5 2.5L8 5.5l3-3', 'M3.2 8h9.6', 'M5 13.5L8 10.5l3 3'];
          for (const d of paths) {
            const p = document.createElementNS(SVG_NS, 'path');
            p.setAttribute('d', d);
            svg.appendChild(p);
          }
          return svg;
        };

        const findMainComposers = () => {
          const out = [];
          const footers = document.querySelectorAll('.agy-composer-footer');
          for (const footer of footers) {
            if (footer.closest(NON_MAIN_SEL)) continue;
            const view = footer.closest('[data-testid="conversation-view"]');
            const cascadeId = view?.getAttribute('data-cascade-id') || '';
            if (!/^[a-zA-Z0-9_-]{8,80}$/.test(cascadeId)) continue;
            const left = footer.firstElementChild;
            const right = footer.lastElementChild;
            if (!left || !right || left === right) continue;
            out.push({ footer, left, right, view, cascadeId });
          }
          return out;
        };

        const readNativeCtxPct = (footer) => {
          const btn = footer.querySelector('[data-testid="context-usage-indicator"]');
          const aria = btn?.getAttribute('aria-label') || '';
          const m = aria.match(/(\\d+(?:\\.\\d+)?)%/);
          return m ? Number(m[1]) : null;
        };

        const isComposerRunning = (footer) => {
          const cancelBtn = footer.querySelector('[data-testid="input-cancel-button"]');
          const sendBtn = footer.querySelector('[data-testid="send-button"]');
          return Boolean(cancelBtn && !sendBtn);
        };

        const readComposerDraftPresent = (box) => {
          const editor = box?.querySelector('[data-lexical-editor="true"]');
          if (!editor) return { editor: null, hasDraft: false };
          const text = String(editor.textContent || '').trim();
          const hasMention = Boolean(editor.querySelector('[data-uri^="slashCommand:"], [data-quotable-inline="true"], [data-beautiful-mention], [data-testid="chat-mention-chip"]'));
          return { editor, hasDraft: text.length > 0 || hasMention };
        };

        const buildCompactTooltipRows = (btn) => {
          const meta = compactBtnMeta.get(btn);
          const cid = btn.getAttribute('data-tuf-cid') || meta?.cascadeId || '';
          const st = compactStateMap.get(cid) || null;
          const footer = btn.closest('.agy-composer-footer');
          const nativePct = footer ? readNativeCtxPct(footer) : null;
          const running = footer ? isComposerRunning(footer) : false;
          const rows = [['命令', '/compact（压缩上下文）']];
          if (st?.compacted) {
            rows.push(['状态', '已完成压缩，待下轮重算', 'ok']);
            if (st.preCompactTokens > 0) {
              const prePct = Number.isFinite(st.preCompactPct) ? st.preCompactPct : null;
              const preBase = st.maxContextTokens > 0
                ? fmtTok(st.preCompactTokens) + ' / ' + fmtTok(st.maxContextTokens) + (prePct !== null ? ' (' + prePct.toFixed(1) + '%)' : '')
                : fmtTok(st.preCompactTokens);
              rows.push(['压缩前', preBase]);
            }
            if (st.compactions > 0) rows.push(['历史压缩', st.compactions + ' 次']);
            rows.push(['说明', running ? '正在生成回复，完成后显示最新上下文' : '下次发消息后自动重新测算最新上下文']);
            return rows;
          }
          if (st && st.contextTokens > 0) {
            const pct = Number.isFinite(st.contextPct) ? st.contextPct : nativePct;
            const base = st.maxContextTokens > 0
              ? fmtTok(st.contextTokens) + ' / ' + fmtTok(st.maxContextTokens) + (pct !== null ? ' (' + pct.toFixed(1) + '%)' : '')
              : fmtTok(st.contextTokens);
            const tone = st.alertLevel === 'danger' ? 'danger' : st.alertLevel === 'warn' ? 'warn' : '';
            rows.push(['当前上下文', base, tone]);
            if (st.compactions > 0) rows.push(['历史压缩', st.compactions + ' 次']);
          } else if (nativePct !== null) {
            const tone = nativePct >= 90 ? 'danger' : nativePct >= 75 ? 'warn' : '';
            rows.push(['当前上下文', nativePct.toFixed(0) + '%', tone]);
          }
          if (running) {
            rows.push(['状态', '对话正在回复中，完成后可一键压缩', 'warn']);
          } else if (st?.alertLevel === 'danger') {
            rows.push(['建议', '已达 200k 线，建议立即压缩或开新窗', 'danger']);
          } else if (st?.alertLevel === 'warn') {
            rows.push(['建议', '已达 140k 线，建议点击压缩瘦身', 'warn']);
          } else {
            rows.push(['说明', '点击后填入并发送原生 /compact 命令']);
          }
          return rows;
        };

        const setBtnVisual = (btn, phase, labelOverride) => {
          btn.setAttribute('data-tuf-phase', phase);
          const iconKind = phase === 'sent' ? 'check' : 'collapse';
          if (btn.getAttribute('data-tuf-icon') !== iconKind) {
            const oldIcon = btn.querySelector('.tuf-cb-icon');
            const newIcon = createSvgIcon(iconKind);
            if (oldIcon) oldIcon.replaceWith(newIcon);
            else btn.insertBefore(newIcon, btn.firstChild);
            btn.setAttribute('data-tuf-icon', iconKind);
          }
          const labelEl = btn.querySelector('.tuf-cb-label');
          if (labelEl) {
            labelEl.textContent = labelOverride || '压缩';
          }
        };

        const wait = (ms) => new Promise((r) => setTimeout(r, ms));

        const findCompactMenuOption = () => {
          const menus = document.querySelectorAll('[data-mention-menu], [data-testid="chat-mention-menu"], [role="listbox"]');
          for (const menu of menus) {
            const options = menu.querySelectorAll('[role="option"]');
            for (const opt of options) {
              const labelEl = opt.querySelector('[data-testid="menu-option-label"]');
              const raw = String(labelEl?.textContent || opt.textContent || '').trim().toLowerCase();
              const norm = raw.replace(/^\\/+/, '').split(/\\s+/)[0];
              if (norm === 'compact') {
                // 原生 slash 菜单的 onClickCapture 绑在 [role="option"] 内部的子 div 上
                const rowTarget = labelEl?.parentElement && opt.contains(labelEl.parentElement) && labelEl.parentElement !== opt
                  ? labelEl.parentElement
                  : (labelEl || opt);
                return { option: opt, rowTarget, labelEl };
              }
            }
          }
          return null;
        };

        const hasSlashPill = (editor) => {
          if (!editor) return false;
          return Boolean(editor.querySelector('[data-uri^="slashCommand:compact"], [data-uri^="slashCommand:"], [data-quotable-inline="true"], [data-beautiful-mention], [data-lexical-beautiful-mention-trigger="/"], [data-testid="chat-mention-chip"]'));
        };

        const dispatchEnterSubmit = (editor) => {
          try {
            editor.focus();
            editor.dispatchEvent(new KeyboardEvent('keydown', {
              key: 'Enter',
              code: 'Enter',
              keyCode: 13,
              which: 13,
              bubbles: true,
              cancelable: true,
            }));
          } catch {}
        };

        const cleanupInsertedSlashText = (editor) => {
          try {
            if (hasSlashPill(editor)) return;
            const txt = String(editor?.textContent || '').trim();
            if (txt !== '/compact') return;
            editor.focus();
            document.execCommand('selectAll', false, null);
            document.execCommand('delete', false, null);
          } catch {}
        };

        const clickSendIfReady = (box, editor) => {
          const sb = box.querySelector('[data-testid="send-button"]');
          if (sb && !sb.disabled) {
            sb.click();
            return true;
          }
          dispatchEnterSubmit(editor);
          return false;
        };

        const triggerCompactClick = async (btn) => {
          const meta = compactBtnMeta.get(btn) || { busy: false, lastSentAt: 0 };
          compactBtnMeta.set(btn, meta);
          if (meta.busy || Date.now() - meta.lastSentAt < 1500) return;

          const footer = btn.closest('.agy-composer-footer');
          const box = btn.closest('[data-testid="agent-input-box"]') || footer?.parentElement;
          if (!footer || !box) return;

          if (isComposerRunning(footer)) {
            showToast(btn, '暂无法压缩', '对话正在回复中，请完成后再试', 'warn');
            return;
          }

          const { editor, hasDraft } = readComposerDraftPresent(box);
          if (!editor) {
            showToast(btn, '未找到输入框', '请手动在对话框输入 /compact', 'danger');
            return;
          }
          if (hasDraft) {
            showToast(btn, '草稿已保护', '输入框有未发送内容，请先发送或清空', 'warn', 2800);
            return;
          }

          meta.busy = true;
          setBtnVisual(btn, 'busy', '压缩中…');
          let insertedText = false;
          try {
            editor.focus();
            await wait(30);
            // Lexical 会异步更新 DOM，绝不能依赖同步 textContent 或 execCommand 返回值直接抛错
            insertedText = Boolean(document.execCommand('insertText', false, '/compact'));

            let match = null;
            for (let i = 0; i < 40; i++) {
              match = findCompactMenuOption();
              if (match) break;
              await wait(25);
            }

            if (!match) {
              cleanupInsertedSlashText(editor);
              setBtnVisual(btn, 'error', '未找到');
              showToast(btn, '未能打开菜单', '未检测到 /compact 选项，已清空', 'danger', 2800);
              setTimeout(() => setBtnVisual(btn, 'idle', '压缩'), 1600);
              return;
            }

            // 先 hover 高亮再直击绑定 onClickCapture 的内部行元素
            match.rowTarget.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true, cancelable: true }));
            match.rowTarget.click();

            let hasPill = false;
            for (let i = 0; i < 28; i++) {
              hasPill = hasSlashPill(editor);
              if (hasPill) break;
              if (i === 6) {
                const retryMatch = findCompactMenuOption();
                if (retryMatch) {
                  (retryMatch.labelEl || retryMatch.rowTarget).click();
                } else if (String(editor.textContent || '').trim() === '/compact') {
                  dispatchEnterSubmit(editor);
                }
              }
              await wait(25);
            }

            if (!hasPill) {
              cleanupInsertedSlashText(editor);
              setBtnVisual(btn, 'error', '重试');
              showToast(btn, '选中失败', '未能生成 /compact 命令标签，已取消', 'danger', 2600);
              setTimeout(() => setBtnVisual(btn, 'idle', '压缩'), 1600);
              return;
            }

            // 等待发送按钮解锁后直接触发发送
            let sendReady = false;
            for (let i = 0; i < 24; i++) {
              const sb = box.querySelector('[data-testid="send-button"]');
              if (sb && !sb.disabled) {
                sendReady = true;
                break;
              }
              await wait(25);
            }
            if (sendReady) {
              clickSendIfReady(box, editor);
            } else {
              dispatchEnterSubmit(editor);
            }

            // 校验是否真正发出，未发出则补发一次
            let cleared = false;
            for (let i = 0; i < 20; i++) {
              await wait(30);
              if (isComposerRunning(footer) || (!hasSlashPill(editor) && !String(editor.textContent || '').trim())) {
                cleared = true;
                break;
              }
              if (i === 6) {
                clickSendIfReady(box, editor);
              }
            }

            if (cleared) {
              meta.lastSentAt = Date.now();
              setBtnVisual(btn, 'sent', '已发送');
              showToast(btn, '已发送 /compact', '正在压缩当前对话上下文', 'ok', 1800);
              setTimeout(() => setBtnVisual(btn, 'idle', '压缩'), 1800);
            } else {
              setBtnVisual(btn, 'idle', '压缩');
              showToast(btn, '已填入 /compact', '未自动发送成功，请直接按回车发送', 'warn', 2800);
            }
          } catch (err) {
            if (insertedText) cleanupInsertedSlashText(editor);
            setBtnVisual(btn, 'error', '失败');
            const detail = err && err.message ? String(err.message).slice(0, 48) : '请手动在输入框发送 /compact';
            showToast(btn, '触发失败', detail, 'danger', 2800);
            setTimeout(() => setBtnVisual(btn, 'idle', '压缩'), 1600);
          } finally {
            meta.busy = false;
          }
        };

        const createCompactButton = (cascadeId) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute(COMPACT_ATTR, '1');
          btn.setAttribute('data-tuf-cid', cascadeId);
          btn.setAttribute('data-tuf-phase', 'idle');
          btn.setAttribute('data-tuf-icon', 'collapse');
          btn.setAttribute('data-no-drag', 'true');
          btn.setAttribute('aria-label', '压缩上下文 (/compact)');
          btn.appendChild(createSvgIcon('collapse'));
          const label = document.createElement('span');
          label.className = 'tuf-cb-label';
          label.textContent = '压缩';
          btn.appendChild(label);
          compactBtnMeta.set(btn, { cascadeId, busy: false, lastSentAt: 0 });
          btn.addEventListener('mousedown', (e) => {
            // 防止抢占输入框焦点引起菜单闪退
            e.preventDefault();
          });
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            void triggerCompactClick(btn);
          });
          return btn;
        };

        const syncCompactLayout = () => {
          if (!compactEnabled) return;
          const composers = findMainComposers();
          const alive = new Set();
          for (const { footer, right, cascadeId } of composers) {
            let btn = null;
            for (const child of footer.children) {
              if (child.hasAttribute && child.hasAttribute(COMPACT_ATTR)) {
                btn = child;
                break;
              }
            }
            if (!btn) {
              btn = createCompactButton(cascadeId);
              footer.insertBefore(btn, right);
            } else if (btn.getAttribute('data-tuf-cid') !== cascadeId) {
              btn.setAttribute('data-tuf-cid', cascadeId);
              const meta = compactBtnMeta.get(btn);
              if (meta) meta.cascadeId = cascadeId;
            }
            alive.add(btn);

            const st = compactStateMap.get(cascadeId) || null;
            const nativePct = readNativeCtxPct(footer);
            let level = '';
            if (st?.compacted) {
              level = '';
            } else if (st?.alertLevel === 'danger' || (!st && nativePct !== null && nativePct >= 90)) level = 'danger';
            else if (st?.alertLevel === 'warn' || (!st && nativePct !== null && nativePct >= 75)) level = 'warn';
            if (level) btn.setAttribute('data-tuf-level', level);
            else btn.removeAttribute('data-tuf-level');

            const running = isComposerRunning(footer);
            if (running) btn.setAttribute('data-tuf-running', 'true');
            else btn.removeAttribute('data-tuf-running');

            const fw = footer.getBoundingClientRect().width;
            if (fw > 0 && fw < 540) btn.setAttribute('data-tuf-narrow', 'true');
            else btn.removeAttribute('data-tuf-narrow');
          }
          document.querySelectorAll('[' + COMPACT_ATTR + ']').forEach((el) => {
            if (!alive.has(el)) el.remove();
          });
        };

        window[G] = {
          version: VER,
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
          collectComposerIds() {
            return findMainComposers().map((c) => c.cascadeId);
          },
          applyCompact(enabled, statesByCid) {
            compactEnabled = Boolean(enabled);
            if (!compactEnabled) {
              document.querySelectorAll('[' + COMPACT_ATTR + ']').forEach((el) => el.remove());
              compactStateMap.clear();
              return 0;
            }
            if (statesByCid && typeof statesByCid === 'object') {
              for (const [k, v] of Object.entries(statesByCid)) {
                if (v) compactStateMap.set(k, v);
              }
            }
            syncCompactLayout();
            return document.querySelectorAll('.agy-composer-footer > [' + COMPACT_ATTR + ']').length;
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
              if (!u) {
                const stale = tb.firstElementChild?.querySelector('[data-tuf-inline]');
                if (stale) stale.remove();
                continue;
              }
              aliveKeys.add(key);
              const row = tb.firstElementChild;
              if (!row) continue;
              let span = row.querySelector('[data-tuf-inline]');
              if (!span) {
                span = document.createElement('span');
                span.className = 'text-sm text-muted-foreground select-none px-1 whitespace-nowrap';
                row.appendChild(span);
              }
              if (span.getAttribute('data-tuf-inline') !== key) {
                span.setAttribute('data-tuf-inline', key);
              }
              const segs = Array.isArray(u.segments) ? u.segments : null;
              const hasAlertSeg = Boolean(segs && segs.some((s) => s && (s.tone === 'warn' || s.tone === 'danger' || s.tone === 'ok')));
              const sig = hasAlertSeg
                ? segs.map((s) => (s?.tone || 'muted') + ':' + String(s?.text || '')).join('|')
                : 'plain:' + String(u.text || '');
              if (span.getAttribute('data-tuf-sig') !== sig) {
                span.setAttribute('data-tuf-sig', sig);
                if (hasAlertSeg) {
                  while (span.firstChild) span.removeChild(span.firstChild);
                  for (const s of segs) {
                    const part = document.createElement('span');
                    if (s?.tone === 'warn' || s?.tone === 'danger' || s?.tone === 'ok') {
                      part.className = 'tuf-tone-' + s.tone;
                    }
                    part.textContent = String(s?.text || '');
                    span.appendChild(part);
                  }
                } else {
                  span.textContent = String(u.text || '');
                }
              }
              rowsMap.set(key, Array.isArray(u.tooltipRows) ? u.tooltipRows : []);
              applied++;
            }
            for (const k of [...rowsMap.keys()]) {
              if (!aliveKeys.has(k)) rowsMap.delete(k);
            }
            return applied;
          },
          clearFooters() {
            document.querySelectorAll('[data-tuf-inline]').forEach((el) => el.remove());
            document.querySelectorAll('[data-tuf-tb-key]').forEach((el) => el.removeAttribute('data-tuf-tb-key'));
            rowsMap.clear();
          },
          dispose() {
            clearTimeout(toastTimer);
            document.removeEventListener('pointerover', onOver, true);
            document.removeEventListener('pointerout', onOut, true);
            window.removeEventListener('scroll', hideTip, true);
            document.querySelectorAll('[data-tuf-inline]').forEach((el) => el.remove());
            document.querySelectorAll('[data-tuf-tb-key]').forEach((el) => el.removeAttribute('data-tuf-tb-key'));
            document.querySelectorAll('[' + COMPACT_ATTR + ']').forEach((el) => el.remove());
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

export function buildCollectComposersExpression() {
  return `(() => {
    const rt = window[${JSON.stringify(RUNTIME_GLOBAL)}];
    return rt && typeof rt.collectComposerIds === 'function' ? rt.collectComposerIds() : [];
  })()`;
}

export function buildCompactApplyExpression(enabled, statesByCid = {}) {
  return `(() => {
    const rt = window[${JSON.stringify(RUNTIME_GLOBAL)}];
    return rt && typeof rt.applyCompact === 'function' ? rt.applyCompact(${JSON.stringify(Boolean(enabled))}, ${JSON.stringify(statesByCid || {})}) : 0;
  })()`;
}

export function buildClearFootersExpression() {
  return `(() => {
    const rt = window[${JSON.stringify(RUNTIME_GLOBAL)}];
    if (rt && typeof rt.clearFooters === 'function') rt.clearFooters();
    return true;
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
