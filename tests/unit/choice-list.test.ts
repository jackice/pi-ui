import { describe, expect, it } from "vitest";

import { displayWidth } from "../../src/core/ansi.ts";
import { plainTheme, type Tone, type UiTheme } from "../../src/core/theme.ts";
import { ChoiceListView, type ChoiceListItem, type ChoiceListProps } from "../../src/views/choice-list.ts";

const items: readonly ChoiceListItem[] = [
  { id: "wrapped", label: "Attach as a wrapped block", description: "Wrap text with boundaries, collapsed" },
  { id: "local-file", label: "Attach as local file", description: "Save as a file; agent reads on demand" },
  { id: "inline", label: "Paste inline", description: "Use native collapsed paste" },
  { id: "editable", label: "Insert as editable text", description: "Insert full text into editor" },
];

const compactItems: readonly ChoiceListItem[] = [
  { id: "wrapped", label: "Wrapped block" },
  { id: "local-file", label: "Local file" },
  { id: "inline", label: "Paste inline" },
  { id: "editable", label: "Editable text" },
];

function props(overrides: Partial<ChoiceListProps> = {}): ChoiceListProps {
  return {
    title: "Pasted 153 lines",
    metadata: "8.0 KiB",
    items,
    selectedId: "wrapped",
    help: "↑↓ Select · Enter Confirm · Esc Paste inline",
    ...overrides,
  };
}

function fits(lines: readonly string[], width: number): void {
  for (const line of lines) expect(displayWidth(line)).toBeLessThanOrEqual(width);
}

function recordingTheme(): { theme: UiTheme; calls: { fg: [Tone, string][]; bold: string[] } } {
  const calls: { fg: [Tone, string][]; bold: string[] } = { fg: [], bold: [] };
  return {
    theme: {
      fg(tone, text) {
        calls.fg.push([tone, text]);
        return `\u001b[38;5;${tone === "accent" ? 81 : tone === "muted" ? 245 : tone === "border" ? 240 : 255}m${text}\u001b[0m`;
      },
      bold(text) {
        calls.bold.push(text);
        return `\u001b[1m${text}\u001b[0m`;
      },
    },
    calls,
  };
}

