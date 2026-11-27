import { describe, expect, it } from "vitest";

import { displayWidth } from "../../src/core/ansi.ts";
import { plainTheme, type UiTheme } from "../../src/core/theme.ts";
import { Panel, type Renderable } from "../../src/components/panel.ts";

function body(lines: string[]): Renderable {
  return { render: (width: number) => lines.map((line) => line.slice(0, width)) };
}

function colorTheme(): UiTheme {
  return {
    fg: (tone, text) => `\x1b[38;5;${tone === "error" ? 203 : 81}m${text}\x1b[0m`,
    bold: (text) => `\x1b[1m${text}\x1b[0m`,
  };
}

describe("Panel frame", () => {
  it("uses structured header parts instead of the legacy title", () => {
    const text = new Panel(plainTheme(), {
      title: "Legacy",
      frame: { header: [{ text: "Read" }, { text: "src/index.ts" }] },
      children: [body(["content"])],
    }).render(60).join("\n");

    expect(text).toContain("Read · src/index.ts");
    expect(text).not.toContain("Legacy");
  });

  it("treats an explicit empty header as no title", () => {
    const panel = new Panel(plainTheme(), {
      title: "Legacy",
      titleRight: "right",
      frame: { header: [], headerRight: [] },
      children: [body(["content"])],
    });
    const first = panel.render(40)[0] ?? "";
    expect(first).toBe("╭" + "─".repeat(38) + "╮");
  });

  it("falls back to the legacy title when frame header is undefined", () => {
    const text = new Panel(plainTheme(), {
      title: "Bash",
      titleRight: "running",
      frame: { footer: [{ text: "✓" }] },
      children: [body(["x"])],
    }).render(40).join("\n");

    expect(text).toContain("Bash");
    expect(text).toContain("running");
  });

  it("embeds footer labels in the bottom border without adding a row", () => {
    const lines = new Panel(plainTheme(), {
      frame: { footer: [{ text: "✓" }, { text: "2.8s" }] },
      children: [body(["x"])],
    }).render(40);

    expect(lines).toHaveLength(3);
    expect(lines.at(-1)).toContain("✓ · 2.8s");
    expect(lines.at(-1)?.startsWith("╰")).toBe(true);
    expect(lines.at(-1)?.endsWith("╯")).toBe(true);
    for (const line of lines) expect(displayWidth(line)).toBe(40);
  });

  it("supports left-aligned footers", () => {
    const bottom = new Panel(plainTheme(), {
      frame: { footer: [{ text: "done" }], footerAlign: "left" },
      children: [body(["x"])],
    }).render(20).at(-1) ?? "";

    expect(bottom.startsWith("╰ done ─")).toBe(true);
  });

  it("renders named section dividers and replaces children", () => {
    const lines = new Panel(plainTheme(), {
      children: [body(["legacy body"])],
      frame: {
        sections: [
          { children: [body(["$ pnpm test"])] },
          { label: "Output", children: [body(["Tests 128 passed"])] },
        ],
      },
    }).render(46);

    const text = lines.join("\n");
    expect(text).toContain("$ pnpm test");
    expect(text).toContain("Tests 128 passed");
    expect(text).not.toContain("legacy body");
    const divider = lines.find((line) => line.includes("Output"));
    expect(divider?.startsWith("├─ Output ─")).toBe(true);
    expect(divider?.endsWith("┤")).toBe(true);
    for (const line of lines) expect(displayWidth(line)).toBe(46);
  });

  it("skips empty sections and their dividers", () => {
    const text = new Panel(plainTheme(), {
      frame: {
        sections: [
          { label: "Command", children: [body([])] },
          { label: "Output", children: [body(["kept"])] },
        ],
      },
      children: [],
    }).render(30).join("\n");

    expect(text).not.toContain("Command");
    expect(text).toContain("Output");
    expect(text).toContain("kept");
  });

  it("keeps high-priority labels and drops low-priority ones under width pressure", () => {
    const text = new Panel(plainTheme(), {
      frame: {
        header: [
          { text: "Edit", priority: 10 },
          { text: "src/very/long/path/to/file.ts", priority: 5, truncate: "middle" },
          { text: "untrusted-meta", priority: 0 },
        ],
      },
      children: [body(["x"])],
    }).render(30).join("\n");

    const top = text.split("\n")[0] ?? "";
    expect(top).toContain("Edit");
    expect(top).toContain("file.ts");
    expect(top).not.toContain("untrusted-meta");
    expect(displayWidth(top)).toBe(30);
  });

  it("sanitizes labels and applies tone after sanitization", () => {
    const panel = new Panel(colorTheme(), {
      frame: { header: [{ text: "\x1b]8;;x\x07Read\x1b]8;;\x07", tone: "error" }] },
      children: [body(["x"])],
    });
    const top = panel.render(30)[0] ?? "";

    expect(top).toContain("Read");
    expect(top).not.toContain("\x07");
    expect(top).not.toContain("]8;;");
    expect(top).toContain("\x1b[38;5;203mRead\x1b[0m");
  });

  it("applies borderTone to the frame and footer glyphs", () => {
    const panel = new Panel(colorTheme(), {
      frame: { borderTone: "error", footer: [{ text: "failed", tone: "error" }] },
      children: [body(["x"])],
    });
    const text = panel.render(30).join("\n");

    expect(text).toContain("\x1b[38;5;203m╭");
    expect(text).toContain("\x1b[38;5;203mfailed");
  });

  it("stays within cell width for tiny widths, CJK and combining labels", () => {
    const panel = new Panel(plainTheme(), {
      frame: {
        header: [{ text: "读取: src/中文/文件.ts", truncate: "middle" }],
        headerRight: [{ text: "21–24" }],
        footer: [{ text: "✓ · 1.2s" }],
        sections: [{ label: "输出", children: [body(["中文内容 e\u0301"])] }],
      },
      children: [],
    });

    for (const width of [0, 1, 2, 3, 4, 5, 10, 20, 40, 80, 120, 240]) {
      for (const line of panel.render(width)) expect(displayWidth(line)).toBeLessThanOrEqual(width);
    }
    expect(panel.render(0)).toEqual([]);
  });

  it("renders sections with configured padding without double padding", () => {
    const lines = new Panel(plainTheme(), {
      paddingX: 1,
      frame: { sections: [{ label: "Output", children: [body(["abc"])] }] },
      children: [],
    }).render(20);

    const content = lines.find((line) => line.includes("abc")) ?? "";
    expect(content.startsWith("│ abc")).toBe(true);
    expect(lines.every((line) => displayWidth(line) === 20)).toBe(true);
  });

  it("degrades to borderless when the inner width cannot hold content", () => {
    const lines = new Panel(plainTheme(), {
      paddingX: 3,
      frame: { header: [{ text: "T" }], footer: [{ text: "F" }], sections: [{ children: [body(["x"])] }] },
      children: [],
    }).render(3);

    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(displayWidth(line)).toBeLessThanOrEqual(3);
  });
});

