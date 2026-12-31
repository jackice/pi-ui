import { Panel } from "../components/panel.js";
import { displayWidth, normalizeWidth, pad, truncate } from "../core/ansi.js";
import { sanitizeAskText } from "../core/ask-text.js";
import type { Renderable } from "../core/layout.js";
import type { UiTheme } from "../core/theme.js";

export interface ChoiceListItem {
  /** 非空唯一 id；焦点绑定此值，不随 label 本地化变化。 */
  readonly id: string;
  /** 纯文本标签；渲染前统一清洗 ANSI/控制字符。 */
  readonly label: string;
  /** 次级说明，纯文本。 */
  readonly description?: string;
  /** 可选 glyph；窄屏、紧凑布局和 ASCII 模式不显示。 */
  readonly icon?: string;
}

export interface ChoiceListProps {
  readonly title: string;
  readonly metadata?: string;
  readonly items: readonly ChoiceListItem[];
  readonly selectedId: string;
  readonly help: string;
  /** 宽度不足以显示 help 时使用的紧凑帮助；缺省为不含业务语义的通用帮助。 */
  readonly compactHelp?: string;
  /** 覆盖可用高度/正文行预算；0 返回空，3–6 使用无框视口，7–10 使用紧凑框。 */
  readonly viewportRows?: number;
  readonly ascii?: boolean;
}

const EMPTY: readonly string[] = [];
const STANDARD_BODY_ROWS = 10;
const COMPACT_WIDTH = 40;
const MIN_FRAMED_WIDTH = 24;
const NO_ITEMS = "No options";
const ASCII_MARKER = ">";
const UNICODE_MARKER = "›";

interface VisualLine {
  readonly text: string;
  readonly itemIndex: number;
}

interface ResolvedProps {
  readonly title: string;
  readonly metadata: string | undefined;
  readonly items: readonly ChoiceListItem[];
  readonly selectedId: string;
  readonly help: string;
  readonly compactHelp: string | undefined;
  readonly ascii: boolean;
  readonly viewportRows: number | undefined;
}

