import { describe, expect, it } from "vitest";
import {
  KITTY_PLACEHOLDER,
  calculateCellSize,
  encodeKittyDelete,
  encodeKittyPlacement,
  encodeKittyUpload,
  encodePlaceholderGrid,
  kittyUploadChunks,
  wrapTmuxPassthrough,
} from "../../src/image/index.ts";

const payload = "A".repeat(9000);

describe("Kitty protocol", () => {
  it("wraps tmux DCS and escapes ESC", () => {
    expect(wrapTmuxPassthrough("\x1b_Gx\x1b\\")).toBe("\x1bPtmux;\x1b\x1b_Gx\x1b\x1b\\\x1b\\");
  });

  it("chunks at 4096 characters with continuation flags", () => {
    const chunks = kittyUploadChunks(payload, 66051);
    expect(chunks).toHaveLength(3);
    expect(chunks[0]).toContain("a=t,f=100,q=2,i=66051,m=1;");
    expect(chunks[1]).toContain("m=1,q=2;");
    expect(chunks[2]).toContain("m=0,q=2;");
    expect(chunks[0]!.length).toBeLessThanOrEqual(4096 + 64);
    expect(chunks[0]).toContain(payload.slice(0, 4096));
    expect(encodeKittyUpload(payload, 66051)).toBe(chunks.join(""));
  });

  it("does not mark a single chunk as continuation", () => {
    const [chunk] = kittyUploadChunks("AAAA", 7);
    expect(chunk).toContain("a=t,f=100,q=2,i=7;");
    expect(chunk).not.toContain("m=");
  });

  it("encodes virtual placement and directed delete", () => {
    expect(encodeKittyPlacement(66051, 40, 20)).toBe("\x1b_Ga=p,U=1,q=2,i=66051,c=40,r=20\x1b\\");
    expect(encodeKittyDelete(66051)).toBe("\x1b_Ga=d,d=I,i=66051,q=2\x1b\\");
  });

  it("builds placeholder grid with row/column diacritics and reset", () => {
    const lines = encodePlaceholderGrid(66051, 2, 2);
    expect(lines).toHaveLength(2);
    expect(lines[0]!.startsWith("\x1b[38;2;1;2;3m")).toBe(true);
    expect(lines[0]!.split(KITTY_PLACEHOLDER)).toHaveLength(3);
    expect(lines[0]!.endsWith("\x1b[39;59m")).toBe(true);
    expect(lines[0]).not.toBe(lines[1]);
  });

  it("rejects grids beyond 297 cells", () => {
    expect(() => encodePlaceholderGrid(1, 298, 1)).toThrow();
    expect(() => encodeKittyPlacement(1, 1, 298)).toThrow();
  });

  it("fits image dimensions to the cell box", () => {
    expect(calculateCellSize(160, 160, 60, 20, { widthPx: 9, heightPx: 18 })).toEqual({ columns: 40, rows: 20 });
  });
});

describe("placeholder golden details", () => {
  it("uses the first row/column diacritics exactly", () => {
    const [line] = encodePlaceholderGrid(66051, 1, 1);
    expect(line).toContain("\u{10eeee}\u0305\u0305");
    expect(line).toContain("\x1b[38;2;1;2;3m");
  });
});
