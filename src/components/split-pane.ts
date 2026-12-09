import { normalizeWidth, pad, truncate } from "../core/ansi.js";
import type { Renderable } from "../core/layout.js";

export interface SplitPaneProps {
  left: Renderable;
  right: Renderable;
  /** 右侧占比；默认 0.62。 */
  ratio?: number;
  minLeftWidth: number;
  minRightWidth: number;
  /** 低于该外宽时退化为单栏；默认 64。 */
  minOuterWidth?: number;
  activePane: "left" | "right";
  /** 正文高度预算（已扣 shell chrome）；0 返回空。 */
  height: number;
}

export interface SplitPaneLayout {
  readonly twoPane: boolean;
  readonly leftWidth: number;
  readonly rightWidth: number;
  readonly dividerWidth: number;
}

const EMPTY_LINES: readonly string[] = [];

export class SplitPane implements Renderable {
  private props: SplitPaneProps;
  private revision = 0;
  private cache: { width: number; revision: number; lines: readonly string[] } | undefined;

  constructor(props: SplitPaneProps) {
    this.props = props;
  }

  setProps(props: Partial<SplitPaneProps>): void {
    this.props = { ...this.props, ...props };
    this.invalidate();
  }

  invalidate(): void {
    this.revision++;
    this.cache = undefined;
  }

  layout(width: number): SplitPaneLayout {
    const outer = normalizeWidth(width);
    const height = positive(this.props.height);
    if (outer === 0 || height === 0) return { twoPane: false, leftWidth: 0, rightWidth: 0, dividerWidth: 0 };
    const minLeft = positive(this.props.minLeftWidth);
    const minRight = positive(this.props.minRightWidth);
    const minOuter = Math.max(1, positive(this.props.minOuterWidth ?? 64));
    const available = Math.max(0, outer - 1);
    const ratio = clampRatio(this.props.ratio ?? 0.62);
    const desiredLeft = Math.round(available * (1 - ratio));
    const twoPane = outer >= minOuter && available >= minLeft + minRight;
    if (!twoPane) {
      return {
        twoPane: false,
        leftWidth: this.props.activePane === "left" ? outer : 0,
        rightWidth: this.props.activePane === "right" ? outer : 0,
        dividerWidth: 0,
      };
    }
    const leftWidth = Math.max(minLeft, Math.min(available - minRight, desiredLeft));
    return { twoPane: true, leftWidth, rightWidth: available - leftWidth, dividerWidth: 1 };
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
    const height = positive(this.props.height);
    if (height === 0) return EMPTY_LINES;
    const layout = this.layout(width);
    if (!layout.twoPane) {
      const child = this.props.activePane === "left" ? this.props.left : this.props.right;
      return fitHeight(child.render(width), width, height);
    }
    const left = fitHeight(this.props.left.render(layout.leftWidth), layout.leftWidth, height);
    const right = fitHeight(this.props.right.render(layout.rightWidth), layout.rightWidth, height);
    const rows: string[] = [];
    for (let index = 0; index < height; index += 1) {
      rows.push(`${left[index] ?? pad("", layout.leftWidth)}│${right[index] ?? pad("", layout.rightWidth)}`);
    }
    return rows;
  }
}

function fitHeight(lines: readonly string[], width: number, height: number): string[] {
  const rows: string[] = [];
  for (let index = 0; index < height; index += 1) {
    rows.push(pad(truncate(lines[index] ?? "", width), width));
  }
  return rows;
}

function clampRatio(value: number): number {
  if (!Number.isFinite(value)) return 0.62;
  return Math.min(0.95, Math.max(0.05, value));
}

function positive(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}
