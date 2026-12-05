import { displayWidth, normalizeWidth, pad, truncate } from "./ansi.js";

export interface Renderable {
  render(width: number): readonly string[];
  invalidate?(): void;
}

export type BorderStyle = "none" | "rounded" | "square";

export interface BorderChars {
  topLeft: string;
  topRight: string;
  bottomLeft: string;
  bottomRight: string;
  horizontal: string;
  vertical: string;
}

export const BORDERS: Readonly<Record<Exclude<BorderStyle, "none">, BorderChars>> = {
  rounded: {
    topLeft: "╭",
    topRight: "╮",
    bottomLeft: "╰",
    bottomRight: "╯",
    horizontal: "─",
    vertical: "│",
  },
  square: {
    topLeft: "┌",
    topRight: "┐",
    bottomLeft: "└",
    bottomRight: "┘",
    horizontal: "─",
    vertical: "│",
  },
};

export { normalizeWidth };

export const RENDER_WIDTH_CAP = 65_535;

export interface HorizontalGeometry {
  readonly outerWidth: number;
  readonly left: number;
  readonly right: number;
  readonly innerWidth: number;
}

const ZERO_GEOMETRY: HorizontalGeometry = { outerWidth: 0, left: 0, right: 0, innerWidth: 0 };

export function resolveHorizontalGeometry(width: number, inset: number): HorizontalGeometry {
  if (!Number.isFinite(width) || width <= 0) return ZERO_GEOMETRY;
  const outerWidth = Math.floor(width);
  if (outerWidth === 0 || outerWidth > Number.MAX_SAFE_INTEGER) return ZERO_GEOMETRY;
  const left = Math.min(normalizeWidth(inset), Math.floor((outerWidth - 1) / 2));
  return { outerWidth, left, right: outerWidth - left - 1, innerWidth: outerWidth - 2 * left };
}

interface InsetCache {
  readonly width: number;
  readonly horizontal: number;
  readonly lines: readonly string[];
  readonly rows: readonly string[];
}

export class Inset implements Renderable {
  private child: Renderable;
  private horizontal: number;
  private cache: InsetCache | undefined;

  constructor(child: Renderable, horizontal: number) {
    this.child = child;
    this.horizontal = normalizeWidth(horizontal);
  }

  setHorizontal(horizontal: number): void {
    const next = normalizeWidth(horizontal);
    if (next === this.horizontal) return;
    this.horizontal = next;
    this.cache = undefined;
  }

  invalidate(): void {
    this.cache = undefined;
    this.child.invalidate?.();
  }

  render(width: number): readonly string[] {
    const geometry = resolveHorizontalGeometry(width, this.horizontal);
    if (geometry.outerWidth === 0 || geometry.outerWidth > RENDER_WIDTH_CAP) return [];
    const lines = this.child.render(geometry.innerWidth);
    const cached = this.cache;
    if (cached !== undefined && cached.width === geometry.outerWidth
      && cached.horizontal === geometry.left && cached.lines === lines) return cached.rows;
    if (lines.length === 0) {
      this.cache = { width: geometry.outerWidth, horizontal: geometry.left, lines, rows: [] };
      return [];
    }
    const padding = " ".repeat(geometry.left);
    const rows = lines.map((line) => padding + fitLine(line, geometry.innerWidth) + padding);
    this.cache = { width: geometry.outerWidth, horizontal: geometry.left, lines, rows };
    return rows;
  }
}


export function rule(width: number, char = "─"): string {
  const limit = normalizeWidth(width);
  return char.repeat(limit);
}

export function joinSides(left: string, right: string, width: number, minGap = 1): string {
  const limit = normalizeWidth(width);
  if (limit === 0) return "";

  const rightWidth = displayWidth(right);
  if (rightWidth >= limit) return truncate(right, limit);

  const availableLeft = limit - rightWidth;
  if (availableLeft <= minGap) {
    return " ".repeat(availableLeft) + right;
  }

  const leftBudget = availableLeft - minGap;
  const leftText = truncate(left, leftBudget);
  const gap = limit - displayWidth(leftText) - rightWidth;
  return leftText + " ".repeat(Math.max(0, gap)) + right;
}

export function fitLine(text: string, width: number): string {
  return pad(truncate(text, width), width);
}

export function renderChildLines(children: readonly Renderable[], width: number): string[] {
  const lines: string[] = [];
  const limit = normalizeWidth(width);
  if (limit === 0) return lines;

  for (const child of children) {
    for (const line of child.render(limit)) {
      lines.push(truncate(line, limit));
    }
  }
  return lines;
}
