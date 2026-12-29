# turn-usage-footer · 对话结尾用量同行显示

一个无侵入的 Google Antigravity **Sidecar + CDP** 插件：在每轮 AI 回复底部时间戳（如 `1m ago`）**同一行**，复用宿主原生样式（`12px` · `text-muted-foreground` · `font-weight: 350`）显示本次任务用量、缓存命中率、5 小时与周额度占比、生成速度与耗时，鼠标悬停即可查看完整明细。

- **上下文与缓存预警**：自动检测 `140k` / `200k` 上下文占用分级预警（橙色建议压缩 / 红色建议换窗）与跨步缓存雪崩高亮（自动归因 `切模型` / `停顿超TTL` / `中途失效`，排除首轮热身与 `/compact` 误报）。
- **对话框 `/compact` 一键压缩按钮**：在主对话输入框底栏中间空白区（不干扰左侧状态胶囊与右侧原生按钮）提供自适应圆角胶囊按钮，联动 `140k` / `200k` 预警变色，窄屏（`< 540px`）自动收起为纯图标；点击后安全触发原生 `/compact` 联想菜单并自动直发（运行中与有草稿时自动保护绝不覆盖）。
- **零额外模型 Token**：完全本地计算与渲染，不向模型注入任何提示词。
- **无侵入**：不修改宿主 `app.asar`，不往消息正文插入额外引用块。
- **安全与只读**：零外部依赖、零 HTTP 监听端口、零 `innerHTML`、零 `child_process`，所有本地数据库一律以 `{ readOnly: true }` 打开，不读取或透传任何账号邮箱与凭据。

## 显示效果

![对话结尾用量同行显示效果](./assets/preview.png)

**同行精简文字**（直接跟在底部时间戳右侧，风格与宿主完全一致）：

```text
4m ago  · 2.89M (入263.4k/缓2.61M/出8.7k) · 命中90.8% · 5h 2.19% · 周 0.55% · 256.9 tok/s · 2m39s
```

**鼠标悬停明细卡片**（自适应宽高防溢出，长预警建议自动拆分双行显示）：自动显示完整指标：

- 本次用量（Tokens 与折合 USD 参考）
- 输入 / 缓存读取（含缓存命中率）
- 输出拆分（思考 Tokens / 回复 Tokens）
- 占 5 小时额度 `%` 与周额度 `%`
- 平均流式生成速度（`tok/s`）与平均首字等待（`TTFT`）
- 模型调用次数、工具调用次数、端到端耗时
- 当前上下文窗口占用、上限、百分比与预警建议（含压缩次数，若发生）
- 跨步缓存雪崩检测与归因（若发生）
- 全对话累计用量与占比
- 当前实时剩余额度（配合 `agy-capsule` 配额导出自动显示）

**对话框底栏 `/compact` 按钮**：

![对话框底栏 /compact 一键压缩按钮效果](./assets/compact-preview.png)

- 正常态柔和透明、`≥140k` 琥珀橙预警态、`≥200k` 珊瑚红危险态（无缓存时兜底读取原生圆环占比）。
- 悬停查看当前上下文、历史压缩次数与运行状态。
- 点击自动填入 `/compact` 并选中原生 `[data-mention-menu]` 命令标签（`slashCommand:compact`）后直接发送；若未自动发出则保留已生成的标签并提示回车发送，未生成标签时自动回滚清空。
- 严格保护草稿与运行中对话，绝不覆盖用户正在输入的内容。

## 数据来源与口径说明

所有数据均只读读取自本机 Antigravity 目录（`~/.gemini/`）：

1. `antigravity/brain/<id>/.system_generated/logs/transcript.jsonl`：每轮精确输入 / 缓存 / 输出 Tokens、调用次数、工具次数与时间戳。
2. `antigravity/conversations/<id>.db`（可选增强）：原生 `thinking/reply` 拆分、流式 `TTFT`、`tok/s`、上下文上限与压缩次数。
3. **可选依赖 · 定价与校准系数**：若本机装有 `usage-monitor`，会自动只读读取其 `remote_pricing_cache.json` / `pricing-catalog.json`（含分阶段调价）与脱敏后的历史校准系数 `ratePctPerUsd`（绝不读取或输出邮箱与原始键名）；若缺失，则回退内置兜底单价表，并在无校准样本时如实显示 `暂无校准` 而非伪造百分比。
4. **可选依赖 · 实时剩余额度**：若本机装有 `agy-capsule`，在其设置 → 额度中开启「导出配额 JSON 供外部工具使用」生成 `~/.gemini/config/agy-capsule/quota-export.json` 后，悬停明细会自动追加「当前剩余 5h / 周」。

## 安装方法

1. 将本仓库中的插件文件复制到 Antigravity 全局插件目录：
   - Windows：`%USERPROFILE%\.gemini\config\plugins\turn-usage-footer\`
   - macOS / Linux：`~/.gemini/config/plugins/turn-usage-footer/`

   需要复制的文件/目录：`plugin.json`、`README.md`、`scripts/`、`sidecars/`（无需复制 `tests/`）。

   Windows PowerShell 示例：

   ```powershell
   $src = ".\turn-usage-footer"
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
# 运行隔离单元测试（使用独立临时目录，不触碰真实数据）
node tests/usage-calc.test.mjs

# 只读预览指定对话全部轮次的同行文案与悬浮明细
node scripts/inspect-turn.mjs <conversationId>
```

## 目录结构

```text
turn-usage-footer/
├── plugin.json                        # Antigravity 插件清单
├── assets/
│   ├── preview.png                    # 实机同行显示效果截图
│   └── compact-preview.png            # 对话框 /compact 压缩按钮效果截图
├── scripts/
│   ├── conv-db.mjs                    # 原生对话 SQLite 只读解码（多轮分组）
│   ├── usage-calc.mjs                 # 定价、校准、占比计算与同行文案生成
│   ├── inspect-turn.mjs               # 本地只读预览 CLI
│   └── post-invocation.mjs            # 旧版 Hook 参考脚本（默认不挂载）
├── sidecars/
│   └── footer/
│       ├── sidecar.json               # Sidecar 声明
│       ├── main.mjs                   # sidecar_sdk 入口与开关持久化
│       ├── lib/
│       │   ├── turn-store.mjs         # mtime 缓存与时间区间轮次匹配
│       │   ├── page-script.mjs        # 纯 DOM API 注入脚本（零 innerHTML）
│       │   └── cdp-injector.mjs       # 回环 CDP 同步调度器
│       └── web/                       # 严格 CSP 轻量开关与状态面板
└── tests/
    └── usage-calc.test.mjs            # 隔离单元与安全回归测试
```

## 安全说明

- 仅连接本机 `DevToolsActivePort` 的回环地址（`127.0.0.1` / `localhost` / `[::1]`），不监听任何外部或局域网端口。
- 注入脚本严格使用 `createElement` / `textContent`，禁止 `innerHTML` / `outerHTML` / `document.write`。
- 不发送任何联网请求，不收集或上传任何对话内容、路径或账号信息。

## 开源协议

[MIT](./LICENSE) © 2026 芒果奶昔
