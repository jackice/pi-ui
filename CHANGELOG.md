# Changelog

## 0.11.13 - 2026-12-31

- Make `ChoiceListView` narrow help generic by default (`↑↓ Select · Enter · Esc`) and add optional `compactHelp` so callers own business-specific wording instead of the shared component.
- Update the visual contract and tests for caller-supplied compact help.
- Test suite: 414 tests.

## 0.11.12 - 2026-12-30

- Add pure-presentation `ChoiceListView` for paste and other menus: 11-row rounded layout, one-line compact/narrow layouts, height-safe viewport fallbacks, ASCII fallback, tone-aware focus, and width-safe CJK/emoji rendering without background fill.
- Export `ChoiceListView`, `ChoiceListItem`, and `ChoiceListProps` from the package root; add gallery fixture, visual contract, and unit coverage.
- Test suite: 413 tests.

## 0.11.11 - 2026-12-30

- Lower the default Ask content viewport cap from 16 to 10 rows, reducing the 80×24 frame from 18 to 14 lines while keeping height stable for a given terminal size.
- Test suite: 394 tests.

## 0.11.10 - 2026-12-30

- Fix two-line Ask help order: primary actions render on the first line, secondary hints (or an error) render on the second line.
- Test suite: 393 tests.

## 0.11.9 - 2026-12-30

- `AskView` streamlines the live Ask UI: single-question titles drop the `1/1` counter, multi-question progress is read-only (no Review tab), and Review titles show answered/total counts.
- Choice options with notes render non-focusable `Note:` rows; focused primary actions are emphasized while unfocused actions are muted.
- Narrow-window help compacts into two lines, hides `[ ] page` without overflow, and short review tabs preserve unanswered state.
- Single-question prompts scrolled out of view appear as a preview in the fixed navigation slot; the shrink hint reads `Resize · Esc back/cancel`.
- Test suite: 391 tests.

## 0.11.8 - 2026-12-11

- Fix `ToolCard` semantic status tone: status labels now render through `Panel` structured frame labels instead of legacy `titleRight`, which sanitized ANSI and forced muted white. Regression test asserts `success` tone reaches `✓ succeeded`.

## 0.11.7 - 2026-12-11

- `ToolCard` adds opt-in `showStatusText`; header can render and tone the semantic status label (e.g. `✓ succeeded`) while keeping glyph-only default.
- Test suite: 382 tests.

## 0.11.6 - 2026-12-10

- `CodeFrame` draws only leading indentation: tabs become dim `→` at their tab stop and indent guides dim `·`; tabs after the indent expand to spaces, so tab-indented diffs no longer paint an arrow in the row's add/remove tone.
- Test suite: 35 files / 380 tests.

## 0.11.5 - 2026-12-10

- `TreeList` adds opt-in `preserveLabelTone`, allowing business-provided trusted ANSI status segments to keep their tone when selected; default output unchanged.
- Test suite: 34 files / 375 tests.

## 0.11.4 - 2026-12-10

- `TreeList` adds opt-in `selectedActive` and `labelFirst`: inactive-pane selection uses text tone, and identity keeps at least 60% of available width before meta; defaults unchanged.
- Test suite: 34 files / 374 tests.

## 0.11.1

- Keep image cell geometry at natural size; only shrink when the image exceeds the configured cell bounds.

## 0.11.0

- Add the `@jackice/pi-ui/image` subpath: PNG validation and decoding, Kitty graphics uploads, tmux DCS passthrough, and Unicode placeholder composition.
- Add `ImageBudget` for upload/view lifecycle, retries, replacement, cleanup, and reset without leaking Kitty image IDs.
- Add diacritic placeholder encoding, fullscreen/wide-cell handling, and bounded image views.
- Test suite: 29 files / 341 tests.

## 0.10.1

- Emit the Pi cursor marker while editing Ask text so the host places the hardware cursor at the caret; fixes macOS IME candidate positioning.

## 0.10.0

- Add live `AskView` and bounded `AskResultView` components.
- Remove the Pi TUI peer dependency; host compatibility checks run in a separate fixture.

## 0.9.3

- 新增纯函数 `layoutTailViewport` 与 `tailSource`：渐进增长、单调不减、容量含摘要行的尾部视口，以及不超过 1 MiB/20,000 行的真实逻辑尾部与安全降级。
- `CodeBlock` 新增可选 `stableViewport`/`minLineDigits`/`highlightSource`：折叠尾部按视觉行预算渲染，摘要计入预算，极窄宽度优先保留正文；未启用时输出保持不变。
- `OutputBlock` 新增可选 `stableViewport`：折叠尾部按视觉行容量稳定输出，摘要计入预算并保留最新行；`BashView` 新增可选 `stableStreamingViewport`、`streamingViewportRows`、`viewport` 与 `viewportDraft()`，缺省不改变既有布局。
- `WriteView` 新增可选 `stableStreamingViewport`、`streamingViewportRows`、`viewport` 与 `viewportDraft()`：非终态按同宽已提交高度锁定卡片，完成后一次切换 Head；缺省不改变既有消费者。
- `WriteView.setProps` 仅在内容、路径、语言或主题 revision 变化时清空高亮缓存。
- 新增 `DebugView`、`DebugViewModel` 与 `@jackice/pi-ui/views/debug` 子路径导出，用于 Pi DAP 工具的会话、断点、线程、调用栈、作用域、变量与输出结果展示。

