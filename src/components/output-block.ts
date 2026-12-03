import { normalizeWidth, truncate, wrap } from "../core/ansi.js";
import { UI_MAX_BYTES, UI_MAX_LINES, clampChars, clampUtf8, takeLines, utf8Bytes } from "../core/limits.js";
import type { UiTheme } from "../core/theme.js";
import { sanitizeSgr } from "../core/safe-sgr.js";
import { layoutTailViewport } from "../core/viewport.js";

export interface OutputStableViewport {
  /** 包含摘要行的视觉行容量。 */
  capacity: number;
  /** 同宽、同 epoch 上一帧已提交的高度。 */
  previousHeight: number;
}

export interface OutputPreviewPolicy {
  direction: "head" | "tail";
  maxVisualRows: number;
  expanded: boolean;
  stableViewport?: OutputStableViewport;
}

export interface OutputBlockLayout {
  width: number;
  height: number;
  hidden: boolean;
}

export interface OutputBlockProps {
  rows: readonly string[];
  ansi: boolean;
  preview: OutputPreviewPolicy;
  theme?: UiTheme;
}

export class OutputBlock {
  private props: OutputBlockProps;
  private theme: UiTheme;
  private layout: OutputBlockLayout | undefined;

  constructor(theme: UiTheme, props: OutputBlockProps) {
    this.theme = theme;
    this.props = props;
  }

  setProps(props: Partial<OutputBlockProps>): void {
    this.props = { ...this.props, ...props };
  }

  setTheme(theme: UiTheme): void {
    this.theme = theme;
  }

  /** 最近一次渲染产生的稳定视口布局；未启用或渲染失败时为 undefined。 */
  viewportLayout(): OutputBlockLayout | undefined {
    return this.layout;
  }

  render(width: number): readonly string[] {
    this.layout = undefined;
    const limit = normalizeWidth(width);
    if (limit === 0) return [];
    let safety = false;
    const source: string[] = [];
    let bytes = 0;
    for (const row of this.props.rows) {
      if (source.length >= UI_MAX_LINES || bytes >= UI_MAX_BYTES) {
        safety = true;
        break;
      }
      const remaining = UI_MAX_BYTES - bytes;
      const clamped = clampUtf8(row, remaining);
      if (clamped.truncated) safety = true;
      source.push(clamped.text);
      bytes += utf8Bytes(clamped.text);
    }
    const rows: string[] = [];
    const charCap = UI_MAX_LINES * limit;
    let logical = 0;
    for (const row of source) {
      if (logical >= UI_MAX_LINES) {
        safety = true;
        break;
      }
      const limited = takeLines(row, UI_MAX_LINES - logical);
      if (limited.truncated) safety = true;
      const parts = limited.lines;
      if (parts.length > 1 && parts.at(-1) === "") parts.pop();
      logical += parts.length;
      for (const raw of parts) {
        if (rows.length >= UI_MAX_LINES) {
          safety = true;
          break;
        }
        const bounded = clampChars(raw, charCap);
        if (bounded.truncated) safety = true;
        const visual = wrap(sanitizeSgr(bounded.text, this.props.ansi), limit);
        if (rows.length + visual.length > UI_MAX_LINES) {
          rows.push(...visual.slice(0, UI_MAX_LINES - rows.length));
          safety = true;
          break;
        }
        rows.push(...visual);
      }
      if (safety && rows.length >= UI_MAX_LINES) break;
    }
    if (rows.length === 0) return [];
    const stable = this.props.preview.stableViewport;
    if (stable !== undefined && this.props.preview.direction === "tail" && !this.props.preview.expanded) {
      const capacity = Math.max(1, Math.min(UI_MAX_LINES, Math.floor(stable.capacity)));
      const hidden = rows.length > capacity || safety;
      const summaryText = safety
        ? "UI safety limit — available result not fully shown"
        : "… earlier output hidden";
      const summary = hidden && capacity >= 2
        ? truncate(this.theme.fg("muted", summaryText), limit)
        : undefined;
      const layout = layoutTailViewport({
        rows: rows.slice(Math.max(0, rows.length - capacity)),
        capacity,
        previousHeight: stable.previousHeight,
        omittedBefore: hidden,
        ...(summary === undefined ? {} : { summary }),
      });
      this.layout = { width: limit, height: layout.height, hidden: layout.hidden };
      return layout.rows;
    }
    const shown = this.props.preview.expanded
      ? rows
      : this.props.preview.direction === "head"
        ? rows.slice(0, this.props.preview.maxVisualRows)
        : rows.slice(rows.length - this.props.preview.maxVisualRows);
    const hidden = rows.length - shown.length;
    const summaryText = safety
      ? "UI safety limit — available result not fully shown"
      : `… ${hidden} more rows`;
    const summary = this.theme.fg("muted", summaryText);
    const result = hidden > 0 || safety
      ? this.props.preview.direction === "head" ? [...shown, summary] : [summary, ...shown]
      : shown;
    return result.map((row) => truncate(row, limit));
  }
}
