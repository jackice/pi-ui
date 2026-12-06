import { describe, expect, it } from "vitest";

import { displayWidth } from "../../src/core/ansi.ts";
import { plainTheme } from "../../src/core/theme.ts";
import { BashView, type BashViewModel } from "../../src/views/bash.ts";

function model(patch: Partial<BashViewModel> = {}): BashViewModel {
  return {
    status: "success",
    command: "pnpm test",
    output: Array.from({ length: 20 }, (_, index) => `row ${index + 1}`).join("\n"),
    ...patch,
  };
}

describe("BashView", () => {
  it("patches only the prepared footer even when body output contains the static status glyph", () => {
    const view = new BashView(plainTheme(), {
      model: model({ status: "running", output: "last ●" }), expanded: false,
      config: { layout: "omp", prepareRunningGlyph: true, stableStreamingViewport: true, streamingViewportRows: 1, viewport: { previousHeight: () => 0 } },
    });
    const base = view.render(60);
    const next = view.renderRunningGlyph(60, "⠙");
    expect(base.slice(0, -1).join("\n")).toContain("last ●");
    expect(next?.at(-1)).toContain("⠙");
    expect(next?.at(-1)?.replace("⠙", "●")).toBe(base.at(-1));
    expect(next?.slice(0, -1)).toEqual(base.slice(0, -1));
    expect(view.renderRunningGlyph(40, "⠙")).toBeUndefined();
    expect(view.renderRunningGlyph(60, "\x1b[0mX")).toBeUndefined();
    view.invalidate();
    expect(view.renderRunningGlyph(60, "⠙")).toBeUndefined();
  });
  it("renders command and tail output inside one card", () => {
    const lines = new BashView(plainTheme(), { model: model(), expanded: false }).render(60);
    const text = lines.join("\n");
    expect(lines[0]).toContain("Bash");
    expect(lines[0]).toContain("✓");
    expect(text).toContain("pnpm test");
    expect(text).toContain("row 20");
    expect(text).not.toContain("row 1\n");
    expect(text).toContain("more rows");
    for (const line of lines) expect(displayWidth(line)).toBeLessThanOrEqual(60);
  });

  it("expanded shows all output rows", () => {
    const lines = new BashView(plainTheme(), { model: model(), expanded: true }).render(60).join("\n");
    expect(lines).toContain("row 1");
    expect(lines).toContain("row 20");
    expect(lines).not.toContain("more rows");
  });

  it("shows truncation and full output path notices", () => {
    const text = new BashView(plainTheme(), {
      model: model({
        output: "short",
        truncation: { totalLines: 2100, outputLines: 2000 },
        fullOutputPath: "/tmp/full.log",
      }),
      expanded: false,
    }).render(70).join("\n");
    expect(text).toContain("2100");
    expect(text).toContain("/tmp/full.log");
  });

  it("omits output section when empty and preserves error status", () => {
    const lines = new BashView(plainTheme(), {
      model: model({ status: "error", output: "" }),
      expanded: false,
    }).render(50);
    expect(lines[0]).toContain("✗");
    expect(lines.join("\n")).not.toContain("Output");
  });

  it("keeps every line within width matrix with CJK and long command", () => {
    const widths = [0, 1, 2, 10, 20, 40, 60, 80, 120, 160, 240];
    const stress = {
      status: "error" as const,
      command: `pnpm exec 很长命令 ${"x".repeat(80)}`,
      output: Array.from({ length: 30 }, (_, index) => `第${index + 1}行 emoji 🚀 ${"y".repeat(40)}`).join("\n"),
      durationMs: 128000,
      truncation: { totalLines: 2100, outputLines: 2000 },
      fullOutputPath: "/tmp/非常长的目录/完整输出.log",
    };
    for (const width of widths) {
      const lines = new BashView(plainTheme(), { model: stress, expanded: false }).render(width);
      for (const line of lines) expect(displayWidth(line)).toBeLessThanOrEqual(width);
    }
  });

  it("hides command when native call owns it", () => {
    const lines = new BashView(plainTheme(), { model: model(), expanded: false, showCommand: false }).render(60);
    expect(lines.join("\n")).not.toContain("pnpm test");
  });

  it("sanitizes full output path and shows byte-limit notice", () => {
    const text = new BashView(plainTheme(), {
      model: model({
        output: "x",
        truncation: { totalLines: 1, outputLines: 1, lastLinePartial: true, maxBytes: 51200 },
        fullOutputPath: "/tmp/\u001b]52;c;Zm9v\u0007safe.log",
      }),
      expanded: false,
    }).render(80).join("\n");
    expect(text).not.toContain("\u001b]52");
    expect(text).toContain("bytes");
    expect(text).not.toContain("1 of 1 lines");
  });

  it("normalizes CRLF output", () => {
    const text = new BashView(plainTheme(), {
      model: model({ output: "alpha\r\nbeta\r\n" }),
      expanded: false,
    }).render(60).join("\n");
    expect(text).toContain("alpha");
    expect(text).toContain("beta");
    expect(text).not.toContain("\\r");
  });

  it("honors presentation config", () => {
    const lines = new BashView(plainTheme(), {
      model: model({ output: Array.from({ length: 20 }, (_, i) => `row ${i + 1}`).join("\n"), cwd: "/tmp/project", durationMs: 12 }),
      expanded: false,
      config: { outputRows: 3, showDuration: false, showCwd: true, showTruncation: false, showFullOutputPath: false },
    }).render(60).join("\n");
    expect(lines).not.toContain("12ms");
    expect(lines).toContain("/tmp/project");
    expect(lines).toContain("row 20");
    expect(lines).not.toContain("row 17");
  });

  it("keeps title and basename at narrow widths with long cwd/path", () => {
    const text = new BashView(plainTheme(), {
      model: model({
        output: "x",
        cwd: "/very/long/directory/structure/that/exceeds/the/width/project-name",
        cwdKind: "execution",
        fullOutputPath: "/very/long/directory/structure/that/exceeds/the/width/out.log",
      }),
      expanded: false,
      config: { showCwd: true, showFullOutputPath: true },
    }).render(40).join("\n");
    expect(text).toContain("Bash");
    expect(text).toContain("project-name");
    expect(text).toContain("out.log");
    for (const line of text.split("\n")) expect(displayWidth(line)).toBeLessThanOrEqual(40);
  });

  it("keeps basename at 20 columns", () => {
    const text = new BashView(plainTheme(), {
      model: model({ output: "x", fullOutputPath: "/a/very/long/directory/out.log" }),
      expanded: false,
    }).render(20).join("\n");
    expect(text).toContain("out.log");
    for (const line of text.split("\n")) expect(displayWidth(line)).toBeLessThanOrEqual(20);
  });

  it("returns no rows for zero width", () => {
    expect(new BashView(plainTheme(), { model: model(), expanded: false }).render(0)).toEqual([]);
  });
});