describe("Panel frame cache", () => {
  function countingChild(counter: { calls: number }): Renderable {
    return {
      render: (width: number) => {
        counter.calls++;
        return ["x".repeat(Math.max(0, width - 2))];
      },
    };
  }

  it("computes the frame once per width and revision", () => {
    const counter = { calls: 0 };
    const panel = new Panel(plainTheme(), {
      frame: { header: [{ text: "A" }], footer: [{ text: "B" }], sections: [{ children: [countingChild(counter)] }] },
      children: [],
    });

    expect(panel.render(40)).toBe(panel.render(40));
    expect(counter.calls).toBe(1);

    panel.render(41);
    expect(counter.calls).toBe(2);
  });

  it("invalidates on props, theme and explicit invalidate", () => {
    const counter = { calls: 0 };
    const panel = new Panel(plainTheme(), {
      frame: { sections: [{ children: [countingChild(counter)] }] },
      children: [],
    });
    panel.render(40);

    panel.setProps({ frame: { footer: [{ text: "done" }], sections: [{ children: [countingChild(counter)] }] } });
    panel.render(40);
    expect(counter.calls).toBe(2);

    panel.setTheme(colorTheme());
    panel.render(40);
    expect(counter.calls).toBe(3);

    panel.invalidate();
    panel.render(40);
    expect(counter.calls).toBe(4);
  });
});

describe("Panel frame edge allocations", () => {
  it("keeps the top border within width with a right-only header", () => {
    for (const width of [2, 3, 4, 5, 10, 20, 40]) {
      const lines = new Panel(plainTheme(), {
        frame: { header: [], headerRight: [{ text: "R".repeat(90) }] },
        children: [body(["x"])],
      }).render(width);
      if (width >= 10) expect(lines[0]).toContain("R");
      for (const line of lines) {
        expect(displayWidth(line)).toBeLessThanOrEqual(width);
        if (width >= 5) expect(displayWidth(line)).toBe(width);
      }
    }
  });

  it("keeps the top border within width with frame plus a long legacy titleRight", () => {
    const lines = new Panel(plainTheme(), {
      titleRight: "✓ · 2.8s · running · meta meta meta",
      frame: { footer: [{ text: "done" }] },
      children: [body(["x"])],
    }).render(20);

    expect(lines[0]).toContain("✓");
    for (const line of lines) expect(displayWidth(line)).toBe(20);
  });

  it("right-aligns a borderless headerRight", () => {
    const lines = new Panel(plainTheme(), {
      border: "none",
      frame: { headerRight: [{ text: "✓" }] },
      children: [body(["x"])],
    }).render(10);

    expect(lines[0]).toBe("         ✓");
  });
});
