import { Panel } from "../components/panel.js";
import { displayWidth, normalizeWidth, truncate, wrap } from "../core/ansi.js";
import { sanitizeAskText } from "../core/ask-text.js";
import { joinSides, type Renderable } from "../core/layout.js";
import type { UiTheme } from "../core/theme.js";

export interface AskDisplayRow {
  readonly key: string;
  readonly kind: "heading" | "choice" | "text" | "note" | "action";
  readonly choiceMode?: "single" | "multi";
  readonly hasNote?: boolean;
  readonly text: string;
  readonly description?: string;
  readonly focused?: boolean;
  readonly selected?: boolean;
  readonly recommended?: boolean;
}

export interface AskViewModel {
  readonly revision: number;
  readonly title: string;
  readonly tabs: readonly { readonly label: string; readonly answered: boolean }[];
  readonly active: number | "review" | "discuss";
  readonly rows: readonly AskDisplayRow[];
  /** 按优先级排列的按键提示，以 ` · ` 分隔。 */
  readonly help: string;
  readonly error?: string;
  /** 扣除界面固定区域后可供正文使用的视觉行数；0 代表降级。 */
  readonly viewportRows: number;
  /** 正文与折行数据变化时递增；只移动焦点或光标不递增。 */
  readonly contentRevision: number;
  readonly cursor?: { readonly rowKey: string; readonly graphemeOffset: number };
  /** 手动翻页请求的第一行；实际可见位置由 getViewport 返回。 */
  readonly scrollOffset: number;
}

const MIN_WIDTH = 40;
const CHROME_ROWS = 4;
const MAX_CONTENT_ROWS = 10;
const FRAME_WIDTH = 64;
const FRAME_MIN_ROWS = 6;
const CURSOR_MARKER = "\u001B_pi:c\u0007";
const CARET = "▏";
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const EMPTY: readonly string[] = [];

interface Viewport {
  readonly scrollOffset: number;
  readonly maxScrollOffset: number;
  readonly viewportRows: number;
  readonly focusVisible: boolean;
  readonly revealOffset: number;
}

const NO_VIEWPORT: Viewport = { scrollOffset: 0, maxScrollOffset: 0, viewportRows: 0, focusVisible: false, revealOffset: 0 };

interface VisualLine {
  readonly row: number;
  readonly text: string;
  readonly first: boolean;
  readonly draft?: string;
  readonly description?: true;
}

interface CursorLayout {
  readonly row: number;
  readonly first: number;
  readonly starts: readonly number[];
  readonly offsets: readonly number[];
}

interface Layout {
  readonly width: number;
  readonly viewportRows: number;
  readonly framed: boolean;
  readonly innerWidth: number;
  readonly lines: readonly VisualLine[];
  readonly rowStarts: readonly number[];
  readonly cursor: CursorLayout | undefined;
  frame: readonly string[] | undefined;
}

export class AskView implements Renderable {
  private vm: AskViewModel | undefined;
  private theme: UiTheme | undefined;
  private focus: number;
  private followFocus: boolean;
  private lastWidth: number | undefined;
  private readonly layouts: Layout[] = [];

  constructor(theme: UiTheme, vm: AskViewModel) {
    this.theme = theme;
    this.vm = vm;
    this.focus = vm.rows.findIndex((row) => row.focused);
    this.followFocus = vm.scrollOffset === 0;
  }

  /** 高度由宿主扣除自己的保留区后传入；两种布局均固定使用四行边栏。 */
  static contentRows(width: number, availableRows: number): number {
    if (normalizeWidth(width) < MIN_WIDTH) return 0;
    return Math.min(MAX_CONTENT_ROWS, Math.max(0, normalizeWidth(availableRows) - CHROME_ROWS));
  }

  /** 显式翻页可用与 VM 原请求相同的偏移；自动跟随可能已经改变实际窗口。 */
  setProps(vm: AskViewModel, options?: { readonly manualScroll?: boolean }): void {
    const previous = this.vm;
    const manualScroll = options?.manualScroll === true;
    if (previous === undefined || (previous === vm && !manualScroll)) return;
    const focus = vm.rows.findIndex((row) => row.focused);
    const newContent = previous.active !== vm.active || previous.contentRevision !== vm.contentRevision
      || previous.cursor?.rowKey !== vm.cursor?.rowKey;
    if (newContent) this.invalidate();
    else for (const layout of this.layouts) layout.frame = undefined;

    // 主动翻页只改变锚点，允许浏览到逻辑焦点以外；移动焦点或光标恢复跟随。
    if (newContent || previous.rows[this.focus]?.key !== vm.rows[focus]?.key
      || previous.cursor?.graphemeOffset !== vm.cursor?.graphemeOffset || previous.viewportRows !== vm.viewportRows) {
      this.followFocus = true;
    } else if (manualScroll || previous.scrollOffset !== vm.scrollOffset) {
      this.followFocus = false;
    }
    this.focus = focus;
    this.vm = vm;
  }