function singleLine(value: unknown): string {
  if (typeof value !== "string") return "";
  return sanitizeAskText(value)
    .replace(/[\u200B-\u200C\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "")
    .replace(/[\r\n\u2028\u2029]+/g, " ")
    .trim();
}

function displayHelp(help: string, compactHelp: string | undefined, ascii: boolean, innerWidth: number): string {
  const text = ascii ? help.replaceAll("↑↓", "Up/Down") : help;
  if (displayWidth(text) <= innerWidth) return text;
  const compact = compactHelp === undefined
    ? (ascii ? "Up/Down Select · Enter · Esc" : "↑↓ Select · Enter · Esc")
    : (ascii ? compactHelp.replaceAll("↑↓", "Up/Down") : compactHelp);
  return displayWidth(compact) <= innerWidth ? compact : truncate(text, innerWidth);
}

function validateItems(items: readonly ChoiceListItem[]): void {
  const ids = new Set<string>();
  for (const item of items) {
    if (typeof item.id !== "string" || item.id.length === 0) {
      throw new RangeError("ChoiceListItem.id must be a non-empty string.");
    }
    if (ids.has(item.id)) {
      throw new RangeError(`Duplicate ChoiceListItem.id: ${item.id}`);
    }
    ids.add(item.id);
  }
}

function resolveProps(input: ChoiceListProps): ResolvedProps {
  validateItems(input.items);
  return {
    title: singleLine(input.title),
    metadata: input.metadata === undefined ? undefined : singleLine(input.metadata),
    items: input.items.map((item) => ({
      id: item.id,
      label: singleLine(item.label),
      ...(item.description === undefined ? {} : { description: singleLine(item.description) }),
      ...(item.icon === undefined ? {} : { icon: singleLine(item.icon) }),
    })),
    selectedId: input.selectedId,
    help: singleLine(input.help),
    compactHelp: input.compactHelp === undefined ? undefined : singleLine(input.compactHelp),
    ascii: input.ascii === true,
    viewportRows: input.viewportRows === undefined || !Number.isFinite(input.viewportRows)
      ? undefined
      : Math.max(0, Math.floor(input.viewportRows)),
  };
}

function selectedIndex(items: readonly ChoiceListItem[], selectedId: string): number {
  if (items.length === 0) return -1;
  const index = items.findIndex((item) => item.id === selectedId);
  return index >= 0 ? index : 0;
}

function shortHelp(ascii: boolean): string {
  return ascii ? "Up/Down Enter Esc" : "↑↓ Enter Esc";
}

function visibleRange(total: number, focus: number, capacity: number): readonly [number, number] {
  const limit = Math.max(1, Math.min(capacity, total));
  if (total <= limit) return [0, total];
  let start = Math.max(0, Math.min(focus - Math.floor(limit / 2), total - limit));
  if (focus < start) start = focus;
  if (focus >= start + limit) start = focus - limit + 1;
  return [start, start + limit];
}

export class ChoiceListView implements Renderable {
  private props: ResolvedProps;
  private theme: UiTheme;
  private revision = 0;
  private cache: { width: number; revision: number; lines: readonly string[] } | undefined;

  constructor(theme: UiTheme, props: ChoiceListProps) {
    this.theme = theme;
    this.props = resolveProps(props);
  }

  setProps(props: Partial<ChoiceListProps>): void {
    const current: ChoiceListProps = {
      title: this.props.title,
      items: this.props.items,
      selectedId: this.props.selectedId,
      help: this.props.help,
      ascii: this.props.ascii,
      ...(this.props.compactHelp === undefined ? {} : { compactHelp: this.props.compactHelp }),
      ...(this.props.metadata === undefined ? {} : { metadata: this.props.metadata }),
      ...(this.props.viewportRows === undefined ? {} : { viewportRows: this.props.viewportRows }),
    };
    this.props = resolveProps({ ...current, ...props });
    this.invalidate();
  }

  setTheme(theme: UiTheme): void {
    this.theme = theme;
    this.invalidate();
  }

  invalidate(): void {
    this.revision++;
    this.cache = undefined;
  }

  render(width: number): readonly string[] {
    const limit = normalizeWidth(width);
    if (limit === 0) return EMPTY;
    if (this.cache && this.cache.width === limit && this.cache.revision === this.revision) {
      return this.cache.lines;
    }
    const lines = this.build(limit);
    this.cache = { width: limit, revision: this.revision, lines };
    return lines;
  }

  private build(width: number): readonly string[] {
    const props = this.props;
    const focus = selectedIndex(props.items, props.selectedId);
    const height = props.viewportRows;
    const title = props.metadata ? `${props.title} · ${props.metadata}` : props.title;

    if (height !== undefined && height === 0) return EMPTY;
    if (width < MIN_FRAMED_WIDTH) {
      return this.tinyLine(props.items[focus], width, props.ascii);
    }
    if (height !== undefined && height < 3) {
      return this.shortLayout(props.items, focus, width, height, props.ascii);
    }
    if (height !== undefined && height <= 6) {
      return this.borderlessLayout(title, props.items, focus, width, height, props.help, props.ascii);
    }
    if (width < COMPACT_WIDTH || (height !== undefined && height <= 10)) {
      return this.compactLayout(title, props.items, focus, width, height, props.ascii);
    }
    return this.standardLayout(title, props.items, focus, width, props.help, props.compactHelp, props.ascii);
  }

  private tinyLine(item: ChoiceListItem | undefined, width: number, ascii: boolean): readonly string[] {
    const label = truncate(item?.label ?? NO_ITEMS, width);
    const labelWidth = displayWidth(label);
    if (labelWidth >= width) return [pad(label, width)];
    const separator = " · ";
    const remaining = width - labelWidth - displayWidth(separator);
    if (remaining < 1) return [pad(label, width)];
    return [pad(`${label}${separator}${truncate(shortHelp(ascii), remaining)}`, width)];
  }

  private shortLayout(
    items: readonly ChoiceListItem[],
    focus: number,
    width: number,
    height: number,
    ascii: boolean,
  ): readonly string[] {
    const item = items[focus];
    const first = item
      ? `${ascii ? ASCII_MARKER : UNICODE_MARKER} ${item.label}`
      : NO_ITEMS;
    if (height <= 1) return [this.paintSelectedLine(first, width)];
    return [
      this.paintSelectedLine(first, width),
      pad(this.theme.fg("muted", truncate(shortHelp(ascii), width)), width),
    ];
  }

  private borderlessLayout(
    title: string,
    items: readonly ChoiceListItem[],
    focus: number,
    width: number,
    height: number,
    help: string,
    ascii: boolean,
  ): readonly string[] {
    const lines: string[] = [];
    lines.push(pad(this.theme.fg("accent", this.theme.bold(truncate(title, width))), width));
    const capacity = Math.max(1, height - 2);
    if (items.length === 0) {
      lines.push(pad(this.theme.fg("muted", truncate(NO_ITEMS, width)), width));
    } else {
      const [start, end] = visibleRange(items.length, focus, capacity);
      for (let index = start; index < end; index += 1) {
        const item = items[index]!;
        lines.push(this.singleItemLine(item, index === focus, width, ascii));
      }
    }
    if (height >= 3) lines.push(pad(this.theme.fg("muted", truncate(help || shortHelp(ascii), width)), width));
    return lines.slice(0, height);
  }

  private compactLayout(
    title: string,
    items: readonly ChoiceListItem[],
    focus: number,
    width: number,
    viewportRows: number | undefined,
    ascii: boolean,
  ): readonly string[] {
    const body: string[] = [];
    if (items.length === 0) {
      body.push(this.theme.fg("muted", NO_ITEMS));
    } else {
      const capacity = viewportRows !== undefined && viewportRows >= 7
        ? Math.max(1, Math.min(10, viewportRows - 3))
        : Math.min(10, items.length);
      const [start, end] = visibleRange(items.length, focus, capacity);
      for (let index = start; index < end; index += 1) {
        const item = items[index]!;
        body.push(`${this.marker(index === focus, ascii)} ${this.itemLabel(item, index === focus)}`);
      }
    }
    body.push(this.theme.fg("muted", shortHelp(ascii)));
    return new Panel(this.theme, {
      title,
      border: "rounded",
      paddingX: 1,
      children: [{ render: () => body }],
    }).render(width);
  }

  private standardLayout(
    title: string,
    items: readonly ChoiceListItem[],
    focus: number,
    width: number,
    help: string,
    compactHelp: string | undefined,
    ascii: boolean,
  ): readonly string[] {
    const body: VisualLine[] = [];
    const showIcons = !ascii;
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index]!;
      const selected = index === focus;
      const icon = showIcons && item.icon ? `${item.icon} ` : "";
      body.push({
        itemIndex: index,
        text: `${this.marker(selected, ascii)} ${icon}${this.itemLabel(item, selected)}`,
      });
      if (item.description) {
        const indent = `  ${" ".repeat(displayWidth(icon))}`;
        body.push({ itemIndex: index, text: `${indent}${this.theme.fg("muted", item.description)}` });
      }
    }
    const capacity = Math.max(1, Math.min(STANDARD_BODY_ROWS, body.length || STANDARD_BODY_ROWS));
    let visible = body;
    if (items.length > 0) {
      const selectedStart = body.findIndex((line) => line.itemIndex === focus);
      const selectedEnd = body.map((line) => line.itemIndex).lastIndexOf(focus);
      const startLine = selectedStart < 0 ? 0 : selectedStart;
      const endLine = selectedEnd < 0 ? startLine : selectedEnd + 1;
      if (body.length > capacity) {
        let start = Math.max(0, Math.min(startLine, body.length - capacity));
        if (endLine > start + capacity) start = Math.max(0, endLine - capacity);
        if (startLine < start) start = startLine;
        visible = body.slice(start, start + capacity);
      }
    }
    const content: string[] = visible.length === 0
      ? [this.theme.fg("muted", NO_ITEMS)]
      : visible.map((line) => line.text);
    const innerWidth = Math.max(0, width - 4);
    content.push(this.theme.fg("muted", displayHelp(help || shortHelp(ascii), compactHelp, ascii, innerWidth)));
    return new Panel(this.theme, {
      title,
      border: "rounded",
      paddingX: 1,
      children: [{ render: () => content }],
    }).render(width);
  }

  private singleItemLine(item: ChoiceListItem, selected: boolean, width: number, ascii: boolean): string {
    const raw = `${this.marker(selected, ascii)} ${this.itemLabel(item, selected)}`;
    return pad(truncate(raw, width), width);
  }

  private paintSelectedLine(text: string, width: number): string {
    return pad(this.theme.fg("accent", this.theme.bold(truncate(text, width))), width);
  }

  private marker(selected: boolean, ascii: boolean): string {
    if (!selected) return " ";
    return this.theme.fg("accent", ascii ? ASCII_MARKER : UNICODE_MARKER);
  }

  private itemLabel(item: ChoiceListItem, selected: boolean): string {
    return selected
      ? this.theme.fg("accent", this.theme.bold(item.label))
      : this.theme.fg("text", item.label);
  }
}
