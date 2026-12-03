export interface ViewportInput {
  /** 已安全处理、按正文宽度换行的候选尾部视觉行。 */
  readonly rows: readonly string[];
  /** 视图容量，包含可选的摘要行。 */
  readonly capacity: number;
  /** 同宽、同 epoch 上一帧已提交的高度。 */
  readonly previousHeight: number;
  /** 候选尾部之前是否已省略内容。 */
  readonly omittedBefore: boolean;
  /** 已按可用宽度裁切的单行摘要；仅在有省略或安全限制时由调用方提供。 */
  readonly summary?: string;
}

export interface ViewportLayout {
  readonly rows: readonly string[];
  readonly height: number;
  readonly hidden: boolean;
}

/** 每次 render 读取同宽已提交状态；预渲染不提交。 */
export interface ViewportSource {
  previousHeight(width: number): number;
  /** 同宽、同 epoch 已扩展的最小 gutter 位数。 */
  previousDigits?(width: number): number;
}

const DEFAULT_SUMMARY = "… earlier content hidden";

/**
 * 纯尾部视口：渐进增长、单调不减，达到容量后固定。
 * 摘要行计入容量；填充行位于尾部正文之前，保证最新内容靠下。
 */
export function layoutTailViewport(input: ViewportInput): ViewportLayout {
  const capacity = positiveInteger(input.capacity);
  const previousHeight = clampHeight(input.previousHeight, capacity);
  const rows = input.rows;
  const hidden = input.omittedBefore || input.summary !== undefined || rows.length > capacity;
  const summaryRows = hidden && capacity >= 2 ? 1 : 0;
  const bodyCapacity = capacity - summaryRows;
  const visible = bodyCapacity >= 1 ? rows.slice(Math.max(0, rows.length - bodyCapacity)) : [];
  const needed = visible.length + summaryRows;
  const target = Math.min(capacity, Math.max(previousHeight, needed));
  const padding = Math.max(0, target - needed);
  const output: string[] = [];
  if (summaryRows === 1) output.push(input.summary ?? DEFAULT_SUMMARY);
  for (let index = 0; index < padding; index++) output.push("");
  output.push(...visible);
  return { rows: output, height: output.length, hidden };
}

function positiveInteger(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.floor(value));
}

function clampHeight(value: number, capacity: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(capacity, Math.floor(value));
}
