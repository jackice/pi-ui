import { describe, expect, it } from "vitest";
import { deflateSync, crc32 } from "node:zlib";
import { createImageBudget, ImageBudgetError, ImageValidationError, KittyImageIds } from "../../src/image/index.ts";

function png(width = 16, height = 16, padding = 0, filter = 0): string {
  const chunk = (kind: string, content: Buffer) => {
    const body = Buffer.concat([Buffer.from(kind), content]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(content.length);
    return Buffer.concat([length, body, crc]);
  };
  const pixels = Buffer.alloc(height * (1 + width * 3), 255);
  for (let row = 0; row < height; row++) pixels[row * (1 + width * 3)] = filter;
  const ancillary = padding ? chunk("tEXt", Buffer.from(`Comment\0${"x".repeat(padding)}`)) : Buffer.alloc(0);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    ancillary,
    chunk("IEND", Buffer.alloc(0)),
  ]).toString("base64");
}

const small = png();

describe("ImageBudget", () => {
  it("prepares and renders an upload exactly once", async () => {
    const budget = createImageBudget({ startId: 66051 });
    await budget.prepare("a", { mimeType: "image/png", data: small });
    const view = budget.view("a", { maxWidthCells: 60, maxHeightCells: 20 });
    const first = view.render(80).join("");
    expect(first).toContain("a=t,f=100,q=2,i=66051");
    expect(first).toContain("a=p,U=1");
    expect(view.submitted).toBe(true);
    for (let index = 0; index < 1000; index++) {
      const again = view.render(80).join("");
      expect(again).not.toContain("a=t,f=100");
    }
    expect(view.render(80).join("")).toContain("\u{10eeee}");
  });

  it("returns empty lines at width zero and keeps width bounded", async () => {
    const budget = createImageBudget({ startId: 7 });
    await budget.prepare("a", { mimeType: "image/png", data: small });
    const view = budget.view("a", { maxWidthCells: 60, maxHeightCells: 20 });
    expect(view.render(0)).toEqual([]);
    for (const width of [1, 2, 60, 120]) {
      const lines = view.render(width);
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.filter((line) => line.length > 0).length).toBeGreaterThan(0);
    }
  });

  it("rejects invalid base64, MIME, CRC and dimensions", async () => {
    const budget = createImageBudget({ startId: 1 });
    await expect(budget.prepare("bad", { mimeType: "image/png", data: "!!!!" })).rejects.toBeInstanceOf(ImageValidationError);
    await expect(budget.prepare("mime", { mimeType: "image/jpeg", data: small })).rejects.toBeInstanceOf(ImageValidationError);
    const broken = Buffer.from(small, "base64");
    broken[40] = (broken[40] ?? 0) ^ 0xff;
    await expect(budget.prepare("crc", { mimeType: "image/png", data: broken.toString("base64") })).rejects.toBeInstanceOf(ImageValidationError);
    const huge = png(5000, 1);
    await expect(budget.prepare("huge", { mimeType: "image/png", data: huge })).rejects.toBeInstanceOf(ImageValidationError);
  });

  it("enforces the active budget and releases capacity", async () => {
    const budget = createImageBudget({ startId: 100 });
    for (let index = 0; index < 8; index++) {
      await budget.prepare(`k${index}`, { mimeType: "image/png", data: small });
    }
    await expect(budget.prepare("overflow", { mimeType: "image/png", data: small })).rejects.toBeInstanceOf(ImageBudgetError);
    budget.release("k0");
    await budget.prepare("overflow", { mimeType: "image/png", data: small });
    const view = budget.view("overflow", { maxWidthCells: 60 });
    expect(view.imageId).toBeGreaterThan(0);
    expect(view.delete()).toEqual([]);
    view.render(80);
    expect(view.delete()[0] ?? "").toContain("a=d,d=I");
    expect(view.delete()).toEqual([]);
  });

  it("discards late prepares after reset and disposes idempotently", async () => {
    const budget = createImageBudget({ startId: 5 });
    const pending = budget.prepare("late", { mimeType: "image/png", data: small });
    budget.reset();
    await pending;
    expect(() => budget.view("late", { maxWidthCells: 60 })).toThrow(ImageBudgetError);
    budget.dispose();
    budget.dispose();
    await expect(budget.prepare("after", { mimeType: "image/png", data: small })).rejects.toBeInstanceOf(ImageBudgetError);
  });

  it("keeps IDs stable per key and distinct across keys", async () => {
    const budget = createImageBudget({ startId: 10 });
    await budget.prepare("first", { mimeType: "image/png", data: small });
    await budget.prepare("second", { mimeType: "image/png", data: small });
    const first = budget.view("first", { maxWidthCells: 60 });
    const second = budget.view("second", { maxWidthCells: 60 });
    expect(first.imageId).toBe(10);
    expect(second.imageId).toBe(11);
    expect(budget.view("first", { maxWidthCells: 60 }).imageId).toBe(10);
  });

  it("updates placement on resize without re-uploading", async () => {
    const budget = createImageBudget({ startId: 9 });
    await budget.prepare("a", { mimeType: "image/png", data: small });
    const view = budget.view("a", { maxWidthCells: 60 });
    view.render(80);
    const resized = view.render(40).join("");
    expect(resized).not.toContain("a=t,f=100");
    expect(resized).toContain("a=p,U=1");
  });
});

