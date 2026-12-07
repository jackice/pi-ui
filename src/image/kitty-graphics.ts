import { ROW_COLUMN_DIACRITICS } from "./diacritics.js";

export const KITTY_PLACEHOLDER = "\u{10eeee}";
export const KITTY_CHUNK_SIZE = 4096;
export const KITTY_MAX_PLACEHOLDER_CELLS = ROW_COLUMN_DIACRITICS.length;

function diacritic(index: number): string {
  const codePoint = ROW_COLUMN_DIACRITICS[index];
  if (codePoint === undefined) throw new RangeError(`placeholder index ${index} exceeds 297`);
  return String.fromCodePoint(codePoint);
}

function color(id: number): string {
  return `\x1b[38;2;${(id >> 16) & 0xff};${(id >> 8) & 0xff};${id & 0xff}m`;
}

export function kittyUploadChunks(base64: string, imageId: number): string[] {
  if (base64.length === 0) throw new Error("empty image payload");
  if (base64.length <= KITTY_CHUNK_SIZE) {
    return [`\x1b_Ga=t,f=100,q=2,i=${imageId};${base64}\x1b\\`];
  }
  const chunks: string[] = [];
  for (let offset = 0; offset < base64.length; offset += KITTY_CHUNK_SIZE) {
    const chunk = base64.slice(offset, offset + KITTY_CHUNK_SIZE);
    const last = offset + KITTY_CHUNK_SIZE >= base64.length;
    if (offset === 0) chunks.push(`\x1b_Ga=t,f=100,q=2,i=${imageId},m=1;${chunk}\x1b\\`);
    else if (last) chunks.push(`\x1b_Gm=0,q=2;${chunk}\x1b\\`);
    else chunks.push(`\x1b_Gm=1,q=2;${chunk}\x1b\\`);
  }
  return chunks;
}

export function encodeKittyUpload(base64: string, imageId: number): string {
  return kittyUploadChunks(base64, imageId).join("");
}

export function encodeKittyPlacement(imageId: number, columns: number, rows: number, placementId?: number): string {
  if (columns < 1 || rows < 1 || columns > KITTY_MAX_PLACEHOLDER_CELLS || rows > KITTY_MAX_PLACEHOLDER_CELLS) {
    throw new RangeError("Kitty placement exceeds 297 cells");
  }
  const params = ["a=p", "U=1", "q=2", `i=${imageId}`];
  if (placementId !== undefined) params.push(`p=${placementId}`);
  params.push(`c=${columns}`, `r=${rows}`);
  return `\x1b_G${params.join(",")}\x1b\\`;
}

export function encodeKittyDelete(imageId: number): string {
  return `\x1b_Ga=d,d=I,i=${imageId},q=2\x1b\\`;
}

export function encodePlaceholderGrid(imageId: number, columns: number, rows: number, placementId?: number): string[] {
  if (columns < 1 || rows < 1 || columns > KITTY_MAX_PLACEHOLDER_CELLS || rows > KITTY_MAX_PLACEHOLDER_CELLS) {
    throw new RangeError("Kitty placeholder grid exceeds 297 cells");
  }
  const foreground = color(imageId);
  const underline = placementId === undefined
    ? ""
    : `\x1b[58:2::${(placementId >> 16) & 0xff}:${(placementId >> 8) & 0xff}:${placementId & 0xff}m`;
  const lines: string[] = [];
  for (let row = 0; row < rows; row++) {
    let line = foreground + underline;
    for (let column = 0; column < columns; column++) {
      line += KITTY_PLACEHOLDER + diacritic(row) + diacritic(column);
    }
    lines.push(line + "\x1b[39;59m");
  }
  return lines;
}

/** Stable random-start, monotonically increasing Kitty image IDs shared by one process. */
export class KittyImageIds {
  private next: number;

  constructor(start?: number) {
    const initial = (start ?? Math.floor(Math.random() * 0xffffff) + 1) & 0xffffff;
    this.next = initial === 0 ? 1 : initial;
  }

  allocate(): number {
    const id = this.next;
    this.next = this.next >= 0xffffff ? 1 : this.next + 1;
    return id;
  }
}

export function calculateCellSize(widthPx: number, heightPx: number, maxColumns: number, maxRows: number, cell: { widthPx: number; heightPx: number }): { columns: number; rows: number } {
  const maxWidth = Math.max(1, Math.floor(maxColumns));
  const maxHeight = Math.max(1, Math.floor(maxRows));
  const widthScale = (maxWidth * cell.widthPx) / Math.max(1, widthPx);
  const heightScale = (maxHeight * cell.heightPx) / Math.max(1, heightPx);
  const scale = Math.min(1, widthScale, heightScale);
  return {
    columns: Math.max(1, Math.min(maxWidth, Math.ceil((widthPx * scale) / cell.widthPx))),
    rows: Math.max(1, Math.min(maxHeight, Math.ceil((heightPx * scale) / cell.heightPx))),
  };
}
