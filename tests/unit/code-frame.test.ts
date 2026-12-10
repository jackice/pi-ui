import { describe, expect, it } from "vitest";

import { CodeFrame } from "../../src/components/code-frame.ts";
import { displayWidth } from "../../src/core/ansi.ts";
import { plainTheme } from "../../src/core/theme.ts";
import type { DiffHunk, DiffKind } from "../../src/diff/types.ts";

const DIM = "\x1b[2m";
const DIM_OFF = "\x1b[22m";

function highlighted(content: string, kind: DiffKind = "added"): DiffHunk {
  return {
    oldStart: 1,
    oldLines: kind === "added" ? 0 : 1,
    newStart: 1,
    newLines: kind === "added" ? 1 : 0,
    lines: [kind === "added" ? { kind, newLine: 1, content } : { kind, oldLine: 1, content }],
  };
}

function renderRow(content: string, props: { indentGuides?: boolean; tabWidth?: number } = {}, width = 40): string {
  const [row] = new CodeFrame(plainTheme(), { hunks: [highlighted(content)], ...props }).render(width);
  return row!;
}

describe("CodeFrame 缩进标记", () => {
  it("前导 Tab 画成弱化箭头，并按 tab stop 补齐", () => {
    const arrow = `${DIM}→   ${DIM_OFF}`;
    expect(renderRow("\t\tx")).toBe(`1 │ + ${arrow}${arrow}x`);
  });

  it("行内 Tab 展开为空格，不画箭头", () => {
    expect(renderRow("a\tb")).toBe("1 │ + a   b");
  });

  it("空格缩进只在 indentGuides 开启时画弱化参考线", () => {
    expect(renderRow("    x")).toBe("1 │ +     x");
    expect(renderRow("    x", { indentGuides: true })).toBe(
      `1 │ + ${DIM}·${DIM_OFF} ${DIM}·${DIM_OFF} x`,
    );
  });

  it("空格后接 Tab 时箭头的 tab stop 从当前列继续", () => {
    expect(renderRow("  \tx", { indentGuides: true })).toBe(
      `1 │ + ${DIM}·${DIM_OFF} ${DIM}→ ${DIM_OFF}x`,
    );
  });

  it("窄宽度下按显示列截断，不泄漏原始 Tab", () => {
    const rows = new CodeFrame(plainTheme(), { hunks: [highlighted("\t\t\t中文内容很长")] }).render(16);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(displayWidth(row)).toBeLessThanOrEqual(16);
      expect(row).not.toContain("\t");
    }
  });
});