describe("BashView omp layout", () => {
  const omp = { layout: "omp" as const };

  it("draws no default title, one command, an Output divider and a footer", () => {
    const lines = new BashView(plainTheme(), {
      model: model({ durationMs: 2800 }),
      expanded: false,
      config: omp,
    }).render(60);
    const text = lines.join("\n");

    expect(lines[0]).not.toContain("Bash");
    expect(text.split("pnpm test")).toHaveLength(2);
    expect(text).toContain("$ pnpm test");
    expect(lines.some((line) => line.startsWith("├─ Output ─"))).toBe(true);
    expect(lines.at(-1)).toContain("✓ · 2.8s");
    expect(lines.at(-1)?.startsWith("╰")).toBe(true);
    for (const line of lines) expect(displayWidth(line)).toBe(60);
  });

  it("keeps empty-output success compact without an Output divider", () => {
    const lines = new BashView(plainTheme(), {
      model: model({ output: "" }),
      expanded: false,
      config: omp,
    }).render(50);
    const text = lines.join("\n");

    expect(text).not.toContain("Output");
    expect(text).toContain("$ pnpm test");
    expect(lines.at(-1)).toContain("✓");
    expect(lines.at(-1)).not.toContain("·");
  });

  it("shows the error glyph in the footer and keeps diagnostics", () => {
    const lines = new BashView(plainTheme(), {
      model: model({ status: "error", output: "boom", durationMs: 5 }),
      expanded: false,
      config: omp,
    }).render(50);

    expect(lines.at(-1)).toContain("✗ · 5ms");
    expect(lines.join("\n")).toContain("boom");
  });

  it("aligns continuation lines and never highlights the $ prefix", () => {
    const seen: string[] = [];
    const text = new BashView(plainTheme(), {
      model: model({ command: "echo a\necho b", output: "" }),
      expanded: false,
      config: {
        ...omp,
        highlight: (source) => {
          seen.push(source);
          return source.split("\n").map((line) => `\u001b[36m${line}\u001b[0m`);
        },
      },
    }).render(40).join("\n");

    expect(seen).toEqual(["echo a\necho b"]);
    expect(text).toContain("$ \u001b[36mecho a\u001b[0m");
    expect(text).toContain("  \u001b[36mecho b\u001b[0m");
  });

  it("falls back to plain command text when highlighting fails", () => {
    const text = new BashView(plainTheme(), {
      model: model({ command: "echo ok", output: "" }),
      expanded: false,
      config: {
        ...omp,
        highlight: () => {
          throw new Error("no highlighter");
        },
      },
    }).render(40).join("\n");

    expect(text).toContain("$ echo ok");
  });

  it("labels cwd as context unless execution is proven", () => {
    const context = new BashView(plainTheme(), {
      model: model({ output: "", cwd: "/work/project", cwdKind: "session" }),
      expanded: false,
      config: { ...omp, showCwd: true },
    }).render(50).join("\n");
    expect(context).toContain("cwd (context)");
    expect(context).toContain("project");

    const execution = new BashView(plainTheme(), {
      model: model({ output: "", cwd: "/work/project", cwdKind: "execution" }),
      expanded: false,
      config: { ...omp, showCwd: true },
    }).render(50).join("\n");
    expect(execution).toContain("execution");
  });

  it("stays within width with CJK, truncation and long paths", () => {
    const lines = new BashView(plainTheme(), {
      model: model({
        command: "echo 中文内容 && pnpm test",
        output: Array.from({ length: 40 }, (_, index) => `输出行 ${index + 1}`).join("\n"),
        truncation: { totalLines: 2100, outputLines: 2000 },
        fullOutputPath: "/tmp/very/long/path/for/output.log",
        durationMs: 1234,
      }),
      expanded: false,
      config: omp,
    }).render(40);

    for (const line of lines) expect(displayWidth(line)).toBeLessThanOrEqual(40);
    expect(lines.join("\n")).toContain("output.log");
  });

  it("defaults to legacy layout", () => {
    const text = new BashView(plainTheme(), { model: model(), expanded: false }).render(50).join("\n");
    expect(text).toContain("Bash");
  });
});

