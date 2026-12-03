import { describe, expect, it } from "vitest";

import { displayWidth } from "../../src/core/ansi.js";
import { stripTerminalSequences } from "../../src/core/pi-tui-compat.js";
import { plainTheme, type Tone, type UiTheme } from "../../src/core/theme.js";
import { AskResultView, type AskResultViewModel } from "../../src/views/ask-result.js";

const submission: AskResultViewModel = {
  status: "submitted",
  expanded: false,
  framed: false,
  questions: [
    { id: "runtime", question: "Runtime", answers: [{ kind: "option", text: "Native", note: "No second host\nKeep the adapter pure" }] },
    { id: "features", question: "Features", answers: [
      { kind: "option", text: "Parallel" },
      { kind: "option", text: "Other" },
      { kind: "other", text: "兼容旧数据" },
    ] },
    { id: "details", question: "Details", answers: [{ kind: "text", text: "家庭👨‍👩‍👧‍👦\ne\u0301 ☕️" }] },
  ],
};

function render(vm: AskResultViewModel, width = 64, theme = plainTheme()): readonly string[] {
  return new AskResultView(theme, vm).render(width);
}

function status(
  value: Exclude<AskResultViewModel["status"], "submitted">,
  message?: string,
): AskResultViewModel {
  return { status: value, questions: [], expanded: false, framed: false, ...(message === undefined ? {} : { message }) };
}

const colors: Record<Tone, number> = {
  text: 37, muted: 90, accent: 36, success: 32, warning: 33, error: 31, border: 34, added: 32, removed: 31,
};

function ansiTheme(offset = 0): UiTheme {
  return {
    fg: (tone, text) => `\x1b[38;5;${colors[tone] + offset}m${text}\x1b[39m`,
    bold: (text) => `\x1b[1m${text}\x1b[22m`,
  };
}

function maximalQuestion(index: number): AskResultViewModel["questions"][number] {
  return {
    id: `q${index}`,
    question: `Question ${index}\ncriteria\nmore criteria`,
    answers: [
      { kind: "option", text: "A1", note: "note first\nnote second\nnote third\nnote fourth\nnote fifth\nnote sixth" },
      { kind: "option", text: "A2", note: "note for A2" },
      ...Array.from({ length: 6 }, (_, offset) => ({ kind: "option" as const, text: `A${offset + 3}` })),
      { kind: "other", text: "custom first\ncustom second\ncustom third" },
    ],
  };
}

function linesAfterEachQuestion(lines: readonly string[], count: number): readonly (readonly string[])[] {
  const indexes = lines.flatMap((line, index) => line.startsWith("Q: Question ") ? [index] : []);
  expect(indexes).toHaveLength(count);
  return indexes.map((index, position) => lines.slice(index, indexes[position + 1]));
}

