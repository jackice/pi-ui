# ChoiceListView 视觉契约

来源：`pi-prompt × pi-sources × pi-ui` 长文本粘贴设计与实施计划 v1.2 §13、§17、§18。`ChoiceListView` 是纯展示组件，不处理键盘、业务回调、Promise 或 Pi 生命周期；焦点与选择由调用方持有。

## API

```ts
export interface ChoiceListItem {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly icon?: string;
}

export interface ChoiceListProps {
  readonly title: string;
  readonly metadata?: string;
  readonly items: readonly ChoiceListItem[];
  readonly selectedId: string;
  readonly help: string;
  readonly compactHelp?: string;
  readonly viewportRows?: number;
  readonly ascii?: boolean;
}

export class ChoiceListView {
  constructor(theme: UiTheme, props: ChoiceListProps);
  setProps(props: Partial<ChoiceListProps>): void;
  setTheme(theme: UiTheme): void;
  invalidate(): void;
  render(width: number): readonly string[];
}
```

- 非空唯一 `id`：重复或空 id 立即抛错；`selectedId` 不存在时确定性回退到第一项。
- `title` 与可选 `metadata` 组成 `title · metadata`。`metadata` 是大小等次级信息。
- `items` 为空显示 `No options` 与帮助文案。
- `invalidate()`、`setProps()`、`setTheme()` 与宽度变化均使渲染缓存失效。`render` 无 I/O。

## 宽度与高度布局

| 条件 | 布局 |
|---|---|
| `width === 0` 或 `viewportRows === 0` | 返回空数组 |
| `width < 24` | 单行 `<当前选项> · <短帮助>`，优先保留当前选项，剩余宽度才显示帮助；无业务前缀、无边框 |
| `viewportRows` 为 `1–2` | 当前选项及可容纳的帮助；无边框 |
| `viewportRows` 为 `3–6` | 无框单行选项滚动视口：标题、至少一个可见选项、帮助；焦点随选择移动 |
| `width` 为 `24–39` 或 `viewportRows` 为 `7–10` | 单行选项、隐藏描述/图标，圆角单层外框，短帮助 `↑↓ Enter Esc` |
| `width >= 40` 且高度充足 | 双行选项（标签 + 描述），圆角单层外框，帮助位于正文末行 |

标准 4 项菜单固定 11 行：上边框、8 行选项、帮助、下边框。菜单水平 padding 为 1，垂直 padding 为 0，不叠加 `outputPad`。外部调用 `ctx.ui.custom` 时不得再套第二层 `Panel`。`viewportRows` 默认按正文最多 10 个视觉行处理；焦点项始终可见。

## 文案与样式

| id | label | description |
|---|---|---|
| wrapped | Attach as a wrapped block | Wrap text with boundaries, collapsed |
| local-file | Attach as local file | Save as a file; agent reads on demand |
| inline | Paste inline | Use native collapsed paste |
| editable | Insert as editable text | Insert full text into editor |

- 标题 `Pasted 153 lines`，metadata `8.0 KiB`；实际计数由调用方传入。
- 选中项左侧 `›`（ASCII 为 `>`），选中标签使用 `accent` + `bold`；未选中标签 `text`；描述始终 `muted`。
- 帮助：调用方传入 `help`；宽度不足时使用 `compactHelp`，未提供时使用不含业务语义的通用文案 `↑↓ Select · Enter · Esc`（ASCII：`Up/Down Select · Enter · Esc`），再不足才截断。菜单业务语义（例如粘贴的 `Esc Inline`）由调用方通过 `compactHelp` 提供。
- 不新增背景色、RGB 或 `selectedBg`；透明主题完全透传终端背景。
- 外部标题、标签、描述先清洗 ANSI/控制字符，再着色。保留 ZWJ、组合字符与 emoji，截断按终端 cell 宽度处理。
- `ascii` 模式隐藏图标并使用 ASCII 标记/帮助；窄布局同样隐藏图标。

## 测试映射

`tests/unit/choice-list.test.ts` 覆盖 UI01–UI07、V01–V02、V08–V09：

- 宽度 0/1/23/24/39/40/80/120/160 与高度 0/1/2/3/6/7/10/11。
- 80 列标准菜单的逐行字符断言（11 行、单框、间距、文案顺序）。
- 选中焦点移动、缺失 id 回退、缓存失效。
- tone 记录断言与“无背景 SGR”断言。
- 中文、全角、家庭 emoji、组合符、恶意 ANSI。
- 重复/空 id、空列表、ASCII 图标隐藏。