describe("BashView omp guardrails", () => {
  const omp = { layout: "omp" as const };

  it("keeps truncation counts readable at narrow widths", () => {
    for (const width of [20, 40]) {
      const text = new BashView(plainTheme(), {
        model: model({ output: "short", truncation: { totalLines: 2100, outputLines: 2000 } }),
        expanded: false,
        config: omp,
      }).render(width).join("\n");
      expect(text).toContain("truncated");
      expect(text).toContain("2000");
      expect(text).toMatch(/truncated/);
    }
  });

  it("falls back to safe error text at very narrow widths", () => {
    for (const width of [1, 2, 3, 4, 5, 6]) {
      const text = new BashView(plainTheme(), {
        model: model({ status: "error", output: "x" }),
        expanded: false,
        config: omp,
      }).render(width).join("\n");
      expect(text).toContain("✗");
    }
    expect(new BashView(plainTheme(), { model: model({ status: "error", output: "x" }), expanded: false, config: omp }).render(0)).toEqual([]);
  });

  it("reports the safety limit in collapsed mode", () => {
    const command = Array.from({ length: 20050 }, (_, index) => `line ${index}`).join("\n");
    const text = new BashView(plainTheme(), {
      model: model({ command, output: "" }),
      expanded: false,
      config: omp,
    }).render(60).join("\n");
    expect(text).toContain("UI safety limit");
  });

  it("limits expanded command highlighting to the first 200 lines", () => {
    const command = Array.from({ length: 500 }, (_, index) => `line ${index}`).join("\n");
    const seen: string[] = [];
    new BashView(plainTheme(), {
      model: model({ command, output: "" }),
      expanded: true,
      config: { ...omp, highlight: (source) => { seen.push(source); return source.split("\n"); } },
    }).render(60);
    expect(seen[0]?.split("\n")).toHaveLength(200);
  });

  it("bounds very large commands and reports the safety limit", () => {
    const command = Array.from({ length: 20050 }, (_, index) => `line ${index}`).join("\n");
    let highlightedLines = 0;
    const text = new BashView(plainTheme(), {
      model: model({ command, output: "" }),
      expanded: true,
      config: { ...omp, highlight: (source) => { highlightedLines = source.split("\n").length; return source.split("\n"); } },
    }).render(60).join("\n");

    expect(highlightedLines).toBe(200);
    expect(text).toContain("UI safety limit");
    for (const line of text.split("\n")) expect(displayWidth(line)).toBeLessThanOrEqual(60);
  });
});