describe("AskResultView", () => {
  it("A17/ui-result snapshots compact and expanded results with semantic order and hanging indents", () => {
    expect(render(submission)).toMatchInlineSnapshot(`
      [
        "Ask",
        "Q: Runtime",
        "  ✓ Native",
        "    Note · Native: No second host … +1 line",
        "Q: Features",
        "  ✓ Parallel",
        "  ✓ Other (option) … +1 item",
        "Q: Details",
        "  ✓ Text: 家庭👨‍👩‍👧‍👦",
        "    é ☕️",
      ]
    `);
    expect(render({ ...submission, expanded: true })).toMatchInlineSnapshot(`
      [
        "Ask",
        "Q: Runtime",
        "  ✓ Native",
        "    Note · Native: No second host",
        "      Keep the adapter pure",
        "Q: Features",
        "  ✓ Parallel",
        "  ✓ Other (option)",
        "  ✓ Other: 兼容旧数据",
        "Q: Details",
        "  ✓ Text: 家庭👨‍👩‍👧‍👦",
        "    é ☕️",
      ]
    `);
  });

  it.each([1, 3, 8])("A17/ui-result preserves all %i questions under both local and card budgets", (count) => {
    const questions = Array.from({ length: count }, (_, index) => maximalQuestion(index + 1));
    const vm = { ...submission, questions };
    const compact = render(vm);
    const expanded = render({ ...vm, expanded: true });
    expect(compact.length - 1).toBeLessThanOrEqual(32);
    expect(expanded.length - 1).toBeLessThanOrEqual(128);
    for (const [index, lines] of linesAfterEachQuestion(compact, count).entries()) {
      expect(lines).toHaveLength(4);
      expect(lines[0]).toBe(`Q: Question ${index + 1} … +2 lines`);
      expect(lines[1]).toBe("  ✓ A1");
      expect(lines[2]).toContain("Note · A1: note first … +5 lines · +1 note");
      expect(lines[3]).toBe("  ✓ A2 … +7 items");
    }
    for (const [index, lines] of linesAfterEachQuestion(expanded, count).entries()) {
      expect(lines).toHaveLength(16);
      expect(lines.slice(0, 2)).toEqual([`Q: Question ${index + 1}`, " > criteria … +1 line"]);
      expect(lines.slice(2, 8)).toEqual([
        "  ✓ A1", "    Note · A1: note first", "      note second", "      note third",
        "      note fourth … +2 lines · +1 note", "  ✓ A2",
      ]);
      expect(lines.slice(-2)).toEqual(["  ✓ Other: custom first", "    custom second … +1 line"]);
    }
  });

  it("A17/ui-result marks omitted notes without displaying them under an unrelated answer", () => {
    const question: AskResultViewModel["questions"][number] = {
      id: "engine",
      question: "Which engine?",
      answers: [
        { kind: "option", text: "Primary engine with a very long label that needs more than two lines at this width" },
        { kind: "option", text: "Secondary", note: "Secondary-only rationale" },
      ],
    };
    const compact = render({ ...submission, questions: [question] }, 32).join("\n");
    expect(compact).toContain("+1 item");
    expect(compact).toMatch(/\+\d+ lines?/);
    expect(compact).toContain("+1 note");
    expect(compact).not.toContain("Secondary");
    expect(compact).not.toContain("rationale");

    const expanded = render({ ...submission, expanded: true, questions: [question] }, 32);
    const secondary = expanded.indexOf("  ✓ Secondary");
    expect(secondary).toBeGreaterThan(0);
    expect(expanded[secondary + 1]).toContain("Note · Secondary:");
    expect(expanded[secondary + 2]).toBe("      Secondary-only rationale");
  });

  it("A17/ui-result retains a readable compact summary after leading blank lines", () => {
    const question: AskResultViewModel["questions"][number] = {
      id: "whitespace",
      question: "  \nWhich engine?",
      answers: [{ kind: "text", text: "\n\nNative" }],
    };
    expect(render({ ...submission, questions: [question] })).toEqual([
      "Ask",
      "Q: Which engine? … +1 line",
      "  ✓ Text: Native … +2 lines",
    ]);
  });

  it("A17/ui-terminal snapshots terminal states without unreleased answers", () => {
    const states = [
      status("discuss", "Please compare costs.\nConsider retries.\nDo not decide yet."),
      status("cancelled"),
      status("unavailable", "The terminal is too small."),
      status("busy"),
      status("invalid", "questions[0].id: Invalid question ID."),
      status("failed", "The host could not open the prompt."),
    ];
    const summaries = states.map((vm) => render({ ...vm, questions: submission.questions }));
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          "Ask · Discuss",
          "Please compare costs.",
          "Consider retries. … +1 line",
        ],
        [
          "Ask · Cancelled",
          "No answers were submitted.",
        ],
        [
          "Ask · Unavailable",
          "The terminal is too small.",
        ],
        [
          "Ask · Busy",
          "Another question is already active.",
        ],
        [
          "Ask · Invalid",
          "questions[0].id: Invalid question ID.",
        ],
        [
          "Ask · Failed",
          "The host could not open the prompt.",
        ],
      ]
    `);
    expect(render({ ...status("discuss", "first\nsecond\nthird"), expanded: true })).toContain("third");
  });

  it("A17/ui-terminal does not confirm an absent answer or substitute the ID for a question", () => {
    const lines = render({ ...submission, questions: [{ id: "internal_id", question: "", answers: [] }] });
    expect(lines).toEqual(["Ask", "Q: Question unavailable", "  Answer unavailable"]);
    expect(lines.join("\n")).not.toMatch(/✓|internal_id/);
  });

  it("A21 keeps question text structurally distinct from a confirmation", () => {
    const lines = render({ ...submission, expanded: true, questions: [{
      id: "q", question: "  ✓ Not an answer\n  ✓ Still a question", answers: [{ kind: "option", text: "Actual" }],
    }] });
    expect(lines.filter((line) => /^\s*✓/.test(line))).toEqual(["  ✓ Actual"]);
  });

  it("A08/A15 cleans untrusted text before applying the theme and preserves graphemes", () => {
    const question: AskResultViewModel["questions"][number] = {
      id: "q",
      question: "\x1b]52;c;OSC_PAYLOAD\x07Question\u202e?\x1b[2J",
      answers: [{ kind: "option", text: "家👨‍👩‍👧‍👦 e\u0301 ☕️\x00", note: "\x1bPPRIVATE\x1b\\Safe note" }],
    };
    const output = render({ ...submission, expanded: true, questions: [question] }, 64, ansiTheme()).join("\n");
    expect(stripTerminalSequences(output)).toContain("Question?\n  ✓ 家👨‍👩‍👧‍👦 é ☕️");
    expect(stripTerminalSequences(output)).toContain("Note · 家👨‍👩‍👧‍👦 é ☕️: Safe note");
    expect(output).not.toMatch(/OSC_PAYLOAD|PRIVATE|\x1b\[2J|\u202e|\x00/);
  });

  it("A14/ui-theme colors only the confirmation as success and invalidates theme/props across widths", () => {
    const view = new AskResultView(ansiTheme(), { ...submission, framed: true });
    const old = view.render(48).join("\n");
    expect(old).toContain("\x1b[38;5;34m╭\x1b[39m");
    expect(old).toContain("\x1b[38;5;37mRuntime\x1b[39m");
    expect(old).toContain("\x1b[38;5;32m✓\x1b[39m \x1b[38;5;37mNative\x1b[39m");
    expect(old).toContain("\x1b[38;5;90mNote · Native:");
    expect(old).not.toMatch(/\x1b\[(?:4[0-9]|48;[^m]+)m/);
    view.render(72);

    view.setTheme(ansiTheme(60));
    const switched = view.render(48).join("\n");
    expect(switched).toContain("\x1b[38;5;92m✓\x1b[39m");
    expect(stripTerminalSequences(switched)).toBe(stripTerminalSequences(old));
    expect(view.render(72).join("\n")).toContain("\x1b[38;5;92m✓\x1b[39m");
    view.setTheme(plainTheme());
    expect(view.render(72).join("\n")).not.toContain("\x1b");
    view.setProps(status("cancelled"));
    expect(view.render(72)).toEqual(["Ask · Cancelled", "No answers were submitted."]);
  });

  it("A20/B04/ui-cost skips repeated styling at two widths and releases older layouts", () => {
    let paintCount = 0;
    const theme: UiTheme = {
      ...plainTheme(),
      fg: (_tone, text) => {
        paintCount++;
        return text;
      },
    };
    const view = new AskResultView(theme, submission);
    const first = view.render(48);
    const second = view.render(72);
    const warmed = paintCount;
    expect(view.render(48)).toEqual(first);
    expect(view.render(72)).toEqual(second);
    expect(paintCount).toBe(warmed);

    view.render(56);
    const resized = paintCount;
    expect(view.render(48)).toEqual(first);
    expect(paintCount).toBeGreaterThan(resized);
    const repainted = paintCount;
    view.dispose();
    expect(view.render(48)).toEqual(first);
    expect(paintCount).toBeGreaterThan(repainted);
  });

  it("A14/ui-layout fits all visual lines without a double frame or an extreme-width frame", () => {
    expect(render(submission, 0)).toEqual([]);
    for (const width of [1, 2, 10, 20, 24, 40, 80, 120]) {
      const vm = { ...submission, framed: true, expanded: true };
      const lines = render(vm, width, ansiTheme());
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.every((line) => displayWidth(line) <= width)).toBe(true);
      const text = stripTerminalSequences(lines.join("\n"));
      if (width < 24) {
        expect(text).not.toMatch(/[╭╰│]/);
      } else {
        expect(text.match(/╭/g)).toHaveLength(1);
        expect(text.match(/╰/g)).toHaveLength(1);
      }
    }
    expect(render(submission, 40).join("\n")).not.toMatch(/[╭╰│]/);
  });
});
