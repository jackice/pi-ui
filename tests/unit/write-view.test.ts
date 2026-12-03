import { describe, expect, it } from "vitest";

import { displayWidth } from "../../src/core/ansi.ts";
import { plainTheme } from "../../src/core/theme.ts";
import { WriteView, type WriteViewModel } from "../../src/views/write.ts";

const content = Array.from({ length: 20 }, (_, index) => `line ${index + 1}`).join("\n");

function model(patch: Partial<WriteViewModel> = {}): WriteViewModel {
  return { status: "success", path: "src/app.ts", content, argsComplete: true, lineCount: 20, ...patch };
}

describe("WriteView", () => {
  it("injects a bounded highlighter for the preview only", () => {
    let seen = "";
    const lines = new WriteView(plainTheme(), {
      model: model(),
      expanded: false,
      config: {
        highlighter: (code) => {
          seen = code;
          return code.split("\n").map((line) => `\u001b[31m${line}\u001b[0m`);
        },
      },
    }).render(60);
    expect(lines.join("\n")).toContain("\u001b[31m");
    expect(seen.split("\n")).toHaveLength(6);
  });

  it("falls back to plain text when the highlighter throws", () => {
    const lines = new WriteView(plainTheme(), {
      model: model(),
      expanded: false,
      config: { highlighter: () => { throw new Error("boom"); } },
    }).render(60);
    expect(lines.join("\n")).toContain("line 1");
  });

  it("limits folded highlighting to the preview and caches repeated renders", () => {
    const huge = Array.from({ length: 30000 }, (_, index) => `line ${index + 1}`).join("\n");
    let calls = 0;
    let seen = "";
    let revision = "dark";
    const view = new WriteView(plainTheme(), {
      model: model({ content: huge, lineCount: 30000 }),
      expanded: false,
      config: {
        themeRevision: () => revision,
        highlighter: (code) => {
          calls += 1;
          seen = code;
          return code.split("\n").map((line) => `\u001b[32m${line}\u001b[0m`);
        },
      },
    });
    const first = view.render(60);
    const second = view.render(60);
    expect(first.join("\n")).toContain("\u001b[32m");
    expect(seen.split("\n")).toHaveLength(6);
    expect(calls).toBe(1);
    expect(second.join("\n")).toBe(first.join("\n"));
    revision = "light";
    view.render(60);
    expect(calls).toBe(2);
  });

  it("re-highlights when content is appended, replaced, or the path changes", () => {
    let calls = 0;
    const config = { highlighter: (code: string) => { calls += 1; return code.split("\n"); } };
    const view = new WriteView(plainTheme(), {
      model: model({ content: "alpha", lineCount: 1 }),
      expanded: false,
      config,
    });
    view.render(60);
    expect(calls).toBe(1);
    view.setProps({ model: model({ content: "alpha\nbeta", lineCount: 2 }), expanded: false, config });
    expect(view.render(60).join("\n")).toContain("beta");
    expect(calls).toBe(2);
    view.setProps({ model: model({ content: "gamma", lineCount: 1 }), expanded: false, config });
    expect(view.render(60).join("\n")).toContain("gamma");
    expect(calls).toBe(3);
    view.setProps({ model: model({ content: "gamma", lineCount: 1, path: "src/other.ts", language: "typescript" }), expanded: false, config });
    view.render(60);
    expect(calls).toBe(4);
  });

  it("skips highlighting when the preview exceeds 256 KiB", () => {
    const long = Array.from({ length: 6 }, () => "x".repeat(50000)).join("\n");
    let calls = 0;
    const lines = new WriteView(plainTheme(), {
      model: model({ content: long, lineCount: 6 }),
      expanded: false,
      config: { highlighter: (code) => { calls += 1; return code.split("\n"); } },
    }).render(40);
    expect(calls).toBe(0);
    expect(lines.join("\n")).toContain("xxx");
  });

  it("renders head preview with path and line count", () => {
    const lines = new WriteView(plainTheme(), { model: model(), expanded: false }).render(60);
    const text = lines.join("\n");
    expect(lines[0]).toContain("Write");
    expect(text).toContain("src/app.ts");
    expect(text).toContain("20");
    expect(text).toContain("line 1");
    expect(text).toContain("line 6");
    expect(text).not.toContain("line 7");
    for (const line of lines) expect(displayWidth(line)).toBeLessThanOrEqual(60);
  });

  it("streams tail while args incomplete", () => {
    const text = new WriteView(plainTheme(), {
      model: model({ status: "streaming", argsComplete: false }),
      expanded: false,
    }).render(60).join("\n");
    expect(text).toContain("line 15");
    expect(text).toContain("line 20");
    expect(text).not.toContain("line 5");
  });

  it("expands to all lines", () => {
    const text = new WriteView(plainTheme(), { model: model(), expanded: true }).render(60).join("\n");
    expect(text).toContain("line 1");
    expect(text).toContain("line 20");
  });

  it("omits body for empty content and hides preview on error", () => {
    const empty = new WriteView(plainTheme(), {
      model: model({ content: "", lineCount: 0 }),
      expanded: false,
    }).render(50).join("\n");
    expect(empty).not.toContain("line 1");

    const error = new WriteView(plainTheme(), {
      model: model({ status: "error", notices: ["permission denied"] }),
      expanded: false,
    }).render(50).join("\n");
    expect(error).toContain("permission denied");
    expect(error).not.toContain("line 1");
  });

  it("shows requested content for expanded error", () => {
    const text = new WriteView(plainTheme(), {
      model: model({ status: "error", notices: ["EISDIR"] }),
      expanded: true,
    }).render(60).join("\n");
    expect(text).toContain("line 1");
    expect(text).toContain("EISDIR");
  });

  it("does not number a single trailing LF as an extra line", () => {
    const text = new WriteView(plainTheme(), {
      model: model({ content: "alpha\nbeta\n", lineCount: 2 }),
      expanded: true,
    }).render(40).join("\n");
    expect(text).toContain("alpha");
    expect(text).toContain("beta");
    expect(text).not.toMatch(/3\s+$/m);
  });

  it("splits and truncates multiline diagnostics without breaking width", () => {
    const lines = new WriteView(plainTheme(), {
      model: model({ status: "error", notices: ["EACCES: permission denied\nfull stack line 2"] }),
      expanded: false,
    }).render(30);
    const text = lines.join("\n");
    expect(text).toContain("EACCES");
    expect(text).not.toContain("\nfull stack");
    for (const line of lines) expect(displayWidth(line)).toBeLessThanOrEqual(30);
  });

  it("returns no rows for zero width", () => {
    expect(new WriteView(plainTheme(), { model: model(), expanded: false }).render(0)).toEqual([]);
  });
});