describe("BashView stable output viewport", () => {
  const stable = { layout: "omp" as const, stableStreamingViewport: true, streamingViewportRows: 12, outputRows: 12 };

  function runningModel(output: string): BashViewModel {
    return { status: "running", command: "run", output };
  }

  it("keeps the output viewport monotonic and freezes at capacity", () => {
    const height = { value: 0 };
    const viewport = { previousHeight: () => height.value };
    const lines = Array.from({ length: 30 }, (_, index) => `row ${index + 1}`);
    const heights: number[] = [];
    for (let count = 1; count <= lines.length; count++) {
      const view = new BashView(plainTheme(), {
        model: runningModel(lines.slice(0, count).join("\n")),
        expanded: false,
        config: { ...stable, viewport },
      });
      view.render(60);
      const draft = view.viewportDraft();
      if (draft !== undefined) height.value = draft.height;
      heights.push(height.value);
    }
    for (let index = 1; index < heights.length; index++) {
      expect(heights[index]).toBeGreaterThanOrEqual(heights[index - 1]!);
    }
    expect(heights.slice(11)).toEqual(Array(19).fill(12));

    const text = new BashView(plainTheme(), {
      model: runningModel(lines.join("\n")),
      expanded: false,
      config: { ...stable, viewport: { previousHeight: () => 12 } },
    }).render(60).join("\n");
    expect(text).toContain("Output");
    expect(text).toContain("row 30");
    expect(text).toContain("earlier output hidden");
    expect(text).not.toMatch(/row 1\b/);
  });

  it("keeps four-digit-free output rows and ANSI colour", () => {
    const text = new BashView(plainTheme(), {
      model: runningModel("\u001b[31mred line\u001b[0m\nplain"),
      expanded: false,
      config: { ...stable, viewport: { previousHeight: () => 0 } },
    }).render(60).join("\n");
    expect(text).toContain("\u001b[31mred line");
    expect(text).toContain("plain");
  });

  it("switches to the existing compact tail on final success and leaves expand alone", () => {
    const height = { value: 12 };
    const viewport = { previousHeight: () => height.value };
    const view = new BashView(plainTheme(), {
      model: { status: "success", command: "run", output: Array.from({ length: 30 }, (_, index) => `row ${index + 1}`).join("\n") },
      expanded: false,
      config: { ...stable, viewport },
    });
    const text = view.render(60).join("\n");
    expect(view.viewportDraft()).toBeUndefined();
    expect(text).toContain("more rows");
    expect(text).toContain("row 30");

    const expanded = new BashView(plainTheme(), {
      model: runningModel(Array.from({ length: 30 }, (_, index) => `row ${index + 1}`).join("\n")),
      expanded: true,
      config: { ...stable, viewport },
    });
    expect(expanded.render(60).join("\n")).toContain("row 1");
    expect(expanded.viewportDraft()).toBeUndefined();
  });

  it("moves the omission hint into the footer when capacity is one", () => {
    const rows = new BashView(plainTheme(), {
      model: runningModel("one\ntwo\nthree"),
      expanded: false,
      config: { ...stable, outputRows: 1, viewport: { previousHeight: () => 0 } },
    }).render(60);
    expect(rows.join("\n")).toContain("three");
    expect(rows.at(-1)).toContain("earlier output hidden");
  });
});