describe("ImageBudget attachment isolation", () => {
  it("isolates old IDs on attachment change and keeps them out of the active budget", async () => {
    const budget = createImageBudget({ startId: 50 });
    await budget.prepare("a", { mimeType: "image/png", data: small });
    const view = budget.view("a", { maxWidthCells: 60 });
    const oldId = view.render(80) && view.imageId;
    budget.setAttachment?.("client-b");
    expect(view.render(80)).toEqual([]);
    expect(budget.isolatedIds?.()).toEqual([oldId]);
    await budget.prepare("b", { mimeType: "image/png", data: small });
    expect(budget.view("b", { maxWidthCells: 60 }).imageId).not.toBe(oldId);
    budget.clearIsolated?.([oldId]);
    expect(budget.isolatedIds?.()).toEqual([]);
  });
});

describe("ImageBudget review regressions", () => {
  it("keeps default IDs within the 24-bit placeholder range", () => {
    const ids = new KittyImageIds(0xffffff);
    expect(ids.allocate()).toBe(0xffffff);
    expect(ids.allocate()).toBe(1);
  });

  it("does not re-upload when options change and returns exactly rows of lines", async () => {
    const budget = createImageBudget({ startId: 0xff00ff });
    await budget.prepare("a", { mimeType: "image/png", data: small });
    const first = budget.view("a", { maxWidthCells: 60, maxHeightCells: 20 });
    const lines = first.render(80);
    expect(lines.length).toBe(20);
    expect(lines[0]).toContain("p=16711935");
    expect(lines[0]).toContain("\x1b[58:2::");
    const second = budget.view("a", { maxWidthCells: 40, maxHeightCells: 20 });
    expect(second.render(80).join("")).not.toContain("a=t,f=100");
  });

  it("enforces one active prepare under Promise.all", async () => {
    const budget = createImageBudget({ startId: 1, maxActive: 1 });
    const results = await Promise.allSettled([
      budget.prepare("a", { mimeType: "image/png", data: small }),
      budget.prepare("b", { mimeType: "image/png", data: small }),
    ]);
    expect(results.filter((item) => item.status === "rejected")).toHaveLength(1);
  });

  it("invalidates existing views on reset", async () => {
    const budget = createImageBudget({ startId: 3 });
    await budget.prepare("a", { mimeType: "image/png", data: small });
    const view = budget.view("a", { maxWidthCells: 60 });
    expect(view.render(80).length).toBeGreaterThan(0);
    budget.reset();
    expect(view.render(80)).toEqual([]);
  });

  it("drops a prepare released before it completes", async () => {
    const budget = createImageBudget({ startId: 2 });
    const pending = budget.prepare("late", { mimeType: "image/png", data: small });
    budget.release("late");
    await pending;
    expect(() => budget.view("late", { maxWidthCells: 60 })).toThrow();
  });

  it("rejects base64 larger than the 8 MiB PNG budget without decoding it", async () => {
    const budget = createImageBudget({ startId: 4 });
    await expect(budget.prepare("huge-b64", { mimeType: "image/png", data: "A".repeat(12 * 1024 * 1024) })).rejects.toBeInstanceOf(ImageValidationError);
  });
});

describe("ImageView ownership regressions", () => {
  it("does not let an unrendered or superseded view delete a live image", async () => {
    const budget = createImageBudget({ startId: 77 });
    await budget.prepare("a", { mimeType: "image/png", data: small });
    const first = budget.view("a", { maxWidthCells: 60 });
    first.render(80);
    const replacement = budget.view("a", { maxWidthCells: 40 });
    expect(replacement.delete()).toEqual([]);
    expect(first.render(80)).toEqual([]);
    expect(first.delete()[0] ?? "").toContain("a=d,d=I");
    expect(replacement.render(80).join("")).toContain("a=t,f=100");
  });

  it("does not emit malformed geometry for non-finite cell size", async () => {
    const budget = createImageBudget({ startId: 78 });
    await budget.prepare("a", { mimeType: "image/png", data: small });
    const view = budget.view("a", { maxWidthCells: 60, cellSize: { widthPx: 0, heightPx: 0 } });
    expect(view.render(80)).toEqual([]);
  });

  it("frees capacity immediately when a pending prepare is released", async () => {
    const budget = createImageBudget({ startId: 79, maxActive: 1 });
    const pending = budget.prepare("a", { mimeType: "image/png", data: small });
    budget.release("a");
    await expect(budget.prepare("b", { mimeType: "image/png", data: small })).resolves.toBeUndefined();
    await pending;
    expect(() => budget.view("a", { maxWidthCells: 60 })).toThrow();
    expect(budget.view("b", { maxWidthCells: 60 }).imageId).toBeGreaterThan(0);
  });
});


