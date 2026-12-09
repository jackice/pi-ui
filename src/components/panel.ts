import { displayWidth, middleTruncate, normalizeWidth, pad, sanitizeLine, truncate } from "../core/ansi.js";
import {
  BORDERS,
  joinSides,
  renderChildLines,
  type BorderStyle,
  type Renderable,
} from "../core/layout.js";
import type { Tone, UiTheme } from "../core/theme.js";

export type { Renderable } from "../core/layout.js";

export type FrameTruncateMode = "end" | "middle" | "drop";

export interface FrameLabelPart {
  /** 原始纯文本；内部统一 sanitize，不接受已着色 ANSI。 */
  text: string;
  tone?: Tone;
  /** 缺省 0；数值越高越优先保留。 */
  priority?: number;
  truncate?: FrameTruncateMode;
}

export interface FrameSection {
  /** 有非空 label 才绘制横向分隔线。 */
  label?: string;
  children: readonly Renderable[];
}

export interface PanelFrameOptions {
  header?: readonly FrameLabelPart[];
  headerRight?: readonly FrameLabelPart[];
  footer?: readonly FrameLabelPart[];
  footerAlign?: "left" | "right";
  /** 第一个可见页脚标签在底边行中的原始字符串起点（含 ANSI）。 */
  onFooterLabel?: (text: string, styled: string, offset: number) => void;
  /** 存在时替代 children 渲染，二者不会同时输出。 */
  sections?: readonly FrameSection[];
  borderTone?: Tone;
}

export interface PanelProps {
  title?: string;
  titleRight?: string;
  tone?: Tone;
  border?: BorderStyle;
  paddingX?: number;
  paddingY?: number;
  frame?: PanelFrameOptions;
  /** 正文最少行数：不足时补空行，避免 overlay 透底；不含边框与 paddingY。 */
  minBodyRows?: number;
  children: readonly Renderable[];
}

const EMPTY_LINES: readonly string[] = [];
const LABEL_SEPARATOR = " · ";
const LABEL_SEPARATOR_WIDTH = 3;
const DIVIDERS: Readonly<Record<Exclude<BorderStyle, "none">, { left: string; right: string }>> = {
  rounded: { left: "├", right: "┤" },
  square: { left: "├", right: "┤" },
};

type ContentLine =
  | { kind: "divider"; label: string }
  | { kind: "line"; text: string };

interface FittedLabel {
  text: string;
  tone: Tone;
}

interface HeaderPart {
  text: string;
  tone: Tone;
  priority: number;
  truncate: FrameTruncateMode;
}

export class Panel implements Renderable {
  private props: PanelProps;
  private theme: UiTheme;
  private revision = 0;
  private cache: { width: number; revision: number; lines: readonly string[] } | undefined;

  constructor(theme: UiTheme, props: PanelProps) {
    this.theme = theme;
    this.props = props;
  }

  setProps(props: Partial<PanelProps>): void {
    this.props = { ...this.props, ...props };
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
    if (limit === 0) return EMPTY_LINES;
    if (this.cache && this.cache.width === limit && this.cache.revision === this.revision) {
      return this.cache.lines;
    }

    const lines = this.build(limit);
    this.cache = { width: limit, revision: this.revision, lines };
    return lines;
  }

  private build(width: number): readonly string[] {
    const frame = this.props.frame;
    const requestedBorder = this.props.border ?? "rounded";
    const requestedPaddingX = nonNegative(this.props.paddingX ?? 1);
    const paddingY = nonNegative(this.props.paddingY ?? 0);
    const available = width - 2;
    const paddingX = Math.min(requestedPaddingX, Math.floor(Math.max(0, available) / 2));
    const inner = available - paddingX * 2;

    if (requestedBorder === "none" || width < 2 || (frame !== undefined && inner < 1)) {
      const borderlessPadding = requestedBorder === "none" || frame === undefined ? requestedPaddingX : 0;
      return this.buildBorderless(width, borderlessPadding, paddingY);
    }

    const chars = BORDERS[requestedBorder];
    const borderTone = frame?.borderTone ?? "border";
    const vertical = this.theme.fg(borderTone, chars.vertical);
    const content = this.buildContent(inner);
    const minBodyRows = nonNegative(this.props.minBodyRows ?? 0);
    const lines: string[] = [this.buildTop(width, chars)];

    const blankInside = " ".repeat(available);
    for (let i = 0; i < paddingY; i++) lines.push(vertical + blankInside + vertical);

    for (const item of content) {
      if (item.kind === "divider") {
        lines.push(this.buildDivider(width, chars, item.label));
        continue;
      }
      lines.push(vertical + " ".repeat(paddingX) + pad(item.text, inner) + " ".repeat(paddingX) + vertical);
    }
    for (let i = content.length; i < minBodyRows; i++) lines.push(vertical + blankInside + vertical);

    for (let i = 0; i < paddingY; i++) lines.push(vertical + blankInside + vertical);
    lines.push(this.buildBottom(width, chars));
    return lines;
  }

