import { describe, expect, it } from "vitest";

import { displayWidth } from "../../src/core/ansi.ts";
import { plainTheme } from "../../src/core/theme.ts";
import { CodeBlock } from "../../src/components/code-block.ts";

const lines = [
  { text: "const a = 1;", number: 1 },
  { text: "const b = 2;", number: 2 },
  { text: "const c = 3;", number: 3 },
  { text: "const d = 4;", number: 4 },
];

const preview = (direction: "head" | "tail", maxLogicalLines = 2): {
  direction: "head" | "tail"; maxLogicalLines: number; maxVisualRows: number; expanded: boolean;
} => ({ direction, maxLogicalLines, maxVisualRows: 10, expanded: false });

describe("CodeBlock", () => {
  it("renders head lines with aligned line numbers", () => {
    const rows = new CodeBlock(plainTheme(), { lines, showLineNumbers: true, preview: preview("head") }).render(40);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain("1");
    expect(rows[0]).toContain("const a = 1;");
    expect(rows[1]).toContain("const b = 2;");
    expect(rows.at(-1)).toContain("more lines");
    for (const row of rows) expect(displayWidth(row)).toBeLessThanOrEqual(40);
  });

  it("keeps tail lines for streaming content", () => {
    const rows = new CodeBlock(plainTheme(), { lines, showLineNumbers: true, preview: preview("tail") }).render(40);
    expect(rows.join("\n")).toContain("const c = 3;");
    expect(rows.join("\n")).toContain("const d = 4;");
    expect(rows.join("\n")).not.toContain("const a = 1;");
    expect(rows[0]).toContain("more lines");
  });

  it("wraps long lines and leaves continuation gutter blank", () => {
    const rows = new CodeBlock(plainTheme(), {
      lines: [{ text: "x".repeat(40), number: 7 }],
      showLineNumbers: true,
      preview: { direction: "head", maxVisualRows: 3, expanded: false },
    }).render(12);
    expect(rows.length).toBeGreaterThan(1);
    expect(rows[0]).toContain("7");
    expect(rows[1]?.trimStart().startsWith("x")).toBe(true);
    for (const row of rows) expect(displayWidth(row)).toBeLessThanOrEqual(12);
  });

  it("supports missing numbers, no-gutter and sanitizes control characters", () => {
    const rows = new CodeBlock(plainTheme(), {
      lines: [{ text: "a\u001b[31mb\u0007c", number: null }],
      showLineNumbers: true,
      preview: preview("head", 10),
    }).render(20);
    expect(rows.join("\n")).not.toContain("\u001b");
    expect(rows.join("\n")).not.toContain("\u0007");
    expect(rows.join("\n")).toMatch(/ab\s?c/);

    const bare = new CodeBlock(plainTheme(), {
      lines: [{ text: "plain", number: 1 }],
      showLineNumbers: false,
      preview: preview("head", 10),
    }).render(20);
    expect(bare.join("\n")).not.toContain("1");
  });

  it("warns when visual rows are truncated without logical limit", () => {
    const rows = new CodeBlock(plainTheme(), {
      lines: [{ text: "x".repeat(100), number: 1 }],
      showLineNumbers: false,
      preview: { direction: "head", maxVisualRows: 3, expanded: false },
    }).render(20);
    expect(rows.length).toBe(4);
    expect(rows.join("\n")).toContain("partial content");
  });

  it("warns when safety limits truncate input", () => {
    const lines = Array.from({ length: 20001 }, (_, index) => ({ text: `l${index}`, number: index + 1 }));
    const rows = new CodeBlock(plainTheme(), {
      lines,
      showLineNumbers: false,
      preview: { direction: "head", maxVisualRows: 5, expanded: true },
    }).render(40);
    expect(rows.join("\n")).toContain("UI safety limit");
  });

  it("caps a single oversized CJK line and keeps explicit offsets", () => {
    const huge = new CodeBlock(plainTheme(), {
      lines: [{ text: "中".repeat(400_000), number: 1 }],
      showLineNumbers: false,
      preview: { direction: "head", maxVisualRows: 5, expanded: false },
    }).render(40);
    expect(huge.join("\n")).toContain("UI safety limit");

    const offsets = new CodeBlock(plainTheme(), {
      lines: [{ text: "five", number: 5 }, { text: "nine", number: 9 }],
      showLineNumbers: true,
      preview: { direction: "head", maxVisualRows: 10, expanded: true },
    }).render(30);
    expect(offsets[0]).toContain("5");
    expect(offsets[1]).toContain("9");
  });

  it("limits a single SourceLine with over 20k logical lines", () => {
    const rendered = new CodeBlock(plainTheme(), {
      lines: [{ text: "\n".repeat(1024 * 1024), number: 1 }],
      showLineNumbers: false,
      preview: { direction: "head", maxVisualRows: 5, expanded: true },
    }).render(40);
    expect(rendered.join("\n")).toContain("UI safety limit");
  });

  it("skips highlighting above the 10k line input limit", () => {
    const huge = Array.from({ length: 10001 }, (_, index) => ({ text: `line ${index + 1}`, number: index + 1 }));
    let calls = 0;
    const rows = new CodeBlock(plainTheme(), {
      lines: huge,
      showLineNumbers: true,
      highlight: (code) => { calls += 1; return code.split("\n"); },
      preview: { direction: "head", maxVisualRows: 5, expanded: false },
    }).render(40);
    expect(calls).toBe(0);
    expect(rows.join("\n")).toContain("line 1");
  });

  it("returns no rows for zero width", () => {
    expect(new CodeBlock(plainTheme(), { lines, showLineNumbers: true, preview: preview("head") }).render(0)).toEqual([]);
  });
});

