import {
  KittyImageIds,
  KITTY_MAX_PLACEHOLDER_CELLS,
  calculateCellSize,
  encodeKittyDelete,
  encodeKittyPlacement,
  encodePlaceholderGrid,
  kittyUploadChunks,
} from "./kitty-graphics.js";
import { ImageValidationError, validateImageInput, type PngInfo } from "./png.js";
import { wrapTmuxPassthrough } from "./tmux.js";

export interface ImageInput {
  mimeType: string;
  data: string;
}

export interface CellSize {
  widthPx: number;
  heightPx: number;
}

export interface ImageOptions {
  maxWidthCells: number;
  maxHeightCells?: number;
  cellSize?: CellSize;
  placementId?: number;
}

export interface ImageView {
  readonly imageId: number;
  readonly submitted: boolean;
  render(width: number): readonly string[];
  invalidate(): void;
  delete(): readonly string[];
}

export interface ImageBudget {
  prepare(key: string, input: ImageInput): Promise<void>;
  view(key: string, options: ImageOptions): ImageView;
  release(key: string): void;
  reset(): void;
  dispose(): void;
  setAttachment?(attachment: string): void;
  isolatedIds?(): readonly number[];
  clearIsolated?(ids?: readonly number[]): void;
}

export interface ImageBudgetOptions {
  maxActive?: number;
  maxQueue?: number;
  maxPreparedBytes?: number;
  defaultCellSize?: CellSize;
  startId?: number;
}

interface PrepareJob {
  key: string;
  input: ImageInput;
  epoch: number;
  generation: number;
  canceled: boolean;
  resolve: () => void;
  reject: (error: unknown) => void;
  duplicates: Array<{ resolve: () => void; reject: (error: unknown) => void }>;
}

interface Prepared {
  key: string;
  imageId: number;
  info: PngInfo;
  upload: string;
  bytes: number;
  epoch: number;
  active: boolean;
  submitted: boolean;
  owner: ImageViewImpl | undefined;
}

export class ImageBudgetError extends Error {}

const DEFAULT_CELL: CellSize = { widthPx: 9, heightPx: 18 };
const PROCESS_IDS = new KittyImageIds();

function uploadSequence(chunks: string[]): string {
  return chunks.map(wrapTmuxPassthrough).join("");
}

class ImageViewImpl implements ImageView {
  readonly imageId: number;
  readonly signature: string;
  private readonly prepared: Prepared;
  private readonly options: { maxWidthCells: number; maxHeightCells: number; cellSize: CellSize; placementId: number | undefined };
  private grid: string[] | undefined;
  private gridWidth = -1;
  private deleted = false;
  private rendered = false;
  private retired = false;

  canReuse(signature: string): boolean {
    return !this.retired && !this.deleted && this.signature === signature;
  }

  retire(): void {
    this.retired = true;
  }

  constructor(prepared: Prepared, options: ImageOptions, defaultCell: CellSize, signature: string) {
    this.imageId = prepared.imageId;
    this.signature = signature;
    this.prepared = prepared;
    this.options = {
      maxWidthCells: options.maxWidthCells,
      maxHeightCells: options.maxHeightCells ?? 20,
      cellSize: options.cellSize ?? defaultCell,
      placementId: options.placementId,
    };
  }

  get submitted(): boolean {
    return this.prepared.submitted;
  }

  invalidate(): void {
    this.grid = undefined;
    this.gridWidth = -1;
  }

  private build(width: number): string[] {
    if (this.grid !== undefined && this.gridWidth === width) return this.grid;
    const available = Math.min(KITTY_MAX_PLACEHOLDER_CELLS, this.options.maxWidthCells, Math.max(0, Math.floor(width)));
    if (available < 1) {
      this.grid = [];
      this.gridWidth = width;
      return this.grid;
    }
    const maxRows = Math.min(KITTY_MAX_PLACEHOLDER_CELLS, this.options.maxHeightCells);
    const size = calculateCellSize(this.prepared.info.widthPx, this.prepared.info.heightPx, available, maxRows, this.options.cellSize);
    if (!Number.isFinite(size.columns) || !Number.isFinite(size.rows) || size.columns < 1 || size.rows < 1) {
      this.grid = [];
      this.gridWidth = width;
      return this.grid;
    }
    const placementId = this.options.placementId ?? this.imageId;
    const grid = encodePlaceholderGrid(this.imageId, size.columns, size.rows, placementId);
    const placement = wrapTmuxPassthrough(encodeKittyPlacement(this.imageId, size.columns, size.rows, placementId));
    grid[0] = placement + grid[0];
    this.grid = grid;
    this.gridWidth = width;
    return grid;
  }

  render(width: number): readonly string[] {
    if (this.retired || this.deleted || !this.prepared.active) return [];
    const lines = this.build(width);
    if (lines.length === 0) return lines;
    this.rendered = true;
    if (!this.prepared.submitted) {
      this.prepared.submitted = true;
      this.prepared.owner = this;
      return [this.prepared.upload + lines[0]!, ...lines.slice(1)];
    }
    this.prepared.owner = this;
    return lines;
  }

  delete(): readonly string[] {
    if (this.deleted || !this.rendered || !this.prepared.submitted || this.prepared.owner !== this) return [];
    this.deleted = true;
    this.prepared.submitted = false;
    this.prepared.owner = undefined;
    return [wrapTmuxPassthrough(encodeKittyDelete(this.imageId))];
  }
}

export class ImageBudgetRuntime implements ImageBudget {
  private readonly ids: KittyImageIds;
  private readonly maxActive: number;
  private readonly maxQueue: number;
  private readonly maxPreparedBytes: number;
  private readonly defaultCellSize: CellSize;
  private readonly records = new Map<string, Prepared>();
  private readonly isolated = new Set<number>();
  private readonly generations = new Map<string, number>();
  private attachment: string | undefined;
  private readonly views = new Map<string, ImageViewImpl>();
  private jobs: PrepareJob[] = [];
  private pumping = false;
  private preparedBytes = 0;
  private epoch = 0;
  private disposed = false;