  setTheme(theme: UiTheme): void {
    if (this.vm === undefined) return;
    this.theme = theme;
    this.invalidate();
  }

  invalidate(): void {
    this.layouts.length = 0;
  }

  dispose(): void {
    this.invalidate();
    this.vm = undefined;
    this.theme = undefined;
  }

  /** 宿主可用当前窗口翻页，或先把不可见的焦点滚回窗口而不执行其操作。 */
  getViewport(width: number): Viewport {
    const vm = this.vm;
    const theme = this.theme;
    const limit = normalizeWidth(width);
    if (vm === undefined || theme === undefined || limit < MIN_WIDTH || vm.viewportRows < 1) return NO_VIEWPORT;
    const layout = this.layout(limit, theme, vm);
    const caret = locateCaret(layout.cursor, vm.cursor?.graphemeOffset);
    return this.viewport(layout, vm, caret?.line);
  }

  render(width: number): readonly string[] {
    const vm = this.vm;
    const theme = this.theme;
    const limit = normalizeWidth(width);
    if (vm === undefined || theme === undefined) return EMPTY;
    if (this.lastWidth !== undefined && this.lastWidth !== limit && !this.followFocus) {
      this.followFocus = true;
      for (const layout of this.layouts) layout.frame = undefined;
    }
    this.lastWidth = limit;
    if (limit < MIN_WIDTH || vm.viewportRows < 1) {
      if (limit === 0) return EMPTY;
      return [theme.fg("warning", truncate("Resize · Esc back/cancel", limit))];
    }
    const layout = this.layout(limit, theme, vm);
    if (layout.frame !== undefined) return layout.frame;
    const caret = locateCaret(layout.cursor, vm.cursor?.graphemeOffset);
    const viewport = this.viewport(layout, vm, caret?.line);
    return (layout.frame = paintFrame(layout, vm, theme, viewport, this.focus, caret));
  }

  private layout(width: number, theme: UiTheme, vm: AskViewModel): Layout {
    const viewportRows = Math.min(MAX_CONTENT_ROWS, normalizeWidth(vm.viewportRows));
    const index = this.layouts.findIndex((entry) => entry.width === width && entry.viewportRows === viewportRows);
    if (index >= 0) {
      const entry = this.layouts[index]!;
      if (index > 0) {
        this.layouts.splice(index, 1);
        this.layouts.unshift(entry);
      }
      return entry;
    }
    const layout = buildLayout(width, viewportRows, theme, vm);
    this.layouts.unshift(layout);
    if (this.layouts.length > 2) this.layouts.pop();
    return layout;
  }

  private viewport(layout: Layout, vm: AskViewModel, caretLine: number | undefined): Viewport {
    const viewportRows = layout.viewportRows;
    const maxScrollOffset = Math.max(0, layout.lines.length - viewportRows);
    const requested = Math.min(maxScrollOffset, normalizeWidth(vm.scrollOffset));
    const target = (this.focus < 0 || layout.cursor?.row === this.focus ? caretLine : undefined)
      ?? layout.rowStarts[this.focus];
    let revealOffset = requested;
    if (target !== undefined) {
      if (target < requested) revealOffset = target;
      else if (target >= requested + viewportRows) revealOffset = target - viewportRows + 1;
    }
    const follow = this.followFocus || (this.lastWidth !== undefined && this.lastWidth !== layout.width);
    const scrollOffset = follow ? revealOffset : requested;
    const focusVisible = target === undefined || (target >= scrollOffset && target < scrollOffset + viewportRows);
    return { scrollOffset, maxScrollOffset, viewportRows, focusVisible, revealOffset };
  }
}

