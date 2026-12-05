import { describe, expect, it } from "vitest";

import { displayWidth } from "../../src/core/ansi.ts";
import { plainTheme, type UiTheme } from "../../src/core/theme.ts";
import type { Renderable } from "../../src/core/layout.ts";
import { BashView } from "../../src/views/bash.ts";
import { ReadView } from "../../src/views/read.ts";
import { WriteView } from "../../src/views/write.ts";
import { EditView } from "../../src/views/edit.ts";
import { LspView } from "../../src/views/lsp.ts";
import { DebugView } from "../../src/views/debug.ts";
import { AskResultView } from "../../src/views/ask-result.ts";
import { ToolCard } from "../../src/components/tool-card.ts";
import type { EditViewModel } from "../../src/diff/types.ts";

const ANSI_THEME: UiTheme = {
  fg: (tone, text) => `\u001B[38;5;${tone === "error" ? 203 : 81}m${text}\u001B[39m`,
  bold: (text) => `\u001B[1m${text}\u001B[22m`,
};

function editModel(): EditViewModel {
  return {
    status: "success",
    durationMs: 1200,
    files: [{
      path: "src/非常长的目录/组件名称.ts",
      operation: "update",
      status: "success",
      hunks: [{
        oldStart: 1,
        oldLines: 2,
        newStart: 1,
        newLines: 3,
        lines: [
          { kind: "context", oldLine: 1, newLine: 1, content: "const 中文 = '🚀';" },
          { kind: "removed", oldLine: 2, content: "旧值 very-long-identifier" },
          { kind: "added", newLine: 2, content: "新值 very-long-identifier" },
        ],
      }],
      additions: 1,
      deletions: 1,
    }],
  };
}

const CASES: ReadonlyArray<{ name: string; title: string; make: (theme: UiTheme) => Renderable }> = [
  {
    name: "Bash",
    title: "Bash",
    make: (theme) => new BashView(theme, { model: { status: "success", command: "pnpm test 中文 🚀", output: "ok" }, expanded: false }),
  },
  {
    name: "Read",
    title: "Read",
    make: (theme) => new ReadView(theme, {
      model: {
        status: "success", path: "src/中文🚀.ts", source: "native", contentKind: "code",
        lines: [{ text: "const 中文 = '🚀';", number: 1 }],
      },
      expanded: false,
    }),
  },
  {
    name: "Write",
    title: "Write",
    make: (theme) => new WriteView(theme, {
      model: { status: "success", path: "src/中文🚀.ts", content: "const 中文 = '🚀';", argsComplete: true, lineCount: 1 },
      expanded: false,
    }),
  },
  { name: "Edit", title: "Edit", make: (theme) => new EditView(theme, { model: editModel(), expanded: false, layout: "omp" }) },
  {
    name: "LSP",
    title: "LSP",
    make: (theme) => new LspView(theme, {
      model: {
        kind: "diagnostics", title: "LSP", action: "diagnostics", toolStatus: "error",
        diagnostics: [{ path: "src/中文🚀.ts", line: 12, column: 4, severity: "error", message: "类型不匹配 🚀" }],
      },
      expanded: false,
    }),
  },
  {
    name: "Debug",
    title: "Debug",
    make: (theme) => new DebugView(theme, {
      model: {
        kind: "threads", title: "Debug", action: "threads", toolStatus: "success",
        threads: [{ id: 1, name: "主线程 🚀", state: "stopped" }],
      },
      expanded: false,
    }),
  },
  {
    name: "AskResult",
    title: "Ask",
    make: (theme) => new AskResultView(theme, {
      status: "submitted", expanded: true, framed: true,
      questions: [{ id: "q1", question: "选择哪个方案？", answers: [{ kind: "text", text: "方案 A 中文 🚀" }] }],
    }),
  },
  {
    name: "ToolCard",
    title: "Task",
    make: (theme) => new ToolCard(theme, {
      title: "Task", status: "success", meta: ["3 agents", "中文 🚀"],
      sections: [{ title: "Result", rows: ["完成 very-long-result-identifier"] }],
    }),
  },
];

function visible(line: string): string {
  return line.replace(/\u001B\[[0-9;]*m/g, "");
}

describe("Tool view geometry", () => {
  for (const testCase of CASES) {
    for (const theme of [plainTheme(), ANSI_THEME]) {
      it(`${testCase.name} shares frame width and border columns`, () => {
        for (const width of [40, 80, 120, 160, 240]) {
          const lines = testCase.make(theme).render(width);
          expect(lines.length).toBeGreaterThan(0);
          for (const line of lines) expect(displayWidth(line)).toBe(width);
          const first = visible(lines[0]!);
          const last = visible(lines.at(-1)!);
          expect(first.startsWith("╭")).toBe(true);
          expect(first.endsWith("╮")).toBe(true);
          expect(last.startsWith("╰")).toBe(true);
          expect(last.endsWith("╯")).toBe(true);
          expect(visible(lines[0]!).indexOf(testCase.title)).toBe(3);
          expect(visible(lines.at(-1)!).length).toBe(width);
        }
      });
    }

    it(`${testCase.name} stays safe at degenerate widths`, () => {
      const view = testCase.make(plainTheme());
      expect(view.render(0)).toEqual([]);
      for (const width of [1, 2, 3, 8, 39, 40]) {
        const lines = view.render(width);
        for (const line of lines) expect(displayWidth(line)).toBeLessThanOrEqual(width);
      }
    });
  }
});
