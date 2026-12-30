import { describe, expect, it } from "vitest";
import { displayWidth } from "../../src/core/ansi.js";
import { plainTheme, type Tone, type UiTheme } from "../../src/core/theme.js";
import { AskView, type AskDisplayRow, type AskViewModel } from "../../src/views/ask.js";

const question: AskDisplayRow = { key: "q", kind: "heading", text: "Which database should we use?" };
const sqlite: AskDisplayRow = {
  key: "sqlite", kind: "choice", choiceMode: "single", text: "SQLite", description: "Lightweight; local storage",
  focused: true, recommended: true,
};
const postgres: AskDisplayRow = { key: "postgres", kind: "choice", choiceMode: "single", text: "PostgreSQL" };
const other: AskDisplayRow = { key: "other", kind: "choice", choiceMode: "single", text: "Other (custom)" };
const tabs = [{ label: "Database", answered: false }];
const manyTabs = [{ label: "Database", answered: true }, { label: "Tests", answered: false }, { label: "Config", answered: true }];

function action(text: string, focused = false): AskDisplayRow {
  return { key: "action", kind: "action", text, focused };
}

function model(overrides: Partial<AskViewModel> = {}): AskViewModel {
  return {
    title: "Ask", revision: 0, contentRevision: 0, tabs, active: 0,
    rows: [question, sqlite, postgres, other, action("Submit")],
    help: singleHelp,
    viewportRows: 9, scrollOffset: 0, ...overrides,
  };
}

const editor = (text: string, focused = true): AskDisplayRow => ({ key: "draft", kind: "text", text, focused });
const editorHelp = "Ctrl+Enter save · Esc discard · Tab Done · Enter newline";
const singleHelp = "Enter submit · Esc cancel · ↑↓ select · Tab action · 1–4 select · Space toggle · ? discuss · [ ] page";
const editCursor = { rowKey: "draft", graphemeOffset: 3 };
const noteScope: AskDisplayRow = { key: "purpose", kind: "note", text: "Note · SQLite" };
const optionNote: AskDisplayRow = { key: "optionNote:0", kind: "note", text: "Note: Needs WAL" };
const fixture: Record<string, Partial<AskViewModel>> = {
  "initial single": {},
  "selected single": {
    rows: [question, { ...sqlite, selected: true, hasNote: true }, optionNote, postgres, other, action("Submit")],
    help: "Enter submit · Esc cancel · ↑↓ select · Tab action · 1–4 select · Space toggle · n edit note · ? discuss · [ ] page",
  },
  multi: {
    tabs: manyTabs,
    rows: [question, { ...sqlite, choiceMode: "multi", selected: true }, { ...postgres, choiceMode: "multi" },
      { ...other, choiceMode: "multi", selected: true }, action("Next")],
    help: "Enter next · Esc cancel · Space toggle · ↑↓ move · ←→ question · Tab action · n add note · 1–4 select · ? discuss · [ ] page",
  },
  text: {
    rows: [{ ...question, text: "What should we preserve?" }, { ...noteScope, text: "Text" },
      editor("兼容👨‍👩‍👧‍👦旧数据\ne\u0301"), action("Done")],
    help: editorHelp, cursor: editCursor,
  },
  other: {
    rows: [question, { ...noteScope, text: "Other · custom answer" }, editor("Custom option"), action("Done")],
    help: "Enter save · Esc discard · Tab Done", cursor: editCursor,
  },
  note: {
    rows: [question, noteScope, editor("Needs WAL"), action("Done")],
    help: "Enter save · Esc discard · Tab Done · Clear to delete", cursor: editCursor,
  },
  review: {
    tabs: manyTabs, active: "review",
    rows: [question, { key: "selected", kind: "text", text: "SQLite" }, { ...noteScope, text: "Note · SQLite: Needs WAL" },
      { key: "tests", kind: "heading", text: "Which tests?", focused: true }, { key: "unanswered", kind: "text", text: "(unanswered)" },
      { key: "config", kind: "heading", text: "Which config?" }, { key: "custom", kind: "text", text: "Other: preserve old data" },
      action("Submit answers")],
    help: "Enter edit · Esc cancel · Tab submit · ↑↓ move · ← back · ? discuss · [ ] page",
  },
  "discuss editor": {
    tabs: manyTabs, active: "discuss",
    rows: [question, { ...noteScope, text: "Discuss" }, editor("Can we keep both?"), action("Done")],
    help: editorHelp, cursor: editCursor,
  },
  "discuss ready": {
    tabs: manyTabs, active: "discuss",
    rows: [question, { ...noteScope, text: "Discuss" }, editor("Can we keep both?", false), action("Send Discuss", true)],
    help: "Enter send · Esc back · ? edit",
  },
  error: {
    error: "Choose at least one option.", rows: [question, { ...sqlite, focused: false }, postgres, other, action("Submit", true)],
  },
};

