import { describe, expect, it } from "vitest";

import { displayWidth } from "../../src/core/ansi.ts";
import { plainTheme } from "../../src/core/theme.ts";
import { TreeList, type TreeNode } from "../../src/components/tree-list.ts";

const nodes: readonly TreeNode[] = [
  {
    id: "group",
    label: "Group",
    selectable: false,
    children: [
      { id: "member-a", label: "same label" },
      { id: "member-b", label: "same label" },
    ],
  },
];

describe("TreeList", () => {
  it("[G03] keeps the original line layout when no selection is configured", () => {
    const list = new TreeList(plainTheme(), { nodes });
    expect(list.render(40)).toEqual([
      "└─ ▾ Group",
      "   ├─   same label",
      "   └─   same label",
    ]);
    expect(list.renderRows(40).rows).toEqual([undefined, "member-a", "member-b"]);
  });

  it("[G03] marks the selected node by stable id even with duplicate labels", () => {
    const list = new TreeList(plainTheme(), { nodes, selectedId: "member-b" });
    const render = list.renderRows(40);
    expect(render.rows).toEqual([undefined, "member-a", "member-b"]);
    expect(render.lines[1]?.startsWith("  ")).toBe(true);
    expect(render.lines[2]?.startsWith("› ")).toBe(true);
    expect(render.lines[2]).toContain("same label");
  });

  it("[G03] never maps group titles or overflow rows to a member", () => {
    const list = new TreeList(plainTheme(), { nodes, selectedId: "member-a", maxLines: 2 });
    const render = list.renderRows(40);
    expect(render.lines).toHaveLength(2);
    expect(render.rows).toEqual([undefined, undefined]);
    expect(render.lines[1]).toBe("…");
  });

  it("[G03] collapse hides children from lines and row mapping", () => {
    const list = new TreeList(plainTheme(), { nodes, selectedId: "member-a", collapsed: new Set(["group"]) });
    const render = list.renderRows(40);
    expect(render.lines).toHaveLength(1);
    expect(render.rows).toEqual([undefined]);
  });

  it("[G03] keeps every line within the requested width", () => {
    for (const width of [0, 1, 2, 10, 20, 40]) {
      const lines = new TreeList(plainTheme(), { nodes, selectedId: "member-a" }).render(width);
      if (width === 0) expect(lines).toEqual([]);
      for (const line of lines) expect(displayWidth(line)).toBeLessThanOrEqual(width);
    }
  });
});

describe("[G03] TreeList meta", () => {
  it("right-aligns node meta without changing row identity", () => {
    const list = new TreeList(plainTheme(), { nodes: [{ id: "a", label: "Task", meta: "1/1" }], selectedId: "a" });
    const render = list.renderRows(20);
    expect(render.rows).toEqual(["a"]);
    expect(displayWidth(render.lines[0] ?? "")).toBeLessThanOrEqual(20);
    expect(render.lines[0]?.endsWith("1/1")).toBe(true);
    expect(render.lines[0]?.startsWith("› └─   Task")).toBe(true);
  });
});

describe("[UX02] TreeList selected focus", () => {
  it("keeps default accent selection when selectedActive is omitted", () => {
    const tones: string[] = [];
    const theme = { fg: (tone: string, text: string) => { tones.push(tone); return text; }, bold: (text: string) => text };
    new TreeList(theme as never, { nodes, selectedId: "member-b" }).render(40);
    expect(tones).toContain("accent");
  });

  it("uses text tone for a selected row while another pane owns focus", () => {
    const tones: string[] = [];
    const theme = { fg: (tone: string, text: string) => { tones.push(tone); return text; }, bold: (text: string) => text };
    new TreeList(theme as never, { nodes, selectedId: "member-b", selectedActive: false }).render(40);
    expect(tones).toContain("text");
  });
});

describe("[UX04] TreeList label-first", () => {
  it("keeps meta-first output by default", () => {
    const list = new TreeList(plainTheme(), { nodes: [{ id: "a", label: "quality-reviewer", meta: "very-long-meta-value" }] });
    expect(list.render(40)[0]).toContain("quality");
  });

  it("reserves identity width before truncating meta", () => {
    const line = new TreeList(plainTheme(), { nodes: [{ id: "a", label: "quality-reviewer", meta: "0:04 · ~37.9k · model" }], labelFirst: true }).render(40)[0] ?? "";
    expect(line).toContain("quality-reviewer");
    expect(line).not.toContain("· model");
  });
});

describe("[UX02] TreeList segmented label tone", () => {
  it("can preserve trusted ANSI in the selected row", () => {
    const theme = { fg: (tone: string, text: string) => `<${tone}>${text}</${tone}>`, bold: (text: string) => text };
    const label = `<success>✓</success> succeeded`;
    const line = new TreeList(theme as never, { nodes: [{ id: "a", label }], selectedId: "a", preserveLabelTone: true }).render(80)[0] ?? "";
    expect(line).toContain("<success>✓</success>");
    expect(line).not.toContain("<accent>");
  });
});