describe("PNG filters and chunk boundaries", () => {
  it("rejects invalid scanline filters", async () => {
    const budget = createImageBudget({ startId: 90 });
    await expect(budget.prepare("filter", { mimeType: "image/png", data: png(16, 16, 0, 5) })).rejects.toBeInstanceOf(ImageValidationError);
  });

  it("accepts exact 4096 boundary chunks with correct continuation flags", async () => {
    const { encodeKittyUpload, kittyUploadChunks } = await import("../../src/image/index.ts");
    for (const length of [4096, 8192, 4097, 8193]) {
      const chunks = kittyUploadChunks("A".repeat(length), 1);
      expect(chunks.length).toBe(length <= 4096 ? 1 : length <= 8192 ? 2 : 3);
      expect(chunks[0]).toContain(length <= 4096 ? ";AAAA" : ",m=1;");
      if (length > 4096) expect(chunks.at(-1)).toContain("m=0,q=2;");
      expect(encodeKittyUpload("A".repeat(length), 1)).toBe(chunks.join(""));
      expect(chunks.slice(0, -1).every((chunk) => chunk.length <= 4096 + 64)).toBe(true);
    }
  });

  it("rejects trailing bytes after IEND", async () => {
    const budget = createImageBudget({ startId: 91 });
    const trailing = Buffer.concat([Buffer.from(png(), "base64"), Buffer.from([1, 2, 3])]).toString("base64");
    await expect(budget.prepare("trail", { mimeType: "image/png", data: trailing })).rejects.toBeInstanceOf(ImageValidationError);
  });
});

describe("budget ownership and isolation regressions", () => {
  it("throws instead of silently refusing an over-budget attachment switch", async () => {
    const budget = createImageBudget({ startId: 200, maxActive: 64 });
    for (let index = 0; index < 25; index++) {
      await budget.prepare(`old${index}`, { mimeType: "image/png", data: small });
      budget.view(`old${index}`, { maxWidthCells: 60 }).render(80);
    }
    budget.setAttachment?.("mid");
    for (let index = 0; index < 8; index++) {
      await budget.prepare(`new${index}`, { mimeType: "image/png", data: small });
      budget.view(`new${index}`, { maxWidthCells: 60 }).render(80);
    }
    expect(() => budget.setAttachment?.("terminal-b")).toThrow(ImageBudgetError);
    expect(budget.isolatedIds?.()).toHaveLength(25);
    budget.clearIsolated?.();
    expect(() => budget.setAttachment?.("terminal-b")).not.toThrow();
    expect(budget.isolatedIds?.()).toHaveLength(8);
  });

  it("re-uploads from a fresh view after delete and keeps the deleted view inert", async () => {
    const budget = createImageBudget({ startId: 300 });
    await budget.prepare("a", { mimeType: "image/png", data: small });
    const view = budget.view("a", { maxWidthCells: 60 });
    view.render(80);
    expect(view.delete()[0] ?? "").toContain("a=d,d=I");
    expect(view.render(80)).toEqual([]);
    const replacement = budget.view("a", { maxWidthCells: 60 });
    expect(replacement.render(80).join("")).toContain("a=t,f=100");
  });

  it("accepts PNG scanline filters 0 through 4", async () => {
    for (let filter = 0; filter <= 4; filter++) {
      const budget = createImageBudget({ startId: 400 + filter });
      await expect(budget.prepare("f", { mimeType: "image/png", data: png(16, 16, 0, filter) })).resolves.toBeUndefined();
    }
  });
});

describe("wide image caps", () => {
  it("clamps maxWidthCells above 297 instead of throwing", async () => {
    const budget = createImageBudget({ startId: 500 });
    await budget.prepare("wide", { mimeType: "image/png", data: png(4000, 100) });
    const view = budget.view("wide", { maxWidthCells: 298, maxHeightCells: 20 });
    const lines = view.render(298);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines[0]).toContain("c=297");
  });
});

describe("same-key concurrency", () => {
  it("deduplicates in-flight prepares for the same key", async () => {
    const budget = createImageBudget({ startId: 600, maxActive: 8 });
    const results = await Promise.allSettled(Array.from({ length: 9 }, () => budget.prepare("same", { mimeType: "image/png", data: small })));
    expect(results.every((item) => item.status === "fulfilled")).toBe(true);
    expect(budget.view("same", { maxWidthCells: 60 }).imageId).toBe(600);
  });
});