function buildLayout(width: number, viewportRows: number, theme: UiTheme, vm: AskViewModel): Layout {
  const framed = width >= FRAME_WIDTH && viewportRows >= FRAME_MIN_ROWS;
  const innerWidth = width - (framed ? 4 : 0);
  const lines: VisualLine[] = [];
  const rowStarts: number[] = [];
  let cursor: CursorLayout | undefined;
  vm.rows.forEach((row, i) => {
    rowStarts.push(lines.length);
    const gutter = row.kind === "choice" ? 6 : 2;
    const budget = innerWidth - gutter;
    const text = sanitizeAskText(row.text);
    if (row.key === vm.cursor?.rowKey) {
      cursor = wrapDraft(text, budget - displayWidth(CARET), i, lines, theme);
    } else {
      const tone = row.kind === "note" ? "muted" : "text";
      const fragments = wrap(text, budget);
      const last = fragments.length - 1;
      for (let j = 0; j <= last; j++) {
        const raw = fragments[j]!;
        let painted = row.kind === "action"
          ? raw
          : theme.fg(tone, row.kind === "heading" ? theme.bold(raw) : raw);
        if (j === last && (row.recommended || row.hasNote)) {
          let used = displayWidth(raw);
          for (const [field, label, color] of [
            ["recommended", "(Recommended)", "warning"], ["hasNote", "[Note]", "accent"],
          ] as const) {
            if (!row[field]) continue;
            const cells = displayWidth(label);
            if (used + 1 + cells > budget) {
              lines.push({ row: i, text: painted, first: lines.length === rowStarts[i] });
              painted = theme.fg(color, label);
              used = cells;
            } else {
              painted += " " + theme.fg(color, label);
              used += 1 + cells;
            }
          }
        }
        lines.push({ row: i, text: painted, first: lines.length === rowStarts[i] });
      }
    }
    if (row.description !== undefined) {
      for (const fragment of wrap(sanitizeAskText(row.description), budget)) {
        lines.push({ row: i, text: theme.fg("muted", fragment), first: false, description: true });
      }
    }
  });
  return { width, viewportRows, framed, innerWidth, lines, rowStarts, cursor, frame: undefined };
}

function wrapDraft(text: string, width: number, row: number, lines: VisualLine[], theme: UiTheme): CursorLayout {
  // 编辑器须保留所有空格和换行；按清洗后的同一份 grapheme 边界定位光标与折行。
  const first = lines.length;
  const starts = [0];
  const offsets: number[] = [];
  let start = 0;
  let cells = 0;
  const push = (end: number) => {
    const draft = text.slice(start, end);
    lines.push({ row, first: lines.length === first, text: theme.fg("text", draft), draft });
  };
  for (const { segment, index } of GRAPHEMES.segment(text)) {
    const grapheme = offsets.length;
    offsets.push(index);
    if (segment === "\n") {
      push(index);
      starts.push(grapheme + 1);
      start = index + 1;
      cells = 0;
    } else {
      const segmentWidth = displayWidth(segment);
      if (cells + segmentWidth > width) {
        push(index);
        starts.push(grapheme);
        start = index;
        cells = 0;
      }
      cells += segmentWidth;
    }
  }
  push(text.length);
  offsets.push(text.length);
  return { row, first, starts, offsets };
}

interface Caret {
  readonly line: number;
  readonly index: number;
}

function locateCaret(cursor: CursorLayout | undefined, offset: number | undefined): Caret | undefined {
  if (cursor === undefined || offset === undefined) return undefined;
  const grapheme = Math.min(cursor.offsets.length - 1, normalizeWidth(offset));
  let low = 0;
  let high = cursor.starts.length;
  while (low + 1 < high) {
    const mid = (low + high) >>> 1;
    if (cursor.starts[mid]! <= grapheme) low = mid;
    else high = mid;
  }
  return { line: cursor.first + low, index: cursor.offsets[grapheme]! - cursor.offsets[cursor.starts[low]!]! };
}

function singleLine(text: string): string {
  return sanitizeAskText(text).replace(/\n/g, " ");
}