## 0.9.2

- 移除对 Pi TUI 的运行时依赖及可选 peer。ApprovalView 保留 Page Up/Down 和宿主自定义按键行为。

## 0.9.1

- 新增 `LspView`、`LspViewModel` 与 `@jackice/pi-ui/views/lsp` 子路径导出，用于 Pi LSP 工具结果。


## 0.9.0

- `Panel` 新增可选 `frame`：结构化 header/headerRight/footer 标签（优先级与裁切策略）、named section 分隔线、footer 底边嵌入、`borderTone`；未传 `frame` 时保持旧布局逐行等价。
- `ToolCard` 新增可选 `frame`/`showHeader`，复用 Panel frame，不改变 legacy 默认。
- `BashView` 新增 `layout: "omp"`：无默认标题、Command/Output 同框、Output 分隔线、底部状态/耗时、命令高亮前缀不入源码；默认仍为 `legacy`。
- `ReadView`/`WriteView` 新增 `layout: "omp"`：路径（Read 附带可信连续范围/requested 范围，Write final 成功行数）进入顶部边框，正文不再重复路径；默认仍为 `legacy`。
- `EditView` 新增 `layout: "omp"`：单文件路径/操作/真实增删统计进入顶边，多文件保留分文件状态；默认仍为 `legacy`。
- 修复 frame 顶边在仅有右侧标签时越界 1 列；borderless `headerRight` 恢复右对齐。
- omp 顶边优先级调整为工具名优先；Edit 窄宽保留分文件统计；Read 仅在 adapter 提供 `actualRange` 时显示实际范围。
- Read 截断提示改为换行保留前缀；Read/Write/Edit/Bash 极窄 error 统一安全文本回退；Bash 折叠态显示 safety limit，expanded 高亮上限 200 行。
- Bash omp 命令高亮/换行增加 1 MiB、20,000 行、256 KiB 高亮上限；截断提示改为保留前缀的换行；极窄 error 使用安全文本回退。
- 导出 `FrameLabelPart`、`FrameSection`、`FrameTruncateMode`、`PanelFrameOptions`。
- 修复 `tests/unit/read-view.test.ts` 在 `exactOptionalPropertyTypes` 下的基线类型错误。

## 0.8.1

- 随包发布 LICENSE 与 vendored pi-tui 的 THIRD_PARTY_NOTICES。

## 0.8.0

- 移除 `core/ansi` 对 `@earendil-works/pi-tui` 的运行时依赖，改用 vendored 兼容实现；pi-tui 仅作测试 oracle。
- `@earendil-works/pi-tui` peer 标记为 optional；新增 `get-east-asian-width` 依赖。

## 0.7.3

- 新增 `core/theme`、`views/bash`、`views/write`、`views/read` subpath exports，降低消费者冷启动与 RSS。

## 0.7.2

- `WriteView` 高亮缓存接受 `themeRevision`，主题切换后重新计算。

## 0.7.1

- 高亮输入限制 10,000 行 / 256 KiB；折叠 Write 只高亮 6/12 行并复用组件缓存。
- UI safety limit 时不再显示虚假的 “N more lines”。

## 0.7.0

- `CodeBlock`/`WriteView`/`ReadView` 接受注入式高亮；只处理当前预览行（展开上限 200），异常/行数不符回退纯文本。
- `Highlight` 类型公开。

## 0.6.9

- 全无编号的 ReadView 模型仍走 head 12/24 预览，不再把整段正文当 metadata 输出。

## 0.6.8

- `ReadView` 将 null-number 元数据行移出 CodeBlock 计数，`… N more lines` 不再包含提示行。

## 0.6.7

- 新增 `ReadView`：真实行号/范围、head 12 行、native/hashline 原文回退、truncation 提示；图片由宿主原生处理。
- Gallery 增加 Read fixture。

## 0.6.6

- WriteView：内容超过 20k 行时不再伪造精确隐藏行数，改用安全上限提示。

## 0.6.5

- WriteView：expanded error 显示请求正文；单个尾随 LF 不多计空行；多行诊断逐行净化并保留开头。
- Gallery 增加 Write fixture。

## 0.6.4

- 新增 `WriteView`：路径/行数、head 6 行与 streaming tail 12 行、错误隐藏正文、行号与提示。

## 0.6.3

- 单个多行输入在 split/wrap 前按 20k 逻辑行限流。
- emoji ZWJ/旗帜的安全字素截断；20 列 fullOutputPath 使用短前缀。

## 0.6.2