  private borderTone(): Tone {
    return this.props.frame?.borderTone ?? "border";
  }

  private buildContent(inner: number): ContentLine[] {
    const sections = this.props.frame?.sections;
    if (sections === undefined) {
      return renderChildLines(this.props.children, inner).map((text) => ({ kind: "line", text }));
    }

    const lines: ContentLine[] = [];
    for (const section of sections) {
      const rendered = renderChildLines(section.children, inner).map((text) => ({ kind: "line" as const, text }));
      if (rendered.length === 0) continue;
      const label = singleLine(section.label ?? "");
      if (label.length > 0) lines.push({ kind: "divider", label });
      lines.push(...rendered);
    }
    return lines;
  }

  private buildBorderless(width: number, requestedPaddingX: number, paddingY: number): readonly string[] {
    const frame = this.props.frame;
    const paddingX = Math.min(requestedPaddingX, Math.floor(width / 2));
    const inner = Math.max(0, width - paddingX * 2);
    const lines: string[] = [];

    if (frame !== undefined) {
      const header = this.renderHeaderLine(width);
      if (header.length > 0) lines.push(header);
    } else {
      const title = sanitizeLine(this.props.title ?? "");
      const right = sanitizeLine(this.props.titleRight ?? "");
      if (title.length > 0 || right.length > 0) {
        const left = title.length > 0 ? this.theme.fg(this.props.tone ?? "accent", title) : "";
        lines.push(joinSides(left, right.length > 0 ? this.theme.fg("muted", right) : "", width));
      }
    }

    for (let i = 0; i < paddingY; i++) lines.push("");

    if (inner > 0) {
      for (const item of this.buildContent(inner)) {
        if (item.kind === "divider") {
          lines.push(" ".repeat(paddingX) + this.theme.fg("accent", truncate(item.label, inner)));
        } else {
          lines.push(" ".repeat(paddingX) + truncate(item.text, inner));
        }
      }
      const footer = this.fittedFooter(width);
      if (footer.length > 0) lines.push(" ".repeat(paddingX) + truncate(this.renderLabels(footer), inner));
    }
    return lines;
  }

  private buildTop(width: number, chars: (typeof BORDERS)["rounded"]): string {
    if (this.props.frame === undefined) return this.buildLegacyTop(width, chars);
    const innerWidth = width - 2;
    const borderTone = this.borderTone();
    const leftParts = this.headerParts(true);
    const rightParts = this.headerParts(false);
    const { left: leftBudget, right: rightBudget } = allocateHeader(
      labelWidth(leftParts),
      labelWidth(rightParts),
      innerWidth,
    );
    const fittedLeft = fitLabels(leftParts, leftBudget);
    const fittedRight = fitLabels(rightParts, rightBudget);
    const leftText = fittedLeft.length > 0
      ? this.theme.fg(borderTone, `${chars.horizontal} `) + this.renderLabels(fittedLeft) + this.theme.fg(borderTone, " ")
      : this.theme.fg(borderTone, chars.horizontal);
    const rightText = fittedRight.length > 0
      ? this.theme.fg(borderTone, " ") + this.renderLabels(fittedRight) + this.theme.fg(borderTone, " ")
      : "";
    const fill = Math.max(0, innerWidth - displayWidth(leftText) - displayWidth(rightText));

    return (
      this.theme.fg(borderTone, chars.topLeft) +
      leftText +
      this.theme.fg(borderTone, chars.horizontal.repeat(fill)) +
      rightText +
      this.theme.fg(borderTone, chars.topRight)
    );
  }

