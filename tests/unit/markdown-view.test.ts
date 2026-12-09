import { describe, expect, it } from "vitest";

import { displayWidth } from "../../src/core/ansi.ts";
import { plainTheme } from "../../src/core/theme.ts";
import { MarkdownView, renderMarkdown } from "../../src/components/markdown-view.ts";

describe("[G11] MarkdownView", () => {
  it("renders headings, lists, quotes and inline markers", () => {
    const lines = renderMarkdown("# Title\n\n- item **bold**\n> quote `code`", 40, plainTheme());
    expect(lines).toContain("Title");
    expect(lines).toContain("• item bold");
    expect(lines).toContain("│ quote code");
    expect(lines.join("\n")).not.toMatch(/\*\*|`/u);
  });

  it("fences safe code and closes an unterminated fence", () => {
    const lines = renderMarkdown("```ts\nconst x = 1;\n```", 40, plainTheme());
    expect(lines[0]).toContain("┌─ ts");
    expect(lines.some((line) => line.includes("const x = 1;"))).toBe(true);
    expect(lines.at(-1)).toContain("└──");
    const open = renderMarkdown("```\nunclosed", 40, plainTheme());
    expect(open.at(-1)).toContain("└──");
  });

  it("keeps HTML and unknown syntax as sanitized text", () => {
    const lines = renderMarkdown("<script>alert(1)</script>\n**unclosed", 60, plainTheme());
    const text = lines.join("\n");
    expect(text).toContain("<script>alert(1)</script>");
    expect(text).toContain("unclosed");
  });

  it("strips ANSI, OSC and bidi controls and never exceeds width", () => {
    const view = new MarkdownView(plainTheme(), { markdown: "\x1b[31mred\x1b[0m \x1b]8;;x\x07link\x1b]8;;\x07 \u202Erev" });
    for (const width of [0, 1, 2, 20, 40]) {
      const lines = view.render(width);
      if (width === 0) { expect(lines).toEqual([]); continue; }
      for (const line of lines) {
        expect(displayWidth(line)).toBeLessThanOrEqual(width);
        expect(line).not.toContain("\x1b");
        expect(line).not.toContain("\x07");
        expect(line).not.toContain("\u202E");
      }
    }
  });

  it("invalidates on markdown and width changes", () => {
    const view = new MarkdownView(plainTheme(), { markdown: "# old" });
    expect(view.render(20).join("\n")).toContain("old");
    view.setProps({ markdown: "# new" });
    expect(view.render(20).join("\n")).toContain("new");
    expect(view.render(20)).toBe(view.render(20));
  });
});