describe("CodeBlock stable tail viewport", () => {
  const numbered = (count: number, start = 1) =>
    Array.from({ length: count }, (_, index) => ({ text: `line ${start + index}`, number: start + index }));

  const stable = (capacity: number, previousHeight: number, extra: Record<string, unknown> = {}) => ({
    direction: "tail" as const,
    maxLogicalLines: 100,
    maxVisualRows: capacity,
    expanded: false,
    minLineDigits: 4,
    stableViewport: { capacity, previousHeight, ...extra },
  });

  it("grows without prefill and saturates with the summary inside the budget", () => {
    const small = new CodeBlock(plainTheme(), { lines: numbered(3), showLineNumbers: true, preview: stable(12, 0) });
    expect(small.render(60)).toHaveLength(3);
    expect(small.viewportLayout()).toEqual({ width: 60, height: 3, hidden: false, digits: 4 });

    const full = new CodeBlock(plainTheme(), { lines: numbered(20), showLineNumbers: true, preview: stable(12, 3) });
    const rows = full.render(60);
    expect(rows).toHaveLength(12);
    expect(rows[0]).toContain("earlier content hidden");
    expect(rows.at(-1)).toContain("line 20");
    expect(full.viewportLayout()?.height).toBe(12);
  });

  it("does not shrink when short lines replace long ones in the same epoch", () => {
    const long = new CodeBlock(plainTheme(), {
      lines: [{ text: "x".repeat(400), number: 1 }],
      showLineNumbers: true,
      preview: stable(12, 0),
    });
    const tall = long.render(40).length;
    expect(tall).toBe(12);
    const short = new CodeBlock(plainTheme(), { lines: numbered(2), showLineNumbers: true, preview: stable(12, tall) });
    expect(short.render(40)).toHaveLength(12);
    expect(short.render(40).at(-1)).toContain("line 2");
  });

  it("keeps a fixed four-digit gutter across 9/10 and 99/100", () => {
    const widthOfPrefix = (number: number): number => {
      const rows = new CodeBlock(plainTheme(), {
        lines: [{ text: "value", number }],
        showLineNumbers: true,
        preview: stable(12, 0),
      }).render(40);
      return displayWidth((rows[0] ?? "").replace("value", ""));
    };
    expect(widthOfPrefix(9)).toBe(widthOfPrefix(10));
    expect(widthOfPrefix(99)).toBe(widthOfPrefix(100));
    expect(widthOfPrefix(9)).toBe(5);
  });

  it("hides the gutter instead of eating the only content cell at narrow widths", () => {
    const rows = new CodeBlock(plainTheme(), {
      lines: [{ text: "abc", number: 12 }],
      showLineNumbers: true,
      preview: stable(4, 0),
    }).render(5);
    expect(rows.join("\n")).toContain("abc");
    for (const row of rows) expect(displayWidth(row)).toBeLessThanOrEqual(5);
  });

  it("reports safety limits in the summary row", () => {
    const block = new CodeBlock(plainTheme(), {
      lines: numbered(3),
      showLineNumbers: false,
      preview: stable(4, 0, { safety: true }),
    });
    const rows = block.render(30);
    expect(rows[0]).toContain("UI safety limit");
    expect(block.viewportLayout()?.hidden).toBe(true);
  });
});

describe("CodeBlock stable viewport gutter edges", () => {
  it("keeps the same height without line numbers", () => {
    const content = Array.from({ length: 8 }, (_, index) => ({ text: `line ${index + 10}`, number: index + 10 }));
    const withNumbers = new CodeBlock(plainTheme(), {
      lines: content,
      showLineNumbers: true,
      preview: { direction: "tail", maxLogicalLines: 12, maxVisualRows: 6, expanded: false, minLineDigits: 4, stableViewport: { capacity: 6, previousHeight: 0 } },
    });
    const without = new CodeBlock(plainTheme(), {
      lines: content,
      showLineNumbers: false,
      preview: { direction: "tail", maxLogicalLines: 12, maxVisualRows: 6, expanded: false, minLineDigits: 4, stableViewport: { capacity: 6, previousHeight: 0 } },
    });
    expect(without.render(30)).toHaveLength(withNumbers.render(30).length);
    expect(without.viewportLayout()?.height).toBe(withNumbers.viewportLayout()?.height);
    expect(without.render(30).join("\n")).toContain("line 17");
  });

  it("expands the gutter at 9999/10000 without shrinking height", () => {
    const nine = new CodeBlock(plainTheme(), {
      lines: [{ text: "value", number: 9999 }],
      showLineNumbers: true,
      preview: { direction: "tail", maxVisualRows: 4, expanded: false, minLineDigits: 4, stableViewport: { capacity: 4, previousHeight: 0 } },
    });
    const ten = new CodeBlock(plainTheme(), {
      lines: [{ text: "value", number: 10000 }],
      showLineNumbers: true,
      preview: { direction: "tail", maxVisualRows: 4, expanded: false, minLineDigits: 4, stableViewport: { capacity: 4, previousHeight: 0 } },
    });
    expect(nine.viewportLayout()?.height).toBe(ten.viewportLayout()?.height);
    expect(nine.render(40).join("\n")).toContain("9999");
    expect(ten.render(40).join("\n")).toContain("10000");
  });
});
