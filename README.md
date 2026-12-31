# antigravity-turn-usage-footer · 对话结尾用量同行显示

一个无侵入的 Google Antigravity **Sidecar + CDP** 插件：在每轮 AI 回复底部时间戳（如 `1m ago`）**同一行**，复用宿主原生样式（`12px` · `text-muted-foreground` · `font-weight: 350`）实时展示本次任务用量、缓存命中率、5 小时与周额度占比、生成速度与耗时，并提供悬停明细卡片、`140k / 200k` 上下文预警、跨步缓存雪崩归因、`/compact` 压缩节点独立识别、对话框底栏 `/compact` 一键压缩按钮以及辅助栏开关管理面板。

- **零额外模型 Token**：完全本地只读计算与渲染，不向模型注入任何提示词。
- **无侵入架构**：不修改宿主 `app.asar`，不往消息正文插入额外引用块，仅通过本机回环 CDP 增量同步。
- **安全与隐私优先**：零外部依赖、零联网请求、零 HTTP 外部监听端口、零 `child_process`、零 `innerHTML`；所有 SQLite 数据库一律以 `{ readOnly: true }` 打开，不读取或透传任何账号邮箱、凭据与对话正文。

## 核心功能总览

| 功能模块 | 说明 |
| --- | --- |
| **回复底部同行用量** | 在 `[data-testid="cascade-system-message-toolbar"]` 末尾与时间戳同行显示总 Tokens、`入/缓/出` 拆分、缓存命中率、`5h`/周额度占比、均速（`tok/s`）与端到端耗时；支持历史轮次与分屏对话时间戳区间精确匹配（`±15s` 容差），杜绝错配与残留节点。 |
| **悬停完整明细卡片** | 自适应宽高防溢出（`max-width: min(380px, calc(100vw - 20px))`，自动换行、长建议双行展示），完整呈现 Token 与 USD 参考、输入/缓存/命中率、思考/回复拆分、额度占比、均速与 `TTFT`、调用/工具/耗时、上下文与压缩次数、全对话累计、实时剩余额度与模型名。 |
| **上下文分级预警** | `≥ 140k` 琥珀橙预警（建议 `/compact` 压缩或开新窗），`≥ 200k` 珊瑚红高危（建议换窗），在同行文字、悬停详情与底栏压缩按钮三处同步联动。 |
| **跨步缓存雪崩检测** | 自动监测跨步上下文缓存骤降（前步 `≥ 40k`、当步缓存低于 `70%` 且新增全价输入 `≥ 30k`）与整轮低命中兜底（非首轮、命中率 `< 60%` 且全价输入 `≥ 50k`），自动归因 `切模型` / `停顿超TTL`（间隔 `≥ 180s`）/ `中途失效`，排除首轮热身与 `/compact` 误报。 |
| **`/compact` 节点独立识别** | 识别 `CHECKPOINT` / `step_type = 23` 压缩完成节点，同行以绿色独立显示 `已压缩上下文 (第 N 次) · 下轮自动重算`，悬停展示压缩前上下文与摘要输出，绝不复用上一轮用量或预警；压缩完成后自动解除底栏预警并等待下轮重算。 |
| **底栏 `/compact` 一键压缩** | 挂载于主对话输入框 `.agy-composer-footer` 中间空白区（不影响左侧状态胶囊与右侧原生按钮，排除侧栏小窗与空白新对话页），自动适配深浅主题与窄屏纯图标收起（`< 540px`）；点击安全触发原生联想菜单并自动直发，运行中与有草稿时严格保护绝不覆盖。 |
| **辅助栏「用量页脚」面板** | 在右侧辅助栏「+」菜单中独立开关并持久化「用量同行页脚」与「对话框 `/compact` 按钮」，实时查看连接窗口数、已挂载轮次、压缩按钮数与最近同步时间，并支持一键立即刷新。 |

## 显示效果

### 1. 同行用量显示与预警

![对话结尾用量同行显示效果](./assets/preview.png)

**同行精简文字**（直接跟在底部时间戳右侧，风格与宿主完全一致）：

```text
4m ago  · 2.89M (入263.4k/缓2.61M/出8.7k) · 命中90.8% · 5h 2.19% · 周 0.55% · 256.9 tok/s · 2m39s
```

当触发异常或执行压缩时，仅对对应片段做柔和着色：