  constructor(options: ImageBudgetOptions = {}) {
    this.ids = options.startId === undefined ? PROCESS_IDS : new KittyImageIds(options.startId);
    this.maxActive = options.maxActive ?? 8;
    this.maxQueue = options.maxQueue ?? 8;
    this.maxPreparedBytes = options.maxPreparedBytes ?? 32 * 1024 * 1024;
    this.defaultCellSize = options.defaultCellSize ?? DEFAULT_CELL;
  }

  private cancelJobs(predicate: (job: PrepareJob) => boolean): void {
    const keep: PrepareJob[] = [];
    for (const job of this.jobs) {
      if (predicate(job)) this.finish(job);
      else keep.push(job);
    }
    this.jobs = keep;
  }

  private finish(job: PrepareJob, error?: unknown): void {
    if (error === undefined) job.resolve();
    else job.reject(error);
    for (const duplicate of job.duplicates) {
      if (error === undefined) duplicate.resolve();
      else duplicate.reject(error);
    }
  }

  private pump(): void {
    if (this.pumping) return;
    this.pumping = true;
    try {
      for (;;) {
        const job = this.jobs.shift();
        if (job === undefined) break;
        if (job.canceled || this.disposed || job.epoch !== this.epoch || (this.generations.get(job.key) ?? 0) !== job.generation) {
          this.finish(job);
          continue;
        }
        try {
          if (this.records.has(job.key)) {
            this.finish(job);
            continue;
          }
          const info = validateImageInput(job.input.mimeType, job.input.data, 64 * 1024 * 1024);
          if (job.epoch !== this.epoch || this.disposed || (this.generations.get(job.key) ?? 0) !== job.generation) {
            this.finish(job);
            continue;
          }
          const imageId = this.ids.allocate();
          const upload = uploadSequence(kittyUploadChunks(job.input.data, imageId));
          const bytes = upload.length;
          if (this.preparedBytes + bytes > this.maxPreparedBytes) throw new ImageBudgetError("prepared image cache exceeds 32 MiB");
          this.records.set(job.key, { key: job.key, imageId, info, upload, bytes, epoch: job.epoch, active: true, submitted: false, owner: undefined });
          this.preparedBytes += bytes;
          this.finish(job);
        } catch (error) {
          this.finish(job, error);
        }
      }
    } finally {
      this.pumping = false;
    }
  }

  async prepare(key: string, input: ImageInput): Promise<void> {
    if (this.disposed) throw new ImageBudgetError("image budget disposed");
    if (this.records.has(key)) return;
    const pending = this.jobs.find((job) => job.key === key);
    if (pending) {
      await new Promise<void>((resolve, reject) => pending.duplicates.push({ resolve, reject }));
      return;
    }
    if (this.isolated.size >= 32) throw new ImageBudgetError("isolated cleanup budget full");
    if (this.records.size + this.jobs.length >= this.maxActive) throw new ImageBudgetError("image budget exhausted");
    if (this.jobs.length >= this.maxQueue) throw new ImageBudgetError("image prepare queue full");
    const epoch = this.epoch;
    const generation = this.generations.get(key) ?? 0;
    await new Promise<void>((resolve, reject) => {
      this.jobs.push({ key, input, epoch, generation, canceled: false, resolve, reject, duplicates: [] });
      queueMicrotask(() => this.pump());
    });
  }

  view(key: string, options: ImageOptions): ImageView {
    const prepared = this.records.get(key);
    if (!prepared || !prepared.active) throw new ImageBudgetError(`image not prepared: ${key}`);
    const signature = JSON.stringify(options);
    const existing = this.views.get(key);
    if (existing?.canReuse(signature)) return existing;
    existing?.retire();
    const view = new ImageViewImpl(prepared, options, this.defaultCellSize, signature);
    this.views.set(key, view);
    return view;
  }

  release(key: string): void {
    this.generations.set(key, (this.generations.get(key) ?? 0) + 1);
    this.cancelJobs((job) => job.key === key);
    const prepared = this.records.get(key);
    if (!prepared) return;
    prepared.active = false;
    this.preparedBytes -= prepared.bytes;
    this.records.delete(key);
    this.views.delete(key);
  }

  setAttachment(attachment: string): void {
    if (this.attachment === attachment) return;
    const submitted = [...this.records.values()].filter((prepared) => prepared.submitted);
    if (this.isolated.size + submitted.length > 32) throw new ImageBudgetError("isolated cleanup budget full");
    this.cancelJobs(() => true);
    this.attachment = attachment;
    for (const [key, prepared] of this.records) {
      prepared.active = false;
      this.preparedBytes -= prepared.bytes;
      this.records.delete(key);
      this.views.delete(key);
      if (prepared.submitted) this.isolated.add(prepared.imageId);
    }
    this.epoch += 1;
  }

  isolatedIds(): readonly number[] {
    return [...this.isolated];
  }

  clearIsolated(ids?: readonly number[]): void {
    if (ids === undefined) this.isolated.clear();
    else for (const id of ids) this.isolated.delete(id);
  }

  reset(): void {
    this.epoch += 1;
    for (const prepared of this.records.values()) prepared.active = false;
    this.isolated.clear();
    this.records.clear();
    this.views.clear();
    this.preparedBytes = 0;
    this.cancelJobs(() => true);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.reset();
  }
}

export function createImageBudget(options?: ImageBudgetOptions): ImageBudgetRuntime {
  return new ImageBudgetRuntime(options);
}

export { ImageValidationError };