function paintFrame(layout: Layout, vm: AskViewModel, theme: UiTheme, viewport: Viewport, focus: number, caret: Caret | undefined): readonly string[] {
  const { width, innerWidth, lines, framed } = layout;
  const { scrollOffset, viewportRows, maxScrollOffset } = viewport;
  const title = singleLine(vm.title) || "Ask";
  const status = titleStatus(vm);
  const overflow = (scrollOffset > 0 ? "↑" : "") + (scrollOffset < maxScrollOffset ? "↓" : "");
  const tabWidth = innerWidth - (overflow.length > 0 ? overflow.length + 1 : 0);
  let navigation = layout.cursor !== undefined || vm.active === "discuss"
    ? paintEditContext(layout, vm, theme, viewport, tabWidth)
    : paintTabs(vm, theme, tabWidth);
  if (navigation === "" && layout.cursor === undefined && vm.active !== "discuss"
    && typeof vm.active === "number" && vm.tabs.length === 1) {
    // 单题导航槽空闲时，仅在整个题干滚出视窗后展示题干预览，避免与可见续行重复。
    const prompt = vm.rows.findIndex((row) => row.kind === "heading");
    if (prompt >= 0) {
      const start = layout.rowStarts[prompt]!;
      const end = layout.rowStarts[prompt + 1] ?? layout.lines.length;
      if (end <= scrollOffset || start >= scrollOffset + viewportRows) {
        navigation = theme.fg("muted", truncate(singleLine(vm.rows[prompt]!.text), tabWidth));
      }
    }
  }
  const nav = overflow.length > 0 ? joinSides(navigation, theme.fg("muted", overflow), innerWidth) : navigation;
  const body: string[] = [nav];
  for (let i = scrollOffset; i < scrollOffset + viewportRows; i++) {
    const line = lines[i];
    if (line === undefined) {
      body.push("");
      continue;
    }
    const row = vm.rows[line.row]!;
    const focused = line.row === focus && (line.draft === undefined ? line.first : i === caret?.line);
    let prefix = focused ? theme.fg("accent", ">") + " " : "  ";
    if (row.kind === "choice") {
      if (line.first) {
        const check = row.selected ? "x" : " ";
        const marker = row.choiceMode === "multi" ? `[${check}]` : `(${check})`;
        prefix += theme.fg(row.selected ? "success" : "muted", marker) + " ";
      } else {
        prefix += "    ";
      }
    }
    let text = line.text;
    if (row.kind === "action" && line.draft === undefined && line.description === undefined) {
      text = theme.fg(focused ? "accent" : "muted", line.text);
    }
    if (line.draft !== undefined && caret?.line === i) {
      text = theme.fg("text", line.draft.slice(0, caret.index)) + theme.fg("accent", CURSOR_MARKER + CARET)
        + theme.fg("text", line.draft.slice(caret.index));
    }
    body.push(prefix + text);
  }
  const [help, moreHelp] = fitHelp(singleLine(vm.help), innerWidth, maxScrollOffset > 0, width < FRAME_WIDTH);
  const secondLine = vm.error === undefined
    ? moreHelp
    : truncate(`Error: ${singleLine(vm.error)}`, innerWidth);
  if (framed) {
    const footerFrame = secondLine.length > 0
      ? { footer: [{ text: secondLine, tone: vm.error === undefined ? "muted" as const : "error" as const }], footerAlign: "left" as const }
      : { footer: [{ text: help }], footerAlign: "left" as const };
    body.push(theme.fg("muted", secondLine.length > 0 ? help : ""));
    return new Panel(theme, {
      title, ...(status ? { titleRight: status } : {}), paddingX: 1, border: "rounded",
      frame: footerFrame, children: [{ render: () => body }],
    }).render(width);
  }
  const heading = status
    ? joinSides(theme.fg("accent", truncate(title, innerWidth)), theme.fg("muted", status), innerWidth)
    : theme.fg("accent", truncate(title, innerWidth));
  body.unshift(heading);
  body.push(theme.fg("muted", help));
  body.push(vm.error === undefined ? theme.fg("muted", moreHelp) : theme.fg("error", secondLine));
  return body;
}

function paintEditContext(layout: Layout, vm: AskViewModel, theme: UiTheme, viewport: Viewport, width: number): string {
  const context: string[] = [];
  const end = viewport.scrollOffset + viewport.viewportRows;
  const editor = layout.cursor?.row ?? vm.rows.length;
  for (let i = 0; i < editor; i++) {
    const row = vm.rows[i]!;
    if (row.kind !== "heading" && row.kind !== "note") continue;
    const first = layout.rowStarts[i]!;
    if (first >= viewport.scrollOffset && first < end) continue;
    // 滚过编辑上下文后，在固定导航槽保留题目和用途的预览。
    if (row.kind === "note") context.unshift(singleLine(row.text));
    else context.push(singleLine(row.text));
  }
  return context.length > 0 ? theme.fg("muted", truncate(context.join(" · "), width)) : "";
}