describe("WriteView safety", () => {
  it("does not fake hidden line counts beyond 20k", async () => {
    const { WriteView } = await import("../../src/views/write.ts");
    const content = Array.from({ length: 30000 }, (_, index) => `line ${index + 1}`).join("\n");
    const text = new WriteView(plainTheme(), {
      model: { status: "success", path: "big.txt", content, argsComplete: true, lineCount: 30000 },
      expanded: false,
    }).render(60).join("\n");
    expect(text).toContain("UI safety limit");
    expect(text).not.toContain("more lines");
  });
});

describe("WriteView omp layout", () => {
  const omp = { layout: "omp" as const };

  it("moves path and final line count into the header exactly once", () => {
    const lines = new WriteView(plainTheme(), {
      model: model(),
      expanded: false,
      config: omp,
    }).render(60);
    const text = lines.join("\n");

    expect(lines[0]).toContain("Write");
    expect(lines[0]).toContain("src/app.ts");
    expect(lines[0]).toContain("20 lines");
    expect(text.split("src/app.ts")).toHaveLength(2);
    for (const line of lines) expect(displayWidth(line)).toBe(60);
  });

  it("keeps the tool name and line count visible with a long path at 40 columns", () => {
    const text = new WriteView(plainTheme(), {
      model: model({ path: "src/中文/very/long/path/index.ts" }),
      expanded: false,
      config: omp,
    }).render(40).join("\n");
    const top = text.split("\n")[0] ?? "";
    expect(top).toContain("Write");
    expect(top).toContain("20 lines");
  });

  it("does not claim a final line count while streaming or running", () => {
    const streaming = new WriteView(plainTheme(), {
      model: model({ status: "streaming", argsComplete: false }),
      expanded: false,
      config: omp,
    }).render(60);
    expect(streaming[0]).not.toContain("20 lines");
    expect(streaming.at(-1)).toContain("●");
    expect(streaming.join("\n")).toContain("line 20");
  });

  it("keeps error notices and the error glyph", () => {
    const lines = new WriteView(plainTheme(), {
      model: model({ status: "error", notices: ["permission denied"] }),
      expanded: false,
      config: omp,
    }).render(60);

    expect(lines.at(-1)).toContain("✗");
    expect(lines.join("\n")).toContain("permission denied");
  });

  it("stays within the width matrix", () => {
    for (const width of [0, 1, 2, 10, 20, 40, 80, 120, 240]) {
      const lines = new WriteView(plainTheme(), {
        model: model({ path: "src/中文/very/long/path/index.ts" }),
        expanded: false,
        config: omp,
      }).render(width);
      for (const line of lines) expect(displayWidth(line)).toBeLessThanOrEqual(width);
    }
  });
});

