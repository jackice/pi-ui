import { normalizeWidth, sanitizeLine, truncate, wrap } from "../core/ansi.js";
import { UI_MAX_BYTES, UI_MAX_LINES, clampChars, clampCharsTail, clampUtf8, takeLines, utf8Bytes } from "../core/limits.js";
import type { UiTheme } from "../core/theme.js";
import { layoutTailViewport } from "../core/viewport.js";

export interface SourceLine {
  text: string;
  number: number | null;
}

export interface StableViewportPolicy {
  /** 包含摘要行的视觉行容量。 */
  capacity: number;
  /** 同宽、同 epoch 上一帧已提交的高度。 */
  previousHeight: number;
  /** 候选尾部之前已有逻辑或视觉省略。 */
  omittedBefore?: boolean;
  /** 输入触发了字节/行数安全限制。 */
  safety?: boolean;
}

export interface PreviewPolicy {
  direction: "head" | "tail";
  maxLogicalLines?: number;
  maxVisualRows: number;
  expanded: boolean;
  hideCount?: boolean;
  /** 折叠流式尾部的最小 gutter 位数；OMP streaming 为 4。 */
  minLineDigits?: number;
  stableViewport?: StableViewportPolicy;
}

export interface CodeBlockLayout {
  width: number;
  height: number;
  hidden: boolean;
  /** 实际使用的 gutter 位数；0 表示未显示行号。 */
  digits: number;
}

export type Highlight = (code: string, language: string | undefined) => readonly string[];

const HIGHLIGHT_MAX_LINES = 10_000;
const HIGHLIGHT_MAX_BYTES = 256 * 1024;

export interface CodeBlockProps {
  lines: readonly SourceLine[];
  language?: string;
  highlight?: Highlight;
  /** 完整前文，用于在预算内保证尾部词法上下文；缺省只高亮候选尾部。 */
  highlightSource?: string;
  showLineNumbers: boolean;
  preview: PreviewPolicy;
}

export class CodeBlock {
  private props: CodeBlockProps;
  private theme: UiTheme;
  private layout: CodeBlockLayout | undefined;

  constructor(theme: UiTheme, props: CodeBlockProps) {
    this.theme = theme;
    this.props = props;
  }

  setProps(props: Partial<CodeBlockProps>): void {
    this.props = { ...this.props, ...props };
  }

  setTheme(theme: UiTheme): void {
    this.theme = theme;
  }

  /** 最近一次渲染产生的稳定视口布局；未启用或渲染失败时为 undefined。 */
  viewportLayout(): CodeBlockLayout | undefined {
    return this.layout;
  }

