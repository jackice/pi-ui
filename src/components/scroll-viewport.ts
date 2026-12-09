import { normalizeWidth, pad, truncate } from "../core/ansi.js";
import type { Renderable } from "../core/layout.js";

export interface ViewportProps {
  /** 已安全处理、按正文宽度换行的视觉行。 */
  rows: readonly string[];
  /** 消费方持有的起始偏移；越界会被 clamp。 */
  offset: number;
  /** 可见高度预算；0 返回空。 */
  height: number;
  /** true 时定位到尾部；关闭 follow 时消费方传入自己的 offset。 */
  followEnd?: boolean;
}

export interface ViewportLayout {
  readonly rows: readonly string[];
  readonly offset: number;
  readonly maxOffset: number;
  readonly hiddenBefore: boolean;
  readonly hiddenAfter: boolean;
}

const EMPTY_LAYOUT: ViewportLayout = {
  rows: [],
  offset: 0,
  maxOffset: 0,
  hiddenBefore: false,
  hiddenAfter: false,
};

export function layoutViewport(props: ViewportProps): ViewportLayout {
  const height = positive(props.height);
  if (height === 0) return EMPTY_LAYOUT;
  const maxOffset = Math.max(0, props.rows.length - height);
  const offset = props.followEnd === true ? maxOffset : clampOffset(props.offset, maxOffset);
  return {
    rows: props.rows.slice(offset, offset + height),
    offset,
    maxOffset,
    hiddenBefore: offset > 0,
    hiddenAfter: offset < maxOffset,
  };
}

export function clampOffset(offset: number, maxOffset: number): number {
  if (!Number.isFinite(offset) || offset <= 0) return 0;
  const limit = Math.max(0, Math.floor(maxOffset));
  return Math.min(limit, Math.floor(offset));
}

/** 按页移动偏移；direction=1 向下。 */
export function pageOffset(offset: number, height: number, direction: 1 | -1, maxOffset: number): number {
  const page = Math.max(1, positive(height));
  return clampOffset(clampOffset(offset, maxOffset) + direction * page, maxOffset);
}

export class ScrollViewport implements Renderable {
  private props: ViewportProps;
  private revision = 0;
  private cache: { width: number; revision: number; lines: readonly string[] } | undefined;

  constructor(props: ViewportProps) {
    this.props = props;
  }

  setProps(props: Partial<ViewportProps>): void {
    this.props = { ...this.props, ...props };
    this.invalidate();
  }

  invalidate(): void {
    this.revision++;
    this.cache = undefined;
  }

  layout(): ViewportLayout {
    return layoutViewport(this.props);
  }

  render(width: number): readonly string[] {
    const limit = normalizeWidth(width);
    if (limit === 0) return [];
    if (this.cache && this.cache.width === limit && this.cache.revision === this.revision) {
      return this.cache.lines;
    }
    const lines = this.rows(this.layout(), limit);
    this.cache = { width: limit, revision: this.revision, lines };
    return lines;
  }

  private rows(layout: ViewportLayout, width: number): readonly string[] {
    const height = positive(this.props.height);
    const lines: string[] = [];
    for (let index = 0; index < height; index += 1) {
      lines.push(pad(truncate(layout.rows[index] ?? "", width), width));
    }
    return lines;
  }
}

function positive(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}