const CURSOR = "\u001b_pi:c\u0007";

function text(lines: readonly string[]): string {
  return lines.map((line) => line.replaceAll(CURSOR, "").trimEnd()).join("\n");
}

function requireFit(lines: readonly string[], width: number): void {
  for (const line of lines) expect(displayWidth(line)).toBeLessThanOrEqual(width);
}

describe("AskView", () => {
  it.each(Object.entries(fixture))("A14/ui-state: %s", (_name, overrides) => {
    const frame = new AskView(plainTheme(), model(overrides)).render(80);
    requireFit(frame, 80);
    expect(text(frame)).toMatchSnapshot();
  });

  it("U03 默认内容视口上限为 10 行，避免常见终端出现过多空白", () => {
    expect(AskView.contentRows(80, 18)).toBe(10);
    expect(AskView.contentRows(120, 34)).toBe(10);
    expect(AskView.contentRows(80, 12)).toBe(8);
    expect(AskView.contentRows(40, 6)).toBe(2);
  });

  it.each([[40, 6], [80, 18], [120, 34], [240, 54]] as const)(
    "A14/ui-layout B09/ui-height: keeps operation, content and error slots fixed at %i columns / %i available rows",
    (width, availableRows) => {
      const view = new AskView(plainTheme(), model());
      const viewportRows = AskView.contentRows(width, availableRows);
      for (const [contentRevision, overrides] of Object.values(fixture).entries()) {
        view.setProps(model({ ...overrides, viewportRows, contentRevision }));
        const frame = view.render(width);
        expect(frame).toHaveLength(viewportRows + 4);
        expect(frame.length).toBeLessThanOrEqual(availableRows);
        requireFit(frame, width);
        expect(text(frame)).toContain("Esc");
      }
    },
  );

  it("positions the host cursor for IME when the draft is edited", () => {
    const view = new AskView(plainTheme(), model({ rows: [question, editor("abcdef"), action("Done")], cursor: editCursor }));
    expect(view.render(60).join("\n")).toContain(CURSOR + "▏");
  });

  it("A14/ui-layout: degrades safely at 0/1/2 columns or 20×8 and restores the draft and focus", () => {
    const vm = model({ ...fixture.text, viewportRows: AskView.contentRows(40, 6) });
    const view = new AskView(plainTheme(), vm);
    const before = view.render(40);
    expect(text(before)).toContain("👨‍👩‍👧‍👦▏旧");
    for (const width of [0, 1, 2, 20]) {
      const frame = view.render(width);
      requireFit(frame, width);
      expect(frame.length).toBeLessThanOrEqual(1);
      expect(text(frame)).not.toContain("旧数据");
    }
    expect(text(view.render(20))).toContain("Esc");
    view.setProps({ ...vm, viewportRows: AskView.contentRows(80, 4) });
    expect(text(view.render(80))).toContain("Esc");
    view.setProps(vm);
    expect(view.render(40)).toEqual(before);
  });

  it("A16/ui-input: pages through a wrapped description without moving focus and reports how to reveal it", () => {
    const description = Array.from({ length: 12 }, (_, i) => `Description line ${i + 1}`).join("\n");
    const vm = model({ viewportRows: 2, rows: [question, { ...sqlite, description }, postgres, other, action("Submit")] });
    const view = new AskView(plainTheme(), vm);
    expect(view.getViewport(40).focusVisible).toBe(true);
    expect(text(view.render(40))).toContain("> ( ) SQLite");
    expect(text(view.render(40))).toContain("↓");

    let frame = "";
    for (let page = 0; page < 9; page++) {
      const layout = view.getViewport(40);
      const scrollOffset = Math.min(layout.maxScrollOffset, layout.scrollOffset + layout.viewportRows);
      view.setProps({ ...vm, scrollOffset });
      frame += "\n" + text(view.render(40));
    }
    const hidden = view.getViewport(40);
    expect(hidden.focusVisible).toBe(false);
    expect(frame).toContain("↑");
    for (let line = 1; line <= 12; line++) expect(frame).toContain(`Description line ${line}\n`);
    view.setProps({ ...vm, scrollOffset: hidden.revealOffset });
    expect(view.getViewport(40).focusVisible).toBe(true);
    expect(text(view.render(40))).toContain("> ( ) SQLite");

    view.setProps({ ...vm, scrollOffset: hidden.scrollOffset });
    view.setProps({ ...vm, scrollOffset: hidden.scrollOffset, revision: 1,
      rows: [question, { ...sqlite, description, focused: false }, { ...postgres, focused: true }, other, action("Submit")],
    });
    expect(view.getViewport(40).focusVisible).toBe(true);
    expect(text(view.render(40))).toContain("> ( ) PostgreSQL");
  });

  it("A16/ui-input: explicit paging can request the same raw offset after auto-reveal", () => {
    const vm = model({ viewportRows: 2, rows: [question, { ...sqlite, focused: false }, action("Submit", true)] });
    const view = new AskView(plainTheme(), vm);
    expect(text(view.render(40))).toContain("> Submit");
    const before = view.getViewport(40);
    expect(before.scrollOffset).toBeGreaterThan(vm.scrollOffset);
    view.setProps(vm, { manualScroll: true });
    expect(view.getViewport(40).scrollOffset).toBe(vm.scrollOffset);
    expect(view.getViewport(40).focusVisible).toBe(false);
    expect(text(view.render(40))).toContain(question.text);
  });

  it("A14/ui-layout A16/ui-input: compact help keeps secondary actions discoverable without increasing height", () => {
    const view = new AskView(plainTheme(), model({
      ...fixture["selected single"], viewportRows: 2,
      help: "Enter submit · Esc cancel · ↑↓ select · Tab action · 1–4 select · Space toggle · n edit note · ? discuss · [ ] page",
    }));
    const frame = view.render(40);
    expect(frame).toHaveLength(6);
    for (const key of ["Enter submit", "Esc cancel", "n note", "?", "[ ]"]) expect(text(frame)).toContain(key);
    requireFit(frame, 40);
  });

  it("A14/ui-state: 单题标题不显示 1/1，多题显示进度与多选计数，Review 显示实际已答数", () => {
    const single = text(new AskView(plainTheme(), model()).render(80));
    expect(single).not.toContain("1/1");
    expect(single).toContain(question.text);
    const multi = text(new AskView(plainTheme(), model(fixture.multi)).render(80));
    expect(multi).toContain("1/3 · 2 selected");
    expect(multi).not.toContain("Review");
    const review = text(new AskView(plainTheme(), model(fixture.review)).render(80));
    expect(review).toContain("Review · 2/3 answered");
    expect(review).not.toMatch(/\[(?:Database|Tests|Config|Review)\]/);
  });

  it("U03 选项备注为非焦点 Note 行，主操作聚焦时强调动作、未聚焦时弱化", () => {
    const vm = model(fixture["selected single"]);
    const plain = text(new AskView(plainTheme(), vm).render(60));
    expect(plain).toMatch(/^\s+Note: Needs WAL$/m);
    expect(plain).not.toMatch(/^\s*>\s*Note:/m);
    const tagged: UiTheme = { fg: (tone, value) => `{${tone}}${value}`, bold: (value) => value };
    const unfocused = new AskView(tagged, vm).render(80).join("\n");
    expect(unfocused).toContain("{muted}Submit");
    expect(unfocused).not.toContain("{accent}Submit");
    const focusedRows = vm.rows.map((row) =>
      row.key === "action" ? { ...row, focused: true } : row.focused ? { ...row, focused: false } : row);
    const focused = new AskView(tagged, model({ ...fixture["selected single"], rows: focusedRows })).render(80).join("\n");
    expect(focused).toContain("{accent}Submit");
    expect(focused).not.toContain("(x) Submit");
  });

  it("U03 单题题干滚出视窗时在固定导航槽展示题干预览且高度不变", () => {
    const vm = model({ viewportRows: 2 });
    const view = new AskView(plainTheme(), vm);
    expect(text(view.render(80)).split(question.text).length - 1).toBe(1);
    view.setProps({ ...vm, scrollOffset: 3 });
    const frame = view.render(80);
    expect(frame).toHaveLength(vm.viewportRows + 4);
    const plain = text(frame);
    expect(plain.split(question.text).length - 1).toBe(1);
    requireFit(frame, 80);
  });

  it("U03 40 列多行编辑帮助分为保存放弃与 Done/换行两行", () => {
    const view = new AskView(plainTheme(), model({ ...fixture.text, viewportRows: 2 }));
    const plain = text(view.render(40));
    expect(plain).toContain("Ctrl+Enter save · Esc discard");
    expect(plain).toContain("Tab Done · Enter newline");
    expect(plain.indexOf("Ctrl+Enter save · Esc discard")).toBeLessThan(plain.indexOf("Tab Done · Enter newline"));
  });

  it("U03 两行帮助按主提示在前、次级提示在后显示", () => {
    const single = text(new AskView(plainTheme(), model(fixture["selected single"])).render(80));
    expect(single.indexOf("Enter submit · Esc cancel")).toBeLessThan(single.indexOf("Space toggle"));
    const compact = text(new AskView(plainTheme(), model({ ...fixture.multi, viewportRows: 2 })).render(40));
    const lines = compact.split("\n");
    expect(lines[4]).toContain("Enter next · Esc cancel · Space toggle");
    expect(lines[5]).toContain("↑↓ · ←→");
  });

  it("U03 有错误时主提示保持首行，错误显示在第二行", () => {
    const view = new AskView(plainTheme(), model(fixture.error));
    const lines = text(view.render(80)).split("\n");
    expect(lines.at(-2)).toContain("Enter submit");
    expect(lines.at(-1)).toContain("Error: Choose at least one option.");
  });

  it("U03 单题题干折行后仅续行可见时导航槽不重复预览", () => {
    const longText = "Question text that wraps onto a second line here";
    const vm = model({
      viewportRows: 2,
      rows: [{ ...question, text: longText }, { ...sqlite, focused: true }, action("Submit")],
    });
    const frame = new AskView(plainTheme(), vm).render(40);
    const plain = text(frame);
    expect(plain).not.toContain("Question text");
    expect(plain).toContain("line here");
  });

  it("U03 64 列普通宽度保留完整帮助含义", () => {
    const view = new AskView(plainTheme(), model(fixture["selected single"]));
    const plain = text(view.render(64));
    expect(plain).toContain("? discuss");
    expect(plain).not.toContain("n note ·");
  });

  it("U03 无滚动溢出时隐藏 [ ] page 帮助，溢出时显示", () => {
    const fit = new AskView(plainTheme(), model({
      viewportRows: 20, rows: [question, sqlite, action("Submit")], help: singleHelp,
    }));
    expect(text(fit.render(80))).not.toContain("[ ]");
    const overflow = new AskView(plainTheme(), model({
      viewportRows: 2,
      rows: [question, { ...sqlite, description: Array.from({ length: 12 }, (_, i) => `line ${i}`).join("\n") }, action("Submit")],
      help: singleHelp,
    }));
    const plain = text(overflow.render(80));
    expect(plain).toContain("[ ] page");
  });

  it("U03 缩小视图提示 Resize · Esc back/cancel 并遵守宽度", () => {
    const view = new AskView(plainTheme(), model({ viewportRows: 0 }));
    expect(text(view.render(40))).toContain("Resize · Esc back/cancel");
    expect(text(view.render(20))).toContain("Esc");
    for (const width of [0, 1, 2, 20]) {
      for (const line of view.render(width)) expect(displayWidth(line)).toBeLessThanOrEqual(width);
    }
  });

  it("U03 40 列多选帮助压缩为两行且保留 n / ? / Tab / [ ]", () => {
    const view = new AskView(plainTheme(), model({
      ...fixture.multi, viewportRows: 2,
      help: "Enter next · Esc cancel · Space toggle · ↑↓ move · ←→ question · Tab action · n add note · 1–4 select · ? discuss · [ ] page",
    }));
    const frame = view.render(40);
    expect(frame).toHaveLength(6);
    requireFit(frame, 40);
    const plain = text(frame);
    for (const token of ["Enter next", "Esc cancel", "Space toggle", "↑↓", "←→", "n note", "?", "Tab", "[ ]"]) {
      expect(plain).toContain(token);
    }
  });

  it("A14/ui-layout: long tabs and 8×8 review data stay bounded while the edited question remains identifiable", () => {
    const limits = Array.from({ length: 8 }, (_, i) => ({ label: `${i + 1} ${"超长标签 long label ".repeat(6)}`, answered: i === 6 }));
    const rows = [question, ...Array.from({ length: 8 }, (_, i): AskDisplayRow => ({
      key: `opt${i}`, kind: "choice", choiceMode: "multi", text: `Option ${i + 1} ${"词 label ".repeat(15)}`,
      description: "Long description 描述 ".repeat(20), focused: i === 7,
    })), other, action("Review")];
    const view = new AskView(plainTheme(), model({ tabs: limits, active: 6, rows, viewportRows: 2 }));
    const frame = view.render(40);
    requireFit(frame, 40);
    expect(text(frame)).toContain("7/8");
    expect(text(frame)).toContain("Q7");
    expect(text(frame)).toContain("> [ ] Option 8");
  });

  it("A15 A16/ui-input: reveals grapheme caret across wraps and newlines, then allows Done to take focus", () => {
    const firstLine = "短".repeat(30) + "👨‍👩‍👧‍👦❤️e\u0301";
    const draft = `${firstLine}\nsecond\nthird\n`;
    const vm = model({ viewportRows: 2, rows: [question, editor(draft), action("Done")],
      cursor: { rowKey: "draft", graphemeOffset: 31 }, help: editorHelp });
    const view = new AskView(plainTheme(), vm);
    const first = view.render(40);
    requireFit(first, 40);
    expect(text(first)).toContain("👨‍👩‍👧‍👦▏❤️e\u0301");
    view.setProps({ ...vm, cursor: { rowKey: "draft", graphemeOffset: 47 } });
    const end = view.render(40);
    expect(text(end)).toContain("third\n> ▏");
    expect(text(end)).toContain("Which database should we use?");
    expect(view.getViewport(40).focusVisible).toBe(true);
    view.setProps({ ...vm, rows: [question, editor(draft, false), action("Done", true)] });
    expect(text(view.render(40))).toContain("> Done");
  });

  it("A14/ui-theme A20/B04/ui-cost: focus and selection reuse static text; size, content and theme changes do not", () => {
    let paints = 0;
    const ansiTheme = (base: number): UiTheme => ({
      bold: (s) => `\x1b[1m${s}\x1b[22m`,
      fg(tone: Tone, value) {
        if (value === "Lightweight; local storage") paints++;
        const code = { text: base, accent: 36, muted: 37, success: 32, warning: 33, error: 31, border: 34, added: 32, removed: 31 }[tone];
        return `\x1b[${code}m${value}\x1b[39m`;
      },
    });
    const vm = model();
    const view = new AskView(ansiTheme(30), vm);
    const start = view.render(80).join("\n");
    expect(start).toContain("\x1b[33m(Recommended)");
    expect(start).toContain("\x1b[34m╭");
    expect(paints).toBe(1);
    view.setProps({ ...vm, revision: 1, rows: [question, { ...sqlite, selected: true, focused: false },
      { ...postgres, focused: true }, other, action("Submit")], error: "Not ready" });
    const selected = view.render(80).join("\n");
    expect(selected).toContain("\x1b[32m(x)");
    expect(selected).toContain("\x1b[31mError: Not ready");
    expect(paints).toBe(1);
    expect(selected.replace(/\x1b\[[\d;]*m/g, "")).not.toContain("\x1b");
    view.render(120);
    expect(paints).toBe(2);
    view.render(80);
    expect(paints).toBe(2);
    view.render(240);
    view.render(120);
    expect(paints).toBe(4);
    view.setTheme(ansiTheme(97));
    expect(view.render(80).join("\n")).toContain("\x1b[97mSQLite");
    expect(paints).toBe(5);
    view.setProps({ ...vm, contentRevision: 1, rows: [question, { ...sqlite, description: "New description" }, action("Submit")] });
    expect(view.render(80).join("\n")).toContain("New description");
    view.dispose();
    expect(view.render(80)).toEqual([]);
  });

  it("A08 sanitizes every displayed user field before applying presentation", () => {
    const bad = (value: string) => `\x1b]52;c;hidden\x07${value}\u202e\x9d8;;hidden\x9c`;
    const vm = model({ title: bad("Ask"), tabs: [{ label: bad("One"), answered: true }, { label: bad("Two"), answered: false }],
      rows: [{ ...question, text: bad(question.text) }, { ...sqlite, text: bad("👨‍👩‍👧‍👦❤️e\u0301"), description: bad("Detail") }],
      error: bad("Try again"), help: bad("Esc cancel") });
    const frame = text(new AskView(plainTheme(), vm).render(80));
    for (const visible of ["Ask", "One", "Two", "👨‍👩‍👧‍👦❤️e\u0301", "Detail", "Error: Try again", "Esc cancel"]) {
      expect(frame).toContain(visible);
    }
    expect(frame).not.toMatch(/[\x1b\x9d\u202e]|hidden/);
  });
});

describe("AskView theme contract", () => {
  it("A14/ui-theme uses semantic tones and re-renders after setTheme", () => {
    const seen: Tone[] = [];
    const tagged: UiTheme = {
      fg: (tone, value) => { seen.push(tone); return `{${tone}}${value}`; },
      bold: (value) => value,
    };
    const view = new AskView(tagged, model({
      rows: [question, { ...sqlite, selected: true }, postgres, other, action("Submit")],
    }));
    const themed = view.render(80).join("\n");
    expect(themed).toContain("{accent}");
    expect(themed).toContain("{muted}");
    expect(seen).not.toContain("added");
    view.setTheme(plainTheme());
    const plain = view.render(80).join("\n");
    expect(plain).not.toContain("{accent}");
    expect(plain).toContain("SQLite");
  });
});
