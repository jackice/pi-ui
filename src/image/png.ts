import { inflateSync } from "node:zlib";

export const MAX_PNG_BYTES = 8 * 1024 * 1024;
export const MAX_PIXELS = 16_000_000;
export const MAX_DIMENSION = 4096;
const MAX_BASE64_LENGTH = Math.ceil(MAX_PNG_BYTES / 3) * 4;

export interface PngInfo {
  widthPx: number;
  heightPx: number;
  compressedBytes: number;
  pixelBytes: number;
}

export class ImageValidationError extends Error {}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let value = n;
    for (let k = 0; k < 8; k++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[n] = value >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 0xff]!;
  return (crc ^ 0xffffffff) >>> 0;
}

function decodeBase64(data: string): Buffer {
  if (data.length === 0 || data.length > MAX_BASE64_LENGTH || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) {
    throw new ImageValidationError("invalid base64 image data");
  }
  const buffer = Buffer.from(data, "base64");
  if (buffer.toString("base64") !== data) throw new ImageValidationError("non-canonical base64 image data");
  return buffer;
}

function channels(colorType: number): number {
  switch (colorType) {
    case 0: return 1;
    case 2: return 3;
    case 3: return 1;
    case 4: return 2;
    case 6: return 4;
    default: throw new ImageValidationError(`unsupported PNG color type ${colorType}`);
  }
}

export function validatePng(base64: string, maxDecodedBytes = 64 * 1024 * 1024): PngInfo {
  const buffer = decodeBase64(base64);
  if (buffer.length > MAX_PNG_BYTES) throw new ImageValidationError("PNG exceeds 8 MiB");
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buffer.subarray(0, 8).equals(signature)) throw new ImageValidationError("invalid PNG signature");
  let offset = 8;
  let widthPx = 0;
  let heightPx = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let sawHeader = false;
  let sawEnd = false;
  let sawPalette = false;
  let sawData = false;
  const idat: Buffer[] = [];
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    if (offset + 12 + length > buffer.length) throw new ImageValidationError("truncated PNG chunk");
    const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
    const payload = buffer.subarray(offset + 8, offset + 8 + length);
    const expectedCrc = buffer.readUInt32BE(offset + 8 + length);
    if (crc32(buffer.subarray(offset + 4, offset + 8 + length)) !== expectedCrc) throw new ImageValidationError(`PNG CRC mismatch in ${type}`);
    if (!sawHeader && type !== "IHDR") throw new ImageValidationError("PNG must start with IHDR");
    if (type === "IHDR") {
      if (length !== 13 || sawHeader) throw new ImageValidationError("invalid IHDR");
      widthPx = payload.readUInt32BE(0);
      heightPx = payload.readUInt32BE(4);
      bitDepth = payload[8]!;
      colorType = payload[9]!;
      if (payload[10] !== 0 || payload[11] !== 0) throw new ImageValidationError("unsupported PNG compression/filter method");
      interlace = payload[12]!;
      sawHeader = true;
    } else if (type === "PLTE") {
      if (sawData) throw new ImageValidationError("PLTE after IDAT");
      sawPalette = true;
    } else if (type === "IDAT") {
      sawData = true;
      idat.push(payload);
    } else if (type === "IEND") {
      if (length !== 0) throw new ImageValidationError("IEND must be empty");
      if (offset + 12 + length !== buffer.length) throw new ImageValidationError("trailing PNG data");
      sawEnd = true;
      break;
    }
    offset += 12 + length;
  }
  if (!sawHeader || !sawEnd || idat.length === 0) throw new ImageValidationError("incomplete PNG");
  if (bitDepth !== 8 || interlace !== 0) throw new ImageValidationError("unsupported PNG layout");
  if (colorType === 3 && !sawPalette) throw new ImageValidationError("palette PNG has no PLTE");
  if (widthPx < 1 || heightPx < 1 || widthPx > MAX_DIMENSION || heightPx > MAX_DIMENSION) throw new ImageValidationError("PNG dimension exceeds 4096");
  if (widthPx * heightPx > MAX_PIXELS) throw new ImageValidationError("PNG exceeds 16 megapixels");
  const compressed = Buffer.concat(idat);
  if (compressed.length > MAX_PNG_BYTES) throw new ImageValidationError("PNG IDAT exceeds 8 MiB");
  const stride = 1 + widthPx * channels(colorType);
  const expected = heightPx * stride;
  if (expected > maxDecodedBytes) throw new ImageValidationError("PNG decoded size exceeds limit");
  let inflated: Buffer;
  try {
    inflated = inflateSync(compressed, { maxOutputLength: expected });
  } catch {
    throw new ImageValidationError("PNG decompression failed or exceeded bounds");
  }
  if (inflated.length !== expected) throw new ImageValidationError("PNG decompressed size mismatch");
  for (let row = 0; row < heightPx; row++) {
    if (inflated[row * stride]! > 4) throw new ImageValidationError("invalid PNG filter type");
  }
  return { widthPx, heightPx, compressedBytes: buffer.length, pixelBytes: inflated.length };
}

export function validateImageInput(mimeType: string, data: string, maxDecodedBytes?: number): PngInfo {
  if (mimeType !== "image/png") throw new ImageValidationError(`unsupported image MIME ${mimeType}`);
  return validatePng(data, maxDecodedBytes);
}