- 单行超大输入按 UTF-8 字节与安全字素截断，wrap 20k 视觉行即停。
- OutputBlock 保留显式空行；BashView 的 cwd 独立成行并按宽度保留 basename。
- fullOutputPath 按 Output 段实际宽度 middle-truncate。

## 0.6.1

- BashView：命令由原生 call 独占、截断不再误报、fullOutputPath 净化、CRLF 归一、展示配置生效。
- CodeBlock/OutputBlock：视觉截断提示、1 MiB/20k 行安全上限、扩展 bidi 过滤。
- ToolCard：分区行保留白名单 SGR。
- 新增 ToolCard/CodeBlock/BashView snapshot 与宽度/上限测试。

## 0.6.0

- 新增 `ToolCard`：标题、状态 glyph、meta、分区，复用 `Panel`。
- 新增 `CodeBlock`：可信行号、head/tail 预览、视觉折行。
- 新增 `OutputBlock` 与安全 SGR 解析：白名单重建，剥离 OSC/CSI/控制符/bidi。
- 新增 `BashView`：命令 6 行 head、输出 12 行 tail、截断与全量路径提示。
- 既有 `.`、`./diff`、`./views/*` 入口与符号保持兼容。

## 0.5.1

- Edit diff 改为单列行号，相邻重复行号只显示一次。删除行使用旧行号，新增行和上下文优先使用新行号。

## 0.5.0

- 新增 `SegmentBar` / `layoutSegmentBar`：左右分段、弹性 gauge、优先级降级、宽窄矩阵安全、确定性布局
- 新增 `renderSeparator` / `separatorText`：ascii/pipe/slash/dot/none 五种分隔符
- 新增 `InlineGauge`：未知/0-100/>100 百分比、标签避让、缓存、ASCII 与阈值标记
- 三个组件通过根导出 `.` 暴露；既有 `.`、`./diff`、`./views/*` 入口保持兼容
- 测试增至 16 个文件 / 106 个用例

## 0.4.2

- 优化带行号栏的 ANSI 行宽计算；中文、emoji 和其他转义仍使用 Pi TUI 的宽度规则。
- CodeFrame 的无 Tab 行不再逐字符重建原文，保持换行、样式和 Tab 展开行为不变。
- 等宽 ANSI 状态行跳过重复截断；宽字符、复杂转义和溢出仍由原路径处理。

## 0.4.1

- `sanitizeText` 移除 bidi/零宽格式字符，防止审批命令视觉重排
- `ApprovalView` 支持 `tui.select.pageUp/pageDown`，并对非有限 `maxCommandLines` 兜底
- 测试增至 13 个文件 / 74 个用例

## 0.4.0

- 新增 `ApprovalView`：完整命令/cwd/reason/风险、Allow once/Deny、命令滚动、arm 提示
- 新增 `./views/approval` 子路径导出
- 新增 6 个 ApprovalView 测试；真实 `pi-approval-gate` 使用该视图
- 测试增至 13 个文件 / 72 个用例

## 0.3.0

- 新增 `TreeList`：通用节点、递归连接线、折叠、ASCII fallback、行数上限
- 新增 `TodoView`：阶段进度、当前任务高亮、完成/放弃标记、后续阶段折叠、任务优先级与隐藏计数
- 新增 `./views/todo` 子路径导出
- Gallery 接入 TodoView；测试增至 11 个文件 / 60 个用例
- G0-Todo 探针关闭：reload/new/fork/switch/navigateTree/shutdown、persistence、EACCES、共存、高度上限

## 0.2.0

- 新增 `src/diff`：Hashline `details` version 1 适配为 `EditViewModel`，未知版本/损坏结构回退
- 新增 `CodeFrame`：双侧行号、+/- marker、上下文/新增/删除着色、Tab 箭头、悬挂缩进、ANSI 安全换行
- 新增 `EditView`：Panel + StatusLine + CodeFrame，多文件、partial/error/not_written、折叠与源截断提示
- 新增 `./diff` 与 `./views/edit` 子路径导出
- 真实 Pi 1.6.0 TUI 探针验证 resolver 接管 `hashline`、details=1、执行结果保留、原生 `edit` 不受影响
- 测试增至 9 个文件 / 49 个用例

## 0.1.0

- 初始化 `@jackice/pi-ui` 仓库与 pnpm/TypeScript/Vitest 工具链
- 新增 `UiTheme` / `fromPiTheme` / `plainTheme`，映射 Pi 1.6.0 主题 token
- 新增 ANSI 安全的 `displayWidth`、`sanitizeLine`、`truncate`、`pad`、`wrap`、`middleTruncate`
- 新增 `Panel`：边框、左右标题、padding、宽度缓存、窄宽降级
- 新增 `StatusLine`：图标、标题、路径中间省略、右侧元数据
- 新增 0/1/2/10/40/80/120/240 列宽度矩阵测试与离线 Gallery
- Phase 0 兼容性报告：`docs/compatibility.md`