- **缓存异常**：如 `命中42.1%(雪崩!)` 或 `命中71.3%(重读85.2k!)`，悬停展示触发次数、重读量与归因（`切模型` / `停顿超TTL` / `中途失效`）。
- **上下文预警**：如 `上下文152.3k 建议压缩`（琥珀橙）或 `上下文214.0k 建议换窗`（珊瑚红）。
- **压缩完成节点**：独立显示 `· 已压缩上下文 (第 1 次) · 下轮自动重算`（绿色），不继承上一轮 Token 或建议压缩提示。

**鼠标悬停明细卡片**（自动按可用数据动态展示）：

- 本次用量（Tokens 与折合 USD 参考）
- 输入 / 缓存读取（含缓存命中率）
- 输出拆分（思考 Tokens / 回复 Tokens）
- 缓存雪崩检测明细与归因（若触发）
- 占 5 小时额度 `%` 与周额度 `%`（无校准样本时如实提示）
- 平均流式生成速度（`tok/s`）与平均首字等待（`TTFT`）
- 模型调用次数、工具调用次数、端到端耗时
- 当前上下文窗口占用、上限、百分比、历史压缩次数与预警建议（或 `/compact` 压缩前上下文与摘要输出）
- 全对话累计用量与占比
- 当前实时剩余额度（联动 `agy-capsule` 配额导出自动显示）
- 本轮模型名称

### 2. 对话框底栏 `/compact` 一键压缩按钮

![对话框底栏 /compact 一键压缩按钮效果](./assets/compact-preview.png)

- **三级预警联动**：正常态柔和透明、`≥ 140k` 琥珀橙预警态、`≥ 200k` 珊瑚红危险态（无缓存时兜底读取原生圆环占比 `≥ 75%` / `≥ 90%`）；执行 `/compact` 后自动解除预警态并提示「待下轮重算」。
- **自适应紧凑布局**：默认高 `24px` 圆角胶囊并适配深浅主题 CSS 变量；当底栏宽度 `< 540px` 时自动收起文字为 `24×24` 纯图标圆胶囊。
- **悬停信息**：展示当前上下文（或压缩前上下文）、历史压缩次数、运行状态与建议。
- **安全原生触发**：空输入框点击后自动填入 `/compact`（兼容 Lexical 异步 DOM 更新），轮询并选中原生 `[data-mention-menu]` 命令标签（`slashCommand:compact`）后等待发送按钮可用并直接发送；若未自动发出则保留已生成的标签并提示回车发送，未生成标签时自动回滚清空。
- **严格保护机制**：运行中提示等待回复完成；检测到文本或内联标签草稿（含 `[data-uri^="slashCommand:"]` / `[data-quotable-inline="true"]`）时绝不覆盖用户输入。

### 3. 右侧辅助栏「用量页脚」管理面板

在右侧辅助栏「+」菜单中打开 **用量页脚**，可：

- 独立开启 / 暂停「用量同行页脚」（设置持久化保存在 `PLUGIN_DATA/settings.json`）
- 独立开启 / 隐藏「对话框 `/compact` 按钮」
- 查看当前连接窗口数、已挂载轮次数、压缩按钮数与最近同步时间
- 点击「立即刷新」清空缓存并强制重新同步

## 数据来源与可选联动

所有数据均只读读取自本机 Antigravity 目录（`~/.gemini/`），并带文件 `mtime` 缓存、30s 元数据缓存与 `1.5s` 增量同步：

1. **`antigravity/brain/<id>/.system_generated/logs/transcript.jsonl`**：每轮精确输入 / 缓存 / 输出 Tokens、跨步缓存追踪、调用次数、工具次数、时间戳与 `/compact` 压缩节点。
2. **`antigravity/conversations/<id>.db`（可选增强）**：原生 `thinking/reply` 拆分、流式 `TTFT`、`tok/s`、上下文上限、`CHECKPOINT`（`step_type = 23`）压缩识别与总压缩次数（以 `{ readOnly: true }` 打开）。
3. **可选联动 · `usage-monitor`（定价与校准系数）**：若本机装有 `usage-monitor`，会自动只读读取其 `remote_pricing_cache.json` / `pricing-catalog.json`（支持分阶段调价）与脱敏后的历史校准系数 `ratePctPerUsd`（绝不读取或输出邮箱与原始键名）；若缺失，则回退内置兜底单价表，并在无校准样本时如实显示「暂无校准样本」而非伪造百分比。
4. **可选联动 · `agy-capsule`（实时剩余额度）**：若本机装有 `agy-capsule`，在其设置 → 额度中开启「导出配额 JSON 供外部工具使用」生成 `~/.gemini/config/agy-capsule/quota-export.json` 后，悬停明细会自动追加「当前剩余 5h / 周」。