function titleStatus(vm: AskViewModel): string {
  if (vm.active === "review") {
    const answered = vm.tabs.filter((tab) => tab.answered).length;
    return `Review · ${answered}/${vm.tabs.length} answered`;
  }
  if (vm.active === "discuss") return "Discuss";
  let status = vm.tabs.length > 1 ? `${vm.active + 1}/${vm.tabs.length}` : "";
  if (vm.rows.some((row) => row.choiceMode === "multi")) {
    let selected = 0;
    for (const row of vm.rows) if (row.choiceMode === "multi" && row.selected) selected++;
    status += `${status ? " · " : ""}${selected} selected`;
  }
  return status;
}

function paintTabs(vm: AskViewModel, theme: UiTheme, width: number): string {
  if (vm.tabs.length < 2) return "";
  const active = typeof vm.active === "number" ? vm.active : undefined;
  const render = (labels: readonly string[], start: number) => labels.map((label, index) => {
    const position = start + index;
    const answered = vm.tabs[position]?.answered === true;
    const marked = answered ? `${label}✓` : label;
    return position === active ? theme.fg("accent", `[${marked}]`) : theme.fg(answered ? "success" : "muted", marked);
  }).join("  ");
  const full = render(vm.tabs.map((tab, i) => singleLine(tab.label).trim() || `Q${i + 1}`), 0);
  if (displayWidth(full) <= width) return full;
  const short = vm.tabs.map((_, i) => `Q${i + 1}`);
  const compact = render(short, 0);
  if (displayWidth(compact) <= width) return compact;
  if (active === undefined) {
    const missing = short.filter((_, i) => vm.tabs[i]?.answered !== true);
    if (missing.length === 0) return "";
    const summary = `Unanswered: ${missing.join(" ")}`;
    return displayWidth(summary) <= width ? theme.fg("muted", summary) : "";
  }
  // 标签放不下时以当前题为中心缩小范围，用箭头表达还有其他导航项。
  for (let count = short.length; count >= 1; count--) {
    const start = Math.max(0, Math.min(active - Math.floor(count / 2), short.length - count));
    const end = start + count;
    const shown = (start > 0 ? theme.fg("muted", "‹ ") : "") + render(short.slice(start, end), start)
      + (end < short.length ? theme.fg("muted", " ›") : "");
    if (displayWidth(shown) <= width) return shown;
  }
  return "";
}

const SHORT_HELP: Readonly<Record<string, string>> = {
  "↑↓ select": "↑↓", "↑↓ move": "↑↓", "←→ question": "←→",
  "Tab action": "Tab", "Tab submit": "Tab", "Tab question": "Tab", "Tab answer": "Tab", "Tab remove": "Tab",
  "Shift+Tab answer": "Shift+Tab", "Shift+Tab action": "Shift+Tab",
  "Space edit": "Space", "Space select": "Space",
  "n add note": "n note", "n edit note": "n note", "? discuss": "?", "[ ] page": "[ ]",
};

function fitHelp(text: string, width: number, page: boolean, compact: boolean): readonly [string, string] {
  let parts = text.split(" · ").filter((part) => part.length > 0);
  if (!page) parts = parts.filter((part) => part !== "[ ] page");
  const pack = (items: readonly string[]) => {
    let main = "";
    let extra = "";
    let mainWidth = 0;
    let extraWidth = 0;
    let placed = 0;
    for (const part of items) {
      const size = displayWidth(part);
      const mainGap = mainWidth > 0 ? 3 : 0;
      const mainFits = mainWidth === 0 ? size <= width : mainWidth + mainGap + size < width;
      if (mainFits) {
        main += (mainGap > 0 ? " · " : "") + part;
        mainWidth += mainGap + size;
        placed++;
        continue;
      }
      // 无错误时，使用预留位置展示低优先级操作，避免窄窗隐藏 Note / Discuss。
      const extraGap = extraWidth > 0 ? 3 : 0;
      if (extraWidth + extraGap + size <= width) {
        extra += (extraGap > 0 ? " · " : "") + part;
        extraWidth += extraGap + size;
        placed++;
      }
    }
    return { main, extra, placed };
  };
  const full = pack(parts);
  const joined = parts.join(" · ");
  const resolve = (result: { main: string; extra: string }): readonly [string, string] =>
    [result.main || truncate(joined, width), result.extra];
  if (full.placed === parts.length || !compact) return resolve(full);
  const shortened = pack(parts.map((part) => SHORT_HELP[part] ?? part.replace(/^(\d+–\d+) select$/, "$1")));
  return resolve(shortened.placed > full.placed ? shortened : full);
}
