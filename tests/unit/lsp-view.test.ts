import { describe, expect, it } from "vitest";
import { displayWidth } from "../../src/core/ansi.js";
import { plainTheme } from "../../src/core/theme.js";
import { LspView, type LspViewModel } from "../../src/views/lsp.js";

function model(overrides: Partial<LspViewModel> = {}): LspViewModel {
  return {
    kind: "locations",
    title: "lsp definition",
    action: "definition",
    toolStatus: "success",
    locations: [{ path: "src/main.ts", line: 1, column: 7 }],
    ...overrides,
  } as LspViewModel;
}

function renders(view: LspView, widths: number[]): void {
  for (const width of widths) {
    const lines = view.render(width);
    for (const line of lines) {
      expect(displayWidth(line)).toBeLessThanOrEqual(width);
      expect(line).not.toMatch(/[\u001B\u009B]/);
      expect(line).not.toMatch(/[\u202A-\u202E\u2066-\u2069]/);
    }
  }
}

describe("LspView", () => {
  it("renders all variants within widths", () => {
    const variants: LspViewModel[] = [
      model(),
      model({ kind: "hover", text: "string\nmore" }),
      model({ kind: "symbols", symbols: [{ name: "main", kind: "function", path: "a.ts", line: 1, column: 1, depth: 1 }] }),
      model({
        kind: "diagnostics",
        diagnostics: [
          {
            path: "a.ts",
            line: 2,
            column: 3,
            severity: "error",
            code: "E1",
            message: "bad",
            freshness: "fresh",
          },
        ],
      }),
      model({ kind: "server-status", servers: [{ label: "typescript", state: "READY" }] }),
      model({ kind: "message", message: "reloaded", tone: "muted" }),
    ];
    for (const variant of variants) {
      const view = new LspView(plainTheme(), { model: variant });
      for (const width of [20, 40, 80, 120, 240]) renders(view, [width]);
    }
  });

  it("handles width 0/1/2 without throwing", () => {
    const view = new LspView(plainTheme(), { model: model() });
    for (const width of [0, 1, 2]) expect(() => view.render(width)).not.toThrow();
  });

  it("sanitizes ANSI, OSC, bidi and CJK safely", () => {
    const dangerous = "\u001B[31mred\u001B[0m\u001B]0;title\u0007 \u202Eevil \u4f60\u597d \u{1F600}";
    const view = new LspView(plainTheme(), {
      model: model({ kind: "hover", text: dangerous }),
    });
    const lines = view.render(40).join("\n");
    expect(lines).toContain("red");
    expect(lines).toContain("你好");
    expect(lines).not.toContain("\u001B");
    expect(lines).not.toContain("\u0007");
    expect(lines).not.toContain("\u202E");
    renders(view, [20, 40, 80]);
  });

  it("collapses long results and expands with an omission marker", () => {
    const locations = Array.from({ length: 30 }, (_, index) => ({
      path: `src/file${index}.ts`,
      line: index + 1,
      column: 1,
    }));
    const collapsed = new LspView(plainTheme(), { model: model({ locations }) }).render(80).join("\n");
    expect(collapsed).toContain("more");
    const expanded = new LspView(plainTheme(), { model: model({ locations }), expanded: true }).render(80).join("\n");
    expect(expanded).toContain("src/file29.ts");
  });

  it("shows truncation and notice without fabricating data", () => {
    const view = new LspView(plainTheme(), {
      model: model({
        notice: "server is pending",
        truncation: { truncated: true, shown: 2, unknownTotal: true },
      }),
    });
    const text = view.render(80).join("\n");
    expect(text).toContain("server is pending");
    expect(text).toContain("unknown total");
  });

  it("marks non-fresh diagnostics", () => {
    const view = new LspView(plainTheme(), {
      model: model({
        kind: "diagnostics",
        diagnostics: [
          { path: "a.ts", line: 1, column: 1, severity: "warning", message: "x", freshness: "unverified" },
        ],
      }),
    });
    expect(view.render(80).join("\n")).toContain("[unverified]");
  });
});