## 安装方法

1. 将本仓库中的插件文件复制到 Antigravity 全局插件目录：
   - Windows：`%USERPROFILE%\.gemini\config\plugins\turn-usage-footer\`
   - macOS / Linux：`~/.gemini/config/plugins/turn-usage-footer/`

   需要复制的文件/目录：`plugin.json`、`README.md`、`scripts/`、`sidecars/`（无需复制 `tests/`）。

   Windows PowerShell 示例：

   ```powershell
   $src = ".\antigravity-turn-usage-footer"
   $dst = "$env:USERPROFILE\.gemini\config\plugins\turn-usage-footer"
   New-Item -ItemType Directory -Force -Path $dst | Out-Null
   Copy-Item -Recurse -Force "$src\plugin.json","$src\README.md","$src\scripts","$src\sidecars" -Destination $dst
   ```

2. 重启 Antigravity（或在插件管理页确认启用 `turn-usage-footer`）。
3. 如需分别开关「用量同行页脚」与「对话框 `/compact` 按钮」，或点击立即刷新，可在右侧辅助栏「+」菜单中打开 **用量页脚** 面板。
4. 停用或卸载：禁用该插件，或删除上述全局插件目录即可。

## 本地预览与测试

需要 Node.js（支持内置 `node:sqlite` 与 `WebSocket`，如 Node 22+ / 26）：

```bash
# 运行隔离单元测试与安全回归测试（使用独立临时目录，不触碰真实数据）
node tests/usage-calc.test.mjs

# 只读预览指定对话全部轮次的同行文案与悬浮明细
node scripts/inspect-turn.mjs <conversationId>
```

## 目录结构

```text
antigravity-turn-usage-footer/
├── plugin.json                        # Antigravity 插件清单
├── LICENSE                            # MIT 开源协议
├── assets/
│   ├── preview.png                    # 实机同行显示效果截图
│   └── compact-preview.png            # 对话框 /compact 一键压缩按钮效果截图
├── scripts/
│   ├── conv-db.mjs                    # 原生对话 SQLite 只读解码（多轮分组与压缩节点识别）
│   ├── usage-calc.mjs                 # 定价、校准、预警、雪崩归因与同行文案计算引擎
│   ├── inspect-turn.mjs               # 本地只读预览 CLI
│   └── post-invocation.mjs            # 旧版 Hook 保留脚本（默认不挂载）
├── sidecars/
│   └── footer/
│       ├── sidecar.json               # Sidecar 声明（辅助栏入口与元数据）
│       ├── main.mjs                   # sidecar_sdk 入口、开关持久化与回环校验 API
│       ├── lib/
│       │   ├── turn-store.mjs         # mtime 缓存、时间区间匹配与最新上下文状态
│       │   ├── page-script.mjs        # 纯 DOM API 注入脚本（runtime v6，零 innerHTML）
│       │   └── cdp-injector.mjs       # 回环 CDP 发现与 1.5s 增量同步调度器
│       └── web/                       # 严格 CSP 轻量开关与状态面板
│           ├── index.html
│           ├── app.js
│           └── styles.css
└── tests/
    └── usage-calc.test.mjs            # 隔离单元与安全回归测试
```

## 安全与隐私说明

- 仅连接本机 `DevToolsActivePort` 的回环地址（`127.0.0.1` / `localhost` / `[::1]`），不监听任何外部或局域网端口；Sidecar API 校验回环 `Host` / `Origin` 并启用严格 CSP 与 `X-Content-Type-Options: nosniff`。
- 注入脚本严格使用 `createElement` / `createElementNS` / `textContent`，禁止 `innerHTML` / `outerHTML` / `document.write`；内置 runtime 版本守卫（当前 `v6`），防止旧实例降级覆盖新实例。
- 不发送任何联网请求，不收集、输出或上传任何对话正文、本地路径、邮箱或凭据信息。

## 开源协议

[MIT](./LICENSE) © 2026 芒果奶昔