  private buildLegacyTop(width: number, chars: (typeof BORDERS)["rounded"]): string {
    const innerWidth = width - 2;
    const title = sanitizeLine(this.props.title ?? "");
    const right = sanitizeLine(this.props.titleRight ?? "");
    const leftColored =
      title.length > 0
        ? this.theme.fg("border", `${chars.horizontal} `) +
          this.theme.fg(this.props.tone ?? "accent", title) +
          this.theme.fg("border", " ")
        : this.theme.fg("border", chars.horizontal);
    const rightColored =
      right.length > 0
        ? this.theme.fg("border", " ") + this.theme.fg("muted", right) + this.theme.fg("border", " ")
        : this.theme.fg("border", chars.horizontal);

    const wantedRight = displayWidth(rightColored);
    const rightBudget = Math.min(wantedRight, innerWidth);
    const leftBudget = Math.max(0, innerWidth - rightBudget - (rightBudget > 0 ? 1 : 0));
    const renderedLeft = truncate(leftColored, leftBudget);
    const renderedRight = truncate(rightColored, rightBudget);
    const fill = Math.max(0, innerWidth - displayWidth(renderedLeft) - displayWidth(renderedRight));

    return (
      this.theme.fg("border", chars.topLeft) +
      renderedLeft +
      this.theme.fg("border", chars.horizontal.repeat(fill)) +
      renderedRight +
      this.theme.fg("border", chars.topRight)
    );
  }

  private buildDivider(
    width: number,
    chars: (typeof BORDERS)["rounded"],
    label: string,
  ): string {
    const borderTone = this.borderTone();
    const available = width - 2;
    const divider = DIVIDERS[this.props.border === "square" ? "square" : "rounded"];
    const horizontal = this.theme.fg(borderTone, chars.horizontal);
    const budget = available - 3;
    if (budget < 1) {
      return this.theme.fg(borderTone, divider.left) + horizontal.repeat(Math.max(0, available)) + this.theme.fg(borderTone, divider.right);
    }
    const text = middleTruncate(label, budget);
    const fill = Math.max(0, available - 3 - displayWidth(text));
    return (
      this.theme.fg(borderTone, divider.left) +
      this.theme.fg(borderTone, `${chars.horizontal} `) +
      this.theme.fg("accent", text) +
      this.theme.fg(borderTone, " ") +
      horizontal.repeat(fill) +
      this.theme.fg(borderTone, divider.right)
    );
  }

  private buildBottom(width: number, chars: (typeof BORDERS)["rounded"]): string {
    const borderTone = this.borderTone();
    const available = width - 2;
    const labels = this.fittedFooter(available);
    if (labels.length === 0) {
      return (
        this.theme.fg(borderTone, chars.bottomLeft) +
        this.theme.fg(borderTone, chars.horizontal.repeat(available)) +
        this.theme.fg(borderTone, chars.bottomRight)
      );
    }

    const observe = this.props.frame?.onFooterLabel;
    const styled = observe === undefined ? undefined : labels.map((label) => this.theme.fg(label.tone, label.text));
    const text = " " + (styled?.join(LABEL_SEPARATOR) ?? this.renderLabels(labels)) + " ";
    const shownWidth = Math.min(displayWidth(text), available);
    const clipped = truncate(text, available);
    const free = Math.max(0, available - shownWidth);
    const leftAligned = this.props.frame?.footerAlign === "left";
    const leftFill = leftAligned ? 0 : Math.max(0, free - (free > 0 ? 1 : 0));
    const rightFill = free - leftFill;

    const prefix = this.theme.fg(borderTone, chars.bottomLeft) +
      this.theme.fg(borderTone, chars.horizontal.repeat(leftFill));
    if (styled?.[0] !== undefined && clipped.startsWith(" " + styled[0])) {
      observe?.(labels[0]!.text, styled[0], prefix.length + 1);
    }
    return (
      prefix +
      clipped +
      this.theme.fg(borderTone, chars.horizontal.repeat(rightFill)) +
      this.theme.fg(borderTone, chars.bottomRight)
    );
  }