describe("ChoiceListView", () => {
  it("V01: standard layout is exactly the 11-row menu with single rounded frame", () => {
    const lines = new ChoiceListView(plainTheme(), props()).render(80);
    expect(lines).toHaveLength(11);
    expect(lines[0]).toBe("╭─ Pasted 153 lines · 8.0 KiB " + "─".repeat(49) + "╮");
    expect(lines[1]).toBe("│ › Attach as a wrapped block" + " ".repeat(49) + " │");
    expect(lines[2]).toBe("│   Wrap text with boundaries, collapsed" + " ".repeat(38) + " │");
    expect(lines[3]).toBe("│   Attach as local file" + " ".repeat(54) + " │");
    expect(lines[4]).toBe("│   Save as a file; agent reads on demand" + " ".repeat(37) + " │");
    expect(lines[5]).toBe("│   Paste inline" + " ".repeat(62) + " │");
    expect(lines[6]).toBe("│   Use native collapsed paste" + " ".repeat(48) + " │");
    expect(lines[7]).toBe("│   Insert as editable text" + " ".repeat(51) + " │");
    expect(lines[8]).toBe("│   Insert full text into editor" + " ".repeat(46) + " │");
    expect(lines[9]).toBe("│ ↑↓ Select · Enter Confirm · Esc Paste inline" + " ".repeat(32) + " │");
    expect(lines[10]).toBe("╰" + "─".repeat(78) + "╯");
    for (const line of lines) expect(displayWidth(line)).toBe(80);
    expect(lines.join("\n").match(/╭|╮|╰|╯/g)).toEqual(["╭", "╮", "╰", "╯"]);
  });

  it("V02: selected item uses accent bold and marker; descriptions stay muted", () => {
    const { theme, calls } = recordingTheme();
    const lines = new ChoiceListView(theme, props()).render(80);
    expect(lines[1]).toContain("\u001b[38;5;81m›\u001b[0m");
    expect(lines[1]).toContain("\u001b[1mAttach as a wrapped block\u001b[0m");
    expect(lines[2]).toContain("\u001b[38;5;245mWrap text with boundaries, collapsed\u001b[0m");
    expect(calls.bold).toContain("Attach as a wrapped block");
    expect(calls.fg.some(([tone, text]) => tone === "muted" && text === "Wrap text with boundaries, collapsed")).toBe(true);
    for (const line of lines) expect(line).not.toMatch(/\u001b\[(?:4[0-7]|10[0-7]);/);
  });

  it.each([40, 80, 120, 160])("V08: standard layout stays in width at %i columns", (width) => {
    const lines = new ChoiceListView(plainTheme(), props()).render(width);
    expect(lines).toHaveLength(11);
    fits(lines, width);
    expect(lines[0]).toContain("Pasted 153 lines · 8.0 KiB");
    expect(lines[9]).toContain("Esc");
    expect(lines[9]).toContain("Enter");
    if (width >= 80) expect(lines[9]).toContain("↑↓ Select · Enter Confirm · Esc Paste inline");
  });

  it("V08: compact 24–39 columns uses one-line options without descriptions", () => {
    const lines = new ChoiceListView(plainTheme(), props({ items: compactItems })).render(24);
    expect(lines).toHaveLength(7);
    fits(lines, 24);
    expect(lines[0]?.startsWith("╭")).toBe(true);
    expect(lines[0]).toContain("Pasted 153 lines");
    expect(lines[1]).toContain("› Wrapped block");
    expect(lines.join("\n")).not.toContain("Wrap text with boundaries");
    expect(lines.at(-2)).toContain("↑↓ Enter Esc");
    expect(lines.at(-1)?.startsWith("╰")).toBe(true);
  });

  it.each([0, 1, 23])("UI01: tiny width %i never throws and stays bounded", (width) => {
    const lines = new ChoiceListView(plainTheme(), props({ items: compactItems })).render(width);
    if (width === 0) expect(lines).toEqual([]);
    else {
      expect(lines).toHaveLength(1);
      fits(lines, width);
      expect(lines[0]).not.toContain("\n");
    }
  });

  it("UI01/UI02: tiny width prioritizes current short label and has no paste business prefix", () => {
    const local = new ChoiceListView(plainTheme(), props({ items: compactItems, selectedId: "local-file" })).render(23);
    expect(local).toHaveLength(1);
    fits(local, 23);
    expect(local[0]).not.toContain("Paste:");
    expect(local[0]?.startsWith("Local file")).toBe(true);
    expect(local[0]).toContain("Enter");
    const editable = new ChoiceListView(plainTheme(), props({ items: compactItems, selectedId: "editable" })).render(19);
    expect(editable[0]?.startsWith("Editable text")).toBe(true);
    fits(editable, 19);
    const narrow = new ChoiceListView(plainTheme(), props({ items: compactItems, selectedId: "local-file" })).render(10);
    expect(narrow[0]?.startsWith("Local")).toBe(true);
    fits(narrow, 10);
  });

  it("UI01/UI02: width 39 stays compact and width 40 switches to standard", () => {
    const compact = new ChoiceListView(plainTheme(), props({ items: compactItems })).render(39);
    const standard = new ChoiceListView(plainTheme(), props()).render(40);
    expect(compact).toHaveLength(7);
    expect(compact.join("\n")).not.toContain("Wrap text with boundaries");
    expect(standard).toHaveLength(11);
    expect(standard.join("\n")).toContain("Wrap text with boundaries");
    fits(compact, 39);
    fits(standard, 40);
  });

  it("V09: viewportRows selects height-safe layouts without invisible focus", () => {
    const make = (viewportRows: number) => new ChoiceListView(
      plainTheme(),
      props({ items: viewportRows >= 11 ? items : compactItems, viewportRows }),
    ).render(80);
    expect(make(0)).toEqual([]);
    expect(make(1)).toHaveLength(1);
    expect(make(2)).toHaveLength(2);
    expect(make(2)[0]).toContain("Wrapped block");
    expect(make(2)[1]).toContain("Esc");
    expect(make(3)).toHaveLength(3);
    expect(make(3)[0]).toContain("Pasted 153 lines");
    expect(make(3)[1]).toContain("Wrapped block");
    expect(make(3)[2]).toContain("Esc");
    expect(make(6)).toHaveLength(6);
    expect(make(7)).toHaveLength(7);
    expect(make(7)[0]?.startsWith("╭")).toBe(true);
    expect(make(10)).toHaveLength(7);
    expect(make(11)).toHaveLength(11);
    for (const height of [1, 2, 3, 6, 7, 10, 11]) fits(make(height), 80);
  });

  it("UI03: moves selectedId deterministically and keeps focus visible in a bounded viewport", () => {
    const view = new ChoiceListView(plainTheme(), props({ viewportRows: 6 }));
    const first = view.render(40);
    expect(first.join("\n")).toContain("› Attach as a wrapped block");
    view.setProps({ selectedId: "editable" });
    const second = view.render(40);
    expect(second).not.toBe(first);
    expect(second.join("\n")).toContain("› Insert as editable text");
    expect(displayWidth(second[0] ?? "")).toBeLessThanOrEqual(40);
    view.setProps({ selectedId: "does-not-exist" });
    expect(view.render(40).join("\n")).toContain("› Attach as a wrapped block");
  });

  it("UI03: cache invalidates on props, theme and width changes", () => {
    const view = new ChoiceListView(plainTheme(), props());
    const a = view.render(80);
    expect(view.render(80)).toBe(a);
    view.setProps({ selectedId: "local-file" });
    const b = view.render(80);
    expect(b).not.toBe(a);
    expect(b.join("\n")).toContain("› Attach as local file");
    view.setTheme({ fg: (_tone, text) => `X${text}`, bold: (text) => text });
    expect(view.render(80).join("\n")).toContain("XAttach as local file");
    view.invalidate();
    expect(() => view.render(39)).not.toThrow();
    expect(view.render(0)).toEqual([]);
  });

  it("UI04/UI05: sanitizes untrusted ANSI and keeps CJK, emoji and combining graphemes in width", () => {
    const evil: ChoiceListItem[] = [
      { id: "a", label: "\u001b]8;;https://evil.example\u0007中文👨‍👩‍👧‍👦e\u0301\u001b[31mRed", description: "说明\u001b[2J" },
      ...compactItems.slice(1),
    ];
    const lines = new ChoiceListView(plainTheme(), props({ items: evil })).render(40);
    fits(lines, 40);
    const output = lines.join("\n");
    expect(output).not.toContain("\u0007");
    expect(output).not.toContain("[31m");
    expect(output).not.toContain("evil.example");
    expect(output).toContain("中文");
    expect(output).toContain("👨‍👩‍👧‍👦");
  });

  it("UI07/ASCII: hides icons and uses ASCII markers/help", () => {
    const withIcon: ChoiceListItem[] = [{ id: "wrapped", label: "Wrapped block", icon: "◆" }, ...compactItems.slice(1)];
    const unicode = new ChoiceListView(plainTheme(), props({ items: withIcon })).render(80);
    expect(unicode.join("\n")).toContain("◆ Wrapped block");
    const ascii = new ChoiceListView(plainTheme(), props({ items: withIcon, ascii: true })).render(80);
    const text = ascii.join("\n");
    expect(text).not.toContain("◆");
    expect(text).toContain("> Wrapped block");
    expect(text).toContain("Up/Down Select · Enter Confirm · Esc Paste inline");
    expect(text).not.toContain("↑↓");
  });

  it("rejects duplicate or empty ids and handles empty item lists", () => {
    expect(() => new ChoiceListView(plainTheme(), props({ items: [{ id: "a", label: "A" }, { id: "a", label: "B" }] }))).toThrow();
    expect(() => new ChoiceListView(plainTheme(), props({ items: [{ id: "", label: "A" }] }))).toThrow();
    const empty = new ChoiceListView(plainTheme(), props({ items: [], selectedId: "x" })).render(40);
    fits(empty, 40);
    expect(empty.join("\n")).toContain("No options");
    expect(empty.join("\n")).toContain("Esc");
  });

  it("clamps metadata and sanitizes title before styling", () => {
    const lines = new ChoiceListView(plainTheme(), props({
      title: "\u001b[31mPasted\u001b[0m\n153 lines",
      metadata: "8.0 KiB",
    })).render(40);
    fits(lines, 40);
    expect(lines[0]).not.toContain("[31m");
    expect(lines[0]).not.toContain("\n");
    expect(lines[0]).toContain("Pasted 153 lines · 8.0 KiB");
  });

  it("R10: 窄屏默认帮助不含业务语义，调用方可通过 compactHelp 提供业务文案", () => {
    const generic = new ChoiceListView(plainTheme(), props({
      help: "↑↓ Select · Enter Confirm · Esc Cancel",
    })).render(40);
    const helpLine = generic.at(-2) ?? "";
    expect(helpLine).not.toContain("Inline");
    expect(helpLine).not.toContain("Paste");
    expect(helpLine).toContain("Esc");
    const custom = new ChoiceListView(plainTheme(), props({
      help: "↑↓ Select · Enter Confirm · Esc Paste inline",
      compactHelp: "↑↓ Select · Enter · Esc Inline",
    })).render(40);
    expect(custom.join("\n")).toContain("Esc Inline");
  });
});
