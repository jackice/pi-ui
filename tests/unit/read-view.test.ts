import { describe, expect, it } from "vitest";

import { displayWidth } from "../../src/core/ansi.ts";
import { plainTheme } from "../../src/core/theme.ts";
import { ReadView, type ReadViewModel } from "../../src/views/read.ts";

const lines = Array.from({ length: 20 }, (_, index) => ({ text: `line ${index + 5}`, number: index + 5 }));

function model(patch: Partial<ReadViewModel> = {}): ReadViewModel {
  return {
    status: "success",
    path: "src/app.ts",
    source: "native",
    contentKind: "code",
    lines,
    requestedOffset: 5,
    requestedLimit: 20,
    ...patch,
  };
}

describe("ReadView", () => {
  it("renders head preview with real line numbers", () => {
    const text = new ReadView(plainTheme(), { model: model(), expanded: false }).render(60).join("\n");
    expect(text).toContain("Read");
    expect(text).toContain("line 5");
    expect(text).toContain("line 16");
    expect(text).not.toContain("line 17");
    for (const line of text.split("\n")) expect(displayWidth(line)).toBeLessThanOrEqual(60);
  });

  it("expands to all lines and shows truncation notice", () => {
    const text = new ReadView(plainTheme(), {
      model: model({ truncation: { outputLines: 20, totalLines: 100 } }),
      expanded: true,
    }).render(60).join("\n");
    expect(text).toContain("line 5");
    expect(text).toContain("line 24");
    expect(text).toContain("truncated");
  });

  it("renders raw fallback without numbering", () => {
    const text = new ReadView(plainTheme(), {
      model: model({ lines: [], rawFallback: "raw diagnostic text", contentKind: "unknown" }),
      expanded: false,
    }).render(50).join("\n");
    expect(text).toContain("raw diagnostic text");
  });

  it("keeps an all-null model within the preview budget", () => {
    const unnumbered = Array.from({ length: 1000 }, (_, index) => ({ text: `raw ${index + 1}`, number: null }));
    const rows = new ReadView(plainTheme(), { model: model({ lines: unnumbered }), expanded: false }).render(60);
    expect(rows.length).toBeLessThanOrEqual(30);
    expect(rows.join("\n")).toContain("raw 1");
  });

  it("counts hidden rows from content only, not metadata", () => {
    const withNotice = [...lines, { text: "[2094 more lines in file. Use offset=8 to continue.]", number: null }];
    const text = new ReadView(plainTheme(), { model: model({ lines: withNotice }), expanded: false }).render(70).join("\n");
    expect(text).toContain("[2094 more lines");
    expect(text).toMatch(/… 8 more lines/);
    expect(text).not.toMatch(/… 9 more lines/);
  });

  it("does not render a gutter for null-numbered metadata", () => {
    const text = new ReadView(plainTheme(), {
      model: model({ lines: [{ text: "line 5", number: 5 }, { text: "[2094 more lines in file. Use offset=8 to continue.]", number: null }] }),
      expanded: false,
    }).render(70).join("\n");
    expect(text).toContain("line 5");
    expect(text).toContain("[2094 more lines");
    expect(text).not.toMatch(/\b6\s+\[2094/);
  });

  it("renders an empty model without a fabricated row", () => {
    const text = new ReadView(plainTheme(), { model: model({ lines: [] }), expanded: false }).render(40).join("\n");
    expect(text).toContain("Read");
    expect(text).not.toMatch(/\b1\s/);
  });

  it("returns no rows for zero width", () => {
    expect(new ReadView(plainTheme(), { model: model(), expanded: false }).render(0)).toEqual([]);
  });
});

describe("ReadView omp layout", () => {
  const omp = { layout: "omp" as const };

  it("moves path and trusted range into the header exactly once", () => {
    const lines = new ReadView(plainTheme(), {
      model: model({ requestedOffset: 5, requestedLimit: 20 }),
      expanded: false,
      config: omp,
    }).render(70);
    const text = lines.join("\n");

    expect(lines[0]).toContain("Read");
    expect(lines[0]).toContain("src/app.ts");
    expect(lines[0]).toContain("requested @5 +20");
    expect(text.split("src/app.ts")).toHaveLength(2);
    expect(text).not.toContain("Output");
    for (const line of lines) expect(displayWidth(line)).toBe(70);
  });

  it("uses an adapter-proven actual range when provided", () => {
    const text = new ReadView(plainTheme(), {
      model: model({ actualRange: "21–24" }),
      expanded: false,
      config: omp,
    }).render(70).join("\n");
    expect(text).toContain("21–24");
    expect(text).not.toContain("requested");
  });

  it("keeps the tool name and range visible with a long path at 40 columns", () => {
    const text = new ReadView(plainTheme(), {
      model: model({ path: "src/中文/very/long/path/index.ts", actualRange: "21–24" }),
      expanded: false,
      config: omp,
    }).render(40).join("\n");
    expect(text.split("\n")[0]).toContain("Read");
    expect(text).toContain("21–24");
  });

  it("keeps a truncation count readable at narrow widths", () => {
    const text = new ReadView(plainTheme(), {
      model: model({ truncation: { outputLines: 20, totalLines: 2100 } }),
      expanded: false,
      config: omp,
    }).render(20).join("\n");
    expect(text).toContain("truncated");
    expect(text).toContain("20 of");
    expect(text).toContain("2100");
  });

  it("labels a non-contiguous range as requested instead of fabricating bounds", () => {
    const text = new ReadView(plainTheme(), {
      model: model({ lines: [{ text: "a", number: 5 }, { text: "b", number: 7 }], requestedOffset: 5, requestedLimit: 20 }),
      expanded: false,
      config: omp,
    }).render(70).join("\n");

    expect(text).toContain("requested @5 +20");
    expect(text).not.toContain("5–7");
  });

  it("shows a footer glyph for errors and keeps diagnostics", () => {
    const lines = new ReadView(plainTheme(), {
      model: model({ status: "error", truncation: { firstLineExceedsLimit: true } }),
      expanded: false,
      config: omp,
    }).render(60);

    expect(lines.at(-1)).toContain("✗");
    expect(lines.join("\n")).toContain("first line exceeds");
  });

  it("keeps Hashline raw fallback and path header", () => {
    const text = new ReadView(plainTheme(), {
      model: model({
        source: "hashline",
        contentKind: "text",
        lines: [],
        rawFallback: "[src/app.ts#ABCD]\nbody line",
      }),
      expanded: false,
      config: omp,
    }).render(60).join("\n");

    expect(text).toContain("[src/app.ts#ABCD]");
    expect(text).toContain("body line");
    expect(text.split("\n")[0]).toContain("src/app.ts");
  });

  it("stays within the width matrix", () => {
    for (const width of [0, 1, 2, 10, 20, 40, 80, 120, 240]) {
      const lines = new ReadView(plainTheme(), {
        model: model({ path: "src/中文/very/long/path/index.ts" }),
        expanded: false,
        config: omp,
      }).render(width);
      for (const line of lines) expect(displayWidth(line)).toBeLessThanOrEqual(width);
    }
  });
});

describe("ReadView omp narrow error", () => {
  it("keeps a failure marker at 1–4 columns", () => {
    for (const width of [1, 2, 3, 4, 5, 6]) {
      const text = new ReadView(plainTheme(), {
        model: model({ status: "error", truncation: { firstLineExceedsLimit: true } }),
        expanded: false,
        config: { layout: "omp" },
      }).render(width).join("\n");
      expect(text).toContain("✗");
      for (const line of text.split("\n")) expect(displayWidth(line)).toBeLessThanOrEqual(width);
    }
  });
});