  render(width: number): readonly string[] {
    this.layout = undefined;
    const limit = normalizeWidth(width);
    if (limit === 0) return [];
    if (
      this.props.preview.stableViewport !== undefined
      && this.props.preview.direction === "tail"
      && !this.props.preview.expanded
    ) {
      return this.renderStable(limit);
    }
    const { preview, showLineNumbers } = this.props;
    const all = this.props.lines;
    let selected = all;
    let hidden = 0;
    let safety = false;
    if (!preview.expanded && preview.maxLogicalLines !== undefined) {
      const max = Math.max(0, preview.maxLogicalLines);
      hidden = Math.max(0, all.length - max);
      selected = preview.direction === "head" ? all.slice(0, max) : all.slice(all.length - max);
    }
    const bounded: SourceLine[] = [];
    let bytes = 0;
    for (const line of selected) {
      if (bounded.length >= UI_MAX_LINES || bytes >= UI_MAX_BYTES) {
        safety = true;
        break;
      }
      const clamped = clampUtf8(line.text, UI_MAX_BYTES - bytes);
      if (clamped.truncated) safety = true;
      bounded.push({ ...line, text: clamped.text });
      bytes += utf8Bytes(clamped.text);
    }
    selected = bounded;
    if (selected.length === 0) return [];

    const highlightLimit = preview.expanded ? Math.min(selected.length, 200) : selected.length;
    let highlighted: readonly string[] | undefined;
    if (this.props.highlight !== undefined && highlightLimit > 0 && highlightLimit <= HIGHLIGHT_MAX_LINES) {
      try {
        const source = selected.slice(0, highlightLimit).map((line) => sanitizeLine(line.text)).join("\n");
        if (utf8Bytes(source) <= HIGHLIGHT_MAX_BYTES) {
          const result = this.props.highlight(source, this.props.language);
          if (result.length === highlightLimit) highlighted = result;
        }
      } catch {
        // 高亮失败时使用纯文本。
      }
    }

    const digits = showLineNumbers
      ? Math.max(1, ...selected.map((line) => (line.number === null ? 1 : String(line.number).length)))
      : 0;
    const gutter = showLineNumbers ? digits + 1 : 0;
    const available = Math.max(1, limit - gutter);
    const rows: string[] = [];
    const charCap = UI_MAX_LINES * available;
    for (const [lineIndex, line] of selected.entries()) {
      if (rows.length >= UI_MAX_LINES) {
        safety = true;
        break;
      }
      const boundedLine = clampChars(line.text, charCap);
      if (boundedLine.truncated) safety = true;
      const limited = takeLines(boundedLine.text, UI_MAX_LINES);
      if (limited.truncated) safety = true;
      const styledPieces = highlighted?.[lineIndex] !== undefined && !boundedLine.truncated && !limited.truncated
        ? (highlighted[lineIndex] ?? "").split("\n")
        : undefined;
      for (const [pieceIndex, piece] of limited.lines.entries()) {
        const visuals = wrap(styledPieces?.[pieceIndex] ?? sanitizeLine(piece), available);
        if (rows.length + visuals.length > UI_MAX_LINES) {
          rows.push(...visuals.slice(0, UI_MAX_LINES - rows.length));
          safety = true;
          break;
        }
        for (const [index, visual] of visuals.entries()) {
          const prefix = showLineNumbers
            ? (index === 0 && pieceIndex === 0 && line.number !== null ? String(line.number).padStart(digits) : " ".repeat(digits)) + " "
            : "";
          rows.push(this.theme.fg("text", prefix + visual));
        }
      }
    }
    const maxRows = preview.expanded ? Number.POSITIVE_INFINITY : preview.maxVisualRows;
    const visualHidden = Math.max(0, rows.length - maxRows);
    let visible = rows;
    if (visualHidden > 0) {
      visible = preview.direction === "head" ? rows.slice(0, maxRows) : rows.slice(rows.length - maxRows);
    }
    const truncated = hidden > 0 || visualHidden > 0 || safety;
    const summaryText = safety || preview.hideCount === true
      ? "UI safety limit — available result not fully shown"
      : hidden > 0 && visualHidden === 0
        ? `… ${hidden} more lines`
        : "… partial content not shown";
    const summary = this.theme.fg("muted", summaryText);
    const result = truncated
      ? preview.direction === "head" ? [...visible, summary] : [summary, ...visible]
      : visible;
    return result.map((row) => truncate(row, limit));
  }