  private headerParts(left: boolean): HeaderPart[] {
    const frame = this.props.frame;
    if (frame === undefined) return [];
    const explicit = left ? frame.header : frame.headerRight;
    const legacyText = left ? this.props.title : this.props.titleRight;
    const source: readonly FrameLabelPart[] = explicit ?? (legacyText === undefined || legacyText.length === 0
      ? []
      : [{ text: legacyText, tone: left ? this.props.tone ?? "accent" : "muted" }]);

    return source.map((part) => ({
      text: singleLine(part.text),
      tone: part.tone ?? (left ? this.props.tone ?? "accent" : "muted"),
      priority: Number.isFinite(part.priority) ? part.priority ?? 0 : 0,
      truncate: part.truncate ?? "end",
    })).filter((part) => part.text.length > 0);
  }

  private fittedFooter(available: number): FittedLabel[] {
    const footer = this.props.frame?.footer;
    if (footer === undefined || footer.length === 0) return [];
    const parts: HeaderPart[] = footer.map((part) => ({
      text: singleLine(part.text),
      tone: part.tone ?? "muted",
      priority: Number.isFinite(part.priority) ? part.priority ?? 0 : 0,
      truncate: part.truncate ?? "end",
    })).filter((part) => part.text.length > 0);
    return fitLabels(parts, Math.max(0, available - 2));
  }

  private renderHeaderLine(width: number): string {
    const leftParts = this.headerParts(true);
    const rightParts = this.headerParts(false);
    const { left, right } = allocateHeader(labelWidth(leftParts), labelWidth(rightParts), width);
    const fittedLeft = fitLabels(leftParts, left);
    const fittedRight = fitLabels(rightParts, right);
    const leftText = this.renderLabels(fittedLeft);
    const rightText = this.renderLabels(fittedRight);
    if (leftText.length === 0) return rightText.length === 0 ? "" : joinSides("", rightText, width);
    if (rightText.length === 0) return leftText;
    return joinSides(leftText, rightText, width);
  }

  private renderLabels(labels: readonly FittedLabel[]): string {
    return labels.map((label) => this.theme.fg(label.tone, label.text)).join(LABEL_SEPARATOR);
  }
}

function allocateHeader(
  leftNeeded: number,
  rightNeeded: number,
  innerWidth: number,
): { left: number; right: number } {
  const leftDeco = leftNeeded > 0 ? 3 : 1;
  const rightDeco = rightNeeded > 0 ? 2 : 0;
  if (leftDeco + leftNeeded + rightDeco + rightNeeded <= innerWidth) {
    return { left: leftNeeded, right: rightNeeded };
  }

  let right = rightNeeded;
  if (leftNeeded > 0 && rightNeeded > 0) {
    right = Math.min(rightNeeded, Math.max(0, innerWidth - leftDeco - 1));
  } else if (rightNeeded > 0) {
    right = Math.min(rightNeeded, Math.max(0, innerWidth - rightDeco - 1));
  }
  const rightActual = right > 0 ? right + rightDeco : 0;
  const left = Math.max(0, innerWidth - rightActual - leftDeco);
  return { left, right };
}

function labelWidth(parts: readonly HeaderPart[]): number {
  if (parts.length === 0) return 0;
  return parts.reduce((sum, part) => sum + displayWidth(part.text), 0) + LABEL_SEPARATOR_WIDTH * (parts.length - 1);
}

function fitLabels(parts: readonly HeaderPart[], budget: number): FittedLabel[] {
  if (parts.length === 0 || budget < 1) return [];

  const allocations = new Map<number, number>();
  const order = parts
    .map((part, index) => ({ index, priority: part.priority }))
    .sort((a, b) => b.priority - a.priority || a.index - b.index);

  let remaining = budget;
  for (const { index } of order) {
    const part = parts[index]!;
    const separator = allocations.size > 0 ? LABEL_SEPARATOR_WIDTH : 0;
    const available = remaining - separator;
    if (available < 1) continue;
    const desired = displayWidth(part.text);
    const allocated = Math.min(desired, available);
    if (part.truncate === "drop" && allocated < desired) continue;
    allocations.set(index, allocated);
    remaining -= allocated + separator;
  }

  const result: FittedLabel[] = [];
  for (const [index, part] of parts.entries()) {
    const allocated = allocations.get(index);
    if (allocated === undefined) continue;
    const text = part.truncate === "middle" ? middleTruncate(part.text, allocated) : truncate(part.text, allocated);
    if (text.length === 0) continue;
    result.push({ text, tone: part.tone });
  }
  return result;
}

function singleLine(text: string): string {
  return sanitizeLine(text).replace(/\n/g, " ").trim();
}

function nonNegative(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}