describe("WriteView omp narrow error", () => {
  it("keeps a failure marker at 1–4 columns", () => {
    for (const width of [1, 2, 3, 4, 5, 6]) {
      const text = new WriteView(plainTheme(), {
        model: model({ status: "error", notices: ["permission denied"] }),
        expanded: false,
        config: { layout: "omp" },
      }).render(width).join("\n");
      expect(text).toContain("✗");
      for (const line of text.split("\n")) expect(displayWidth(line)).toBeLessThanOrEqual(width);
    }
  });
});

describe("WriteView stable streaming viewport", () => {
  const ompStable = { layout: "omp" as const, stableStreamingViewport: true };

  function frame(
    view: WriteView,
    width: number,
    height: { value: number },
  ): readonly string[] {
    const rows = view.render(width);
    const draft = view.viewportDraft();
    if (draft !== undefined && draft.width === width) height.value = draft.height;
    return rows;
  }

  function streamingModel(content: string): WriteViewModel {
    return {
      status: "streaming",
      path: "src/big.ts",
      content,
      argsComplete: false,
      lineCount: content.length === 0 ? 0 : content.split("\n").length,
    };
  }

  it("grows monotonically, saturates at 12 body rows and keeps the newest line", () => {
    const height = { value: 0 };
    const viewport = { previousHeight: () => height.value };
    const lines = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`);
    const heights: number[] = [];
    for (let count = 1; count <= lines.length; count++) {
      const view = new WriteView(plainTheme(), {
        model: streamingModel(lines.slice(0, count).join("\n")),
        expanded: false,
        config: { ...ompStable, viewport },
      });
      const rows = frame(view, 60, height);
      heights.push(rows.length);
      if (count >= 13) {
        expect(rows.join("\n")).toContain(`line ${count}`);
        expect(rows.length).toBe(14);
      }
    }
    for (let index = 1; index < heights.length; index++) {
      expect(heights[index]).toBeGreaterThanOrEqual(heights[index - 1]!);
    }
    expect(heights.slice(12)).toEqual(Array(28).fill(14));
  });

  it("keeps the summary inside the budget and the card height fixed at 14", () => {
    const height = { value: 14 };
    const view = new WriteView(plainTheme(), {
      model: streamingModel(Array.from({ length: 30 }, (_, index) => `line ${index + 1}`).join("\n")),
      expanded: false,
      config: { ...ompStable, viewport: { previousHeight: () => height.value } },
    });
    const rows = frame(view, 60, height);
    expect(rows).toHaveLength(14);
    expect(rows[1]).toContain("earlier content hidden");
    expect(rows.at(-2)).toContain("line 30");
  });

  it("keeps the same height across a theme change and releases on final success", () => {
    const height = { value: 0 };
    const viewport = { previousHeight: () => height.value };
    const content = Array.from({ length: 20 }, (_, index) => `line ${index + 1}`).join("\n");
    const view = new WriteView(plainTheme(), {
      model: streamingModel(content),
      expanded: false,
      config: { ...ompStable, viewport },
    });
    const first = frame(view, 60, height);
    expect(first).toHaveLength(14);
    view.setTheme({
      fg: (_tone, text) => `\u001b[36m${text}\u001b[0m`,
      bold: (text) => text,
    });
    const themed = frame(view, 60, height);
    expect(themed).toHaveLength(14);
    view.setProps({
      model: { ...streamingModel(content), status: "success", argsComplete: true, lineCount: 20 },
      expanded: false,
      config: { ...ompStable, viewport },
    });
    const final = frame(view, 60, height);
    expect(view.viewportDraft()).toBeUndefined();
    expect(final[0]).toContain("20 lines");
    expect(final.join("\n")).toContain("line 1");
    expect(final.join("\n")).not.toContain("earlier content hidden");
  });

  it("renders a real tail with four-digit gutter numbers for long files", () => {
    const height = { value: 0 };
    const content = Array.from({ length: 150 }, (_, index) => `line ${index + 1}`).join("\n");
    const view = new WriteView(plainTheme(), {
      model: streamingModel(content),
      expanded: false,
      config: { ...ompStable, viewport: { previousHeight: () => height.value } },
    });
    const text = frame(view, 60, height).join("\n");
    expect(text).toContain("line 150");
    expect(text).toContain("line 140");
    expect(text).toContain(" 150 ");
    expect(text).not.toContain("line 1\n");
  });

  it("keeps a compact footer summary when capacity collapses to one row", () => {
    const height = { value: 0 };
    const view = new WriteView(plainTheme(), {
      model: streamingModel("one\ntwo\nthree"),
      expanded: false,
      config: {
        ...ompStable,
        maxPreviewRows: 1,
        streamingViewportRows: 12,
        viewport: { previousHeight: () => height.value },
      },
    });
    const rows = frame(view, 60, height);
    expect(rows).toHaveLength(3);
    expect(rows.join("\n")).toContain("three");
    expect(rows.at(-1)).toContain("earlier content hidden");
  });

  it("does not retain streaming height without an explicit viewport source", () => {
    const view = new WriteView(plainTheme(), {
      model: streamingModel(Array.from({ length: 30 }, (_, index) => `line ${index + 1}`).join("\n")),
      expanded: false,
      config: ompStable,
    });
    const rows = view.render(60);
    expect(view.viewportDraft()).toBeUndefined();
    expect(rows.length).toBe(15);
  });
});

describe("WriteView stable viewport safety", () => {
  const ompStable = { layout: "omp" as const, stableStreamingViewport: true };
  const content = Array.from({ length: 30 }, (_, index) => `line ${index + 1}`).join("\n");

  it("sanitizes control sequences and stays inside the width matrix", () => {
    const dirty = `safe\u001b[31mred\u001b]52;c;ZQ==\u0007\nline 2\u001bPpayload\u001b\\\nline 3`;
    for (const width of [10, 20, 40, 80, 120]) {
      const view = new WriteView(plainTheme(), {
        model: { status: "streaming", path: "src/dirty.ts", content: dirty, argsComplete: false },
        expanded: false,
        config: { ...ompStable, viewport: { previousHeight: () => 0 } },
      });
      const rows = view.render(width);
      expect(rows.join("\n")).not.toContain("\u001b");
      expect(rows.join("\n")).not.toContain("\u0007");
      for (const row of rows) expect(displayWidth(row)).toBeLessThanOrEqual(width);
    }
  });

  it("falls back to plain text when the stable highlighter throws", () => {
    const rows = new WriteView(plainTheme(), {
      model: { status: "streaming", path: "src/x.ts", content, argsComplete: false, language: "typescript" },
      expanded: false,
      config: { ...ompStable, highlighter: () => { throw new Error("boom"); }, viewport: { previousHeight: () => 0 } },
    }).render(60);
    expect(rows.join("\n")).toContain("line 30");
    expect(rows).toHaveLength(14);
  });

  it("leaves the fixed viewport on explicit expand", () => {
    const view = new WriteView(plainTheme(), {
      model: { status: "streaming", path: "src/x.ts", content, argsComplete: false },
      expanded: true,
      config: { ...ompStable, viewport: { previousHeight: () => 12 } },
    });
    const rows = view.render(60);
    expect(rows.length).toBeGreaterThan(14);
    expect(view.viewportDraft()).toBeUndefined();
  });
});

describe("WriteView stable viewport empty snapshots", () => {
  it("keeps the committed height when the content snapshot becomes empty", () => {
    const height = { value: 12 };
    const view = new WriteView(plainTheme(), {
      model: { status: "streaming", path: "src/x.ts", content: "", argsComplete: false },
      expanded: false,
      config: {
        layout: "omp",
        stableStreamingViewport: true,
        viewport: { previousHeight: () => height.value },
      },
    });
    const rows = view.render(60);
    expect(rows).toHaveLength(14);
    expect(view.viewportDraft()).toEqual({ width: 60, height: 12, digits: 4 });
    expect(rows.join("\n")).not.toContain("earlier content hidden");
  });
});

describe("WriteView stable highlight context", () => {
  const stable = { layout: "omp" as const, stableStreamingViewport: true };

  it("uses the full prefix within the highlight budget", () => {
    const content = ["/* block", " * comment", " */", ...Array.from({ length: 20 }, (_, index) => `line ${index + 1}`)].join("\n");
    let seen = "";
    new WriteView(plainTheme(), {
      model: { status: "streaming", path: "src/x.ts", content, argsComplete: false, language: "typescript" },
      expanded: false,
      config: {
        ...stable,
        viewport: { previousHeight: () => 0 },
        highlighter: (code) => {
          seen = code;
          return code.split("\n").map((line) => `\u001b[32m${line}\u001b[0m`);
        },
      },
    }).render(60);
    expect(seen.split("\n")).toHaveLength(23);
  });

  it("keeps highlighting with a trailing newline", () => {
    let seen = "";
    const rows = new WriteView(plainTheme(), {
      model: { status: "streaming", path: "src/x.ts", content: "alpha\nbeta\n", argsComplete: false, language: "typescript" },
      expanded: false,
      config: {
        ...stable,
        viewport: { previousHeight: () => 0 },
        highlighter: (code) => {
          seen = code;
          return code.split("\n").map((line) => `\u001b[32m${line}\u001b[0m`);
        },
      },
    }).render(60);
    expect(seen).toBe("alpha\nbeta");
    expect(rows.join("\n")).toContain("\u001b[32m");
  });

  it("keeps line numbering aligned across multi-line control sequences", () => {
    const content = Array.from({ length: 20 }, (_, index) => {
      if (index === 4) return `\u001bPpayload line ${index + 1}`;
      if (index === 5) return `continuation\u001b\\ line ${index + 1}`;
      return `line ${index + 1}`;
    }).join("\n");
    let seen = "";
    const rows = new WriteView(plainTheme(), {
      model: { status: "streaming", path: "src/x.ts", content, argsComplete: false, language: "typescript" },
      expanded: false,
      config: {
        ...stable,
        viewport: { previousHeight: () => 0 },
        highlighter: (code) => {
          seen = code;
          return code.split("\n").map((line) => `\u001b[32m${line}\u001b[0m`);
        },
      },
    }).render(60);
    expect(seen.split("\n")).toHaveLength(20);
    const text = rows.join("\n");
    expect(text.replace(/\u001b\[[0-9;]*m/g, "")).toMatch(/\b20\s+line 20/);
    expect(text).not.toContain("\u001bP");
  });

  it("falls back to the tail when the full prefix exceeds 10k lines", () => {
    const content = Array.from({ length: 10_001 }, () => "abc").join("\n");
    let seen = "";
    new WriteView(plainTheme(), {
      model: { status: "streaming", path: "src/x.ts", content, argsComplete: false, language: "typescript" },
      expanded: false,
      config: {
        ...stable,
        viewport: { previousHeight: () => 0 },
        highlighter: (code) => {
          seen = code;
          return code.split("\n").map((line) => `\u001b[32m${line}\u001b[0m`);
        },
      },
    }).render(60);
    expect(seen.split("\n")).toHaveLength(12);
  });
});

describe("WriteView stable viewport degradation", () => {
  const stable = { layout: "omp" as const, stableStreamingViewport: true };

  it("flags more than 20k lines while keeping the real tail", () => {
    const content = Array.from({ length: 20_001 }, (_, index) => `${index + 1}`).join("\n");
    const rows = new WriteView(plainTheme(), {
      model: { status: "streaming", path: "big.txt", content, argsComplete: false },
      expanded: false,
      config: { ...stable, viewport: { previousHeight: () => 0 } },
    }).render(60);
    const text = rows.join("\n");
    expect(rows).toHaveLength(14);
    expect(text).toContain("UI safety limit");
    expect(text).toContain("20001");
  });

  it("keeps error diagnostics and never fakes an active viewport", () => {
    const view = new WriteView(plainTheme(), {
      model: { status: "error", path: "dir", content: "x", argsComplete: true, notices: ["EISDIR"] },
      expanded: false,
      config: { ...stable, viewport: { previousHeight: () => 12 } },
    });
    const rows = view.render(60);
    expect(rows.join("\n")).toContain("EISDIR");
    expect(rows.join("\n")).not.toContain("earlier content hidden");
    expect(view.viewportDraft()).toBeUndefined();
  });

  it("keeps CJK and emoji inside narrow stable rows", () => {
    const rows = new WriteView(plainTheme(), {
      model: { status: "streaming", path: "src/中文.ts", content: "中文🙂\n组合\u0301字符\n👩‍👩‍👧‍👦 family\n\ttab", argsComplete: false },
      expanded: false,
      config: { ...stable, viewport: { previousHeight: () => 0 } },
    }).render(20);
    let text = "";
    for (const row of rows) {
      expect(displayWidth(row)).toBeLessThanOrEqual(20);
      text += row;
    }
    expect(text).toContain("中文");
    expect(text).toContain("family");
  });
});

describe("WriteView highlight cache identity", () => {
  it("re-highlights when only the highlighter function changes", () => {
    const content = "alpha\nbeta";
    let first = 0;
    let second = 0;
    const firstHighlighter = (code: string) => {
      first += 1;
      return code.split("\n");
    };
    const secondHighlighter = (code: string) => {
      second += 1;
      return code.split("\n").map((line) => `\u001b[31m${line}\u001b[0m`);
    };
    const view = new WriteView(plainTheme(), {
      model: { status: "success", path: "a.ts", content, argsComplete: true, language: "typescript" },
      expanded: false,
      config: { highlighter: firstHighlighter },
    });
    view.render(60);
    expect(first).toBe(1);
    view.setProps({
      model: { status: "success", path: "a.ts", content, argsComplete: true, language: "typescript" },
      expanded: false,
      config: { highlighter: secondHighlighter },
    });
    const text = view.render(60).join("\n");
    expect(second).toBe(1);
    expect(text).toContain("\u001b[31m");
  });
});

describe("WriteView C=1 footer summary", () => {
  it("does not report hidden content when line numbers are off and the line fits", () => {
    const rows = new WriteView(plainTheme(), {
      model: { status: "streaming", path: "x.txt", content: "x".repeat(34), argsComplete: false },
      expanded: false,
      config: {
        layout: "omp",
        stableStreamingViewport: true,
        maxPreviewRows: 1,
        streamingViewportRows: 12,
        lineNumbers: false,
        viewport: { previousHeight: () => 0 },
      },
    }).render(40);
    expect(rows).toHaveLength(3);
    expect(rows.join("\n")).not.toContain("earlier content hidden");
  });
});

describe("WriteView C=1 footer with retained gutter", () => {
  it("reports truncation when the epoch gutter is wider than four digits", () => {
    const rows = new WriteView(plainTheme(), {
      model: { status: "streaming", path: "x.txt", content: "z".repeat(31), argsComplete: false },
      expanded: false,
      config: {
        layout: "omp",
        stableStreamingViewport: true,
        maxPreviewRows: 1,
        streamingViewportRows: 12,
        viewport: { previousHeight: () => 12, previousDigits: () => 5 },
      },
    }).render(40);
    expect(rows.join("\n")).toContain("earlier content hidden");
  });
});