  private renderStable(limit: number): readonly string[] {
    const { preview, showLineNumbers, lines } = this.props;
    const policy = preview.stableViewport;
    if (policy === undefined) return [];
    const capacity = Math.max(1, Math.min(UI_MAX_LINES, Math.floor(policy.capacity)));
    const maxLogical = preview.maxLogicalLines ?? lines.length;
    const selected = lines.slice(Math.max(0, lines.length - Math.max(0, Math.floor(maxLogical))));

    let safety = policy.safety === true;
    const minDigits = Math.max(1, Math.floor(preview.minLineDigits ?? 1));
    const numberDigits = showLineNumbers
      ? Math.max(minDigits, ...selected.map((line) => (line.number === null ? 1 : String(line.number).length)))
      : 0;
    // 极窄宽度无法为正文保留至少 1 cell 时隐藏 gutter，优先保留内容。
    const showNumbers = showLineNumbers && limit - (numberDigits + 1) >= 1;
    const digits = showNumbers ? numberDigits : 0;
    const gutter = showNumbers ? digits + 1 : 0;
    const available = Math.max(1, limit - gutter);

    let highlighted: readonly string[] | undefined;
    if (this.props.highlight !== undefined) {
      const fallback = selected.map((line) => sanitizeLine(line.text)).join("\n");
      let input = fallback;
      let contextLines = selected.length;
      const source = this.props.highlightSource;
      if (source !== undefined && source.length > 0) {
        // 逐行 sanitize 保留真实行数；去掉一个尾随空行以匹配逻辑行编号。
        const sourceLines = source.split("\n").map((line) => sanitizeLine(line));
        if (sourceLines.length > 1 && sourceLines.at(-1) === "") sourceLines.pop();
        const full = sourceLines.join("\n");
        if (sourceLines.length <= HIGHLIGHT_MAX_LINES && utf8Bytes(full) <= HIGHLIGHT_MAX_BYTES) {
          input = full;
          contextLines = sourceLines.length;
        }
      }
      try {
        if (contextLines >= selected.length) {
          const result = this.props.highlight(input, this.props.language);
          if (result.length === contextLines) highlighted = result.slice(result.length - selected.length);
        }
      } catch {
        // 高亮失败时使用纯文本。
      }
    }

    const charCap = available * capacity;
    const collected: string[] = [];
    let hiddenLogical = lines.length - selected.length;
    let hiddenVisual = 0;
    for (let index = selected.length - 1; index >= 0; index--) {
      if (collected.length >= capacity) {
        hiddenLogical += index + 1;
        break;
      }
      const line = selected[index];
      if (line === undefined) continue;
      const bounded = clampCharsTail(line.text, charCap);
      if (bounded.truncated) safety = true;
      const styled = highlighted?.[index] !== undefined && !bounded.truncated ? highlighted[index] : undefined;
      const rowText = this.lineRows({ text: bounded.text, number: line.number }, styled, digits, showNumbers, available);
      const room = capacity - collected.length;
      if (rowText.length > room) {
        hiddenVisual += rowText.length - room;
        collected.unshift(...rowText.slice(rowText.length - room));
      } else {
        collected.unshift(...rowText);
      }
    }

    const omitted = policy.omittedBefore === true || hiddenLogical > 0 || hiddenVisual > 0 || safety;
    const summaryText = safety
      ? "UI safety limit — available result not fully shown"
      : "… earlier content hidden";
    const summary = omitted && capacity >= 2
      ? truncate(this.theme.fg("muted", summaryText), limit)
      : undefined;
    const layout = layoutTailViewport({
      rows: collected,
      capacity,
      previousHeight: policy.previousHeight,
      omittedBefore: omitted,
      ...(summary === undefined ? {} : { summary }),
    });
    this.layout = { width: limit, height: layout.height, hidden: layout.hidden, digits };
    return layout.rows;
  }

  private lineRows(
    line: SourceLine,
    styled: string | undefined,
    digits: number,
    showNumbers: boolean,
    available: number,
  ): string[] {
    const rows: string[] = [];
    const limited = takeLines(sanitizeLine(line.text), UI_MAX_LINES);
    const pieces = styled?.split("\n");
    for (const [pieceIndex, piece] of limited.lines.entries()) {
      const visuals = wrap(pieces?.[pieceIndex] ?? piece, available);
      for (const [index, visual] of visuals.entries()) {
        const prefix = showNumbers
          ? ((index === 0 && pieceIndex === 0 && line.number !== null ? String(line.number).padStart(digits) : " ".repeat(digits)) + " ")
          : "";
        rows.push(this.theme.fg("text", prefix + visual));
      }
    }
    return rows;
  }
}
