import { describe, expect, it } from "vitest";
import { displayWidth } from "../../src/core/ansi.js";
import { plainTheme, type ThemeLike } from "../../src/core/theme.js";
import { DEBUG_VIEW_API_VERSION, DebugView, type DebugViewModel } from "../../src/views/debug.js";

function model(overrides: Partial<DebugViewModel> = {}): DebugViewModel {
  return {
    kind: "session",
    title: "debug launch",
    action: "launch",
    toolStatus: "success",
    session: { kind: "session", programLabel: "node app.js", stopReason: "entry" },
    ...overrides,
  } as DebugViewModel;
}

function props(overrides: Partial<DebugViewModel> = {}, extra: { expanded?: boolean; maxCollapsedRows?: number; maxExpandedRows?: number } = {}) {
  return { model: model(overrides), ...extra };
}

function assertSafe(lines: readonly string[], width: number): void {
  expect(width).toBeGreaterThanOrEqual(0);
  for (const line of lines) {
    expect(displayWidth(line)).toBeLessThanOrEqual(width);
    expect(line).not.toMatch(/[\u001B\u009B\u0090\u009D]/);
    expect(line).not.toMatch(/[\u202A-\u202E\u2066-\u2069]/);
  }
}

const WIDTHS = [0, 1, 2, 20, 40, 80, 120, 240];

const VARIANTS: DebugViewModel[] = [
  model(),
  model({
    kind: "breakpoints",
    breakpoints: [
      { path: "src/app.ts", requestedLine: 5, actualLine: 7, verified: true },
      { path: "src/app.ts", requestedLine: 9, verified: false, message: "pending load" },
    ],
  }),
  model({
    kind: "threads",
    threads: [
      { id: 1, name: "main", state: "stopped" },
      { id: 2, name: "worker", state: "running" },
      { id: 3, name: "idle", state: "unknown" },
    ],
  }),
  model({
    kind: "stack",
    frames: [
      { name: "main", location: { path: "src/app.ts", line: 12, column: 3 }, current: true },
      { name: "run", location: { path: "src/run.ts", line: 4 } },
    ],
  }),
  model({
    kind: "scopes",
    scopes: [
      { name: "Locals", expensive: false },
      { name: "Globals", expensive: true },
    ],
  }),
  model({
    kind: "variables",
    variables: [
      { name: "count", type: "number", valuePreview: "3", hasChildren: false },
      { name: "user", type: "object", valuePreview: "{…}", hasChildren: true },
    ],
  }),
  model({
    kind: "output",
    output: { lines: ["ready", "listening"], lost: true, truncated: true },
  }),
  model({ kind: "message", messageView: { message: "no session", tone: "warning" } }),
];

describe("DebugView", () => {
  it("exports the api version", () => {
    expect(DEBUG_VIEW_API_VERSION).toBe(1);
  });

  it("renders every variant within widths", () => {
    for (const variant of VARIANTS) {
      for (const width of WIDTHS) {
        const view = new DebugView(plainTheme(), { model: variant });
        expect(() => view.render(width)).not.toThrow();
        assertSafe(view.render(width), width);
      }
    }
  });

  it("shows session state independently from tool success", () => {
    const view = new DebugView(plainTheme(), {
      model: model({
        toolStatus: "success",
        sessionState: "paused",
        session: {
          kind: "session",
          programLabel: "node app.js",
          stopReason: "breakpoint",
          location: { path: "src/app.ts", line: 5, column: 1 },
          adapterLabel: "node-dap",
        },
      }),
    });
    const text = view.render(120).join("\n");
    expect(text).toContain("paused");
    expect(text).toContain("breakpoint");
    expect(text).toContain("node-dap");
    expect(text).not.toContain("terminated");
  });

  it("does not render unverified breakpoints as success", () => {
    const view = new DebugView(plainTheme(), {
      model: model({
        kind: "breakpoints",
        breakpoints: [
          { path: "a.ts", requestedLine: 1, verified: true },
          { path: "a.ts", requestedLine: 2, verified: false },
        ],
      }),
    });
    const text = view.render(80).join("\n");
    expect(text).toContain("[unverified]");
    expect(text).not.toMatch(/[✓●] a\.ts:2/);
  });

  it("separates thread states and reports actual breakpoint lines", () => {
    const threads = new DebugView(plainTheme(), { model: VARIANTS[2]! }).render(80).join("\n");
    expect(threads).toContain("(stopped)");
    expect(threads).toContain("(running)");
    expect(threads).toContain("(unknown)");

    const breakpoints = new DebugView(plainTheme(), { model: VARIANTS[1]! }).render(80).join("\n");
    expect(breakpoints).toContain("src/app.ts:5 → 7");
    expect(breakpoints).toContain("pending load");
  });

  it("marks variable children without suggesting interaction", () => {
    const text = new DebugView(plainTheme(), { model: VARIANTS[5]! }).render(80).join("\n");
    expect(text).toContain("▸ user");
    expect(text).toContain("count: number = 3");
    expect(text.toLowerCase()).not.toContain("click");
  });

  it("keeps output lost and truncated markers visible", () => {
    const view = new DebugView(plainTheme(), {
      model: model({
        kind: "output",
        output: { lines: ["first"], lost: true, truncated: true },
      }),
    });
    const text = view.render(80).join("\n");
    expect(text).toContain("first");
    expect(text).toContain("[output lost]");
    expect(text).toContain("[output truncated]");
  });

  it("sanitizes ANSI, OSC, DCS, bidi, control characters and CJK/emoji widths", () => {
    const dangerous =
      "\u001B[31mred\u001B[0m \u001B]0;title\u0007 \u001BP1;payload\u001B\\ \u202Eevil\u202C \u0007\u0001 你好 \u{1F600}";
    const view = new DebugView(plainTheme(), {
      model: model({
        kind: "output",
        output: { lines: [dangerous], lost: false, truncated: false },
      }),
    });
    const wide = view.render(120).join("\n");
    expect(wide).toContain("red");
    expect(wide).toContain("你好");
    expect(wide).not.toContain("payload");
    for (const width of [20, 40, 80, 120]) {
      const lines = view.render(width);
      const text = lines.join("\n");
      expect(text).toContain("red");
      expect(text).not.toContain("\u001B");
      expect(text).not.toContain("\u0007");
      expect(text).not.toContain("\u0001");
      expect(text).not.toContain("\u202E");
      assertSafe(lines, width);
    }
  });

  it("caps collapsed and expanded rows with explicit omission counts", () => {
    const lines = Array.from({ length: 500 }, (_, index) => `line ${index}`);
    const collapsed = new DebugView(plainTheme(), {
      model: model({ kind: "output", output: { lines, lost: false, truncated: false } }),
    }).render(80);
    expect(collapsed.join("\n")).toContain("… 488 more");

    const expanded = new DebugView(plainTheme(), {
      model: model({ kind: "output", output: { lines, lost: false, truncated: false } }),
      expanded: true,
    }).render(80);
    const text = expanded.join("\n");
    expect(text).toContain("line 199");
    expect(text).not.toContain("line 200");
    expect(text).toContain("… 300 more");
  });

  it("honors custom row limits", () => {
    const lines = Array.from({ length: 5 }, (_, index) => `line ${index}`);
    const view = new DebugView(plainTheme(), {
      model: model({ kind: "output", output: { lines, lost: false, truncated: false } }),
      maxCollapsedRows: 2,
    });
    expect(view.render(80).join("\n")).toContain("… 3 more");
  });

  it("shows notice, truncation and unknown totals", () => {
    const view = new DebugView(plainTheme(), {
      model: model({
        notice: "adapter starting",
        truncation: { truncated: true, shown: 1, unknownTotal: true },
      }),
    });
    const text = view.render(80).join("\n");
    expect(text).toContain("adapter starting");
    expect(text).toContain("unknown total");
    expect(text).toContain("1 shown");
  });

  it("supports setProps, setTheme and invalidate", () => {
    const view = new DebugView(plainTheme(), props());
    const first = view.render(80).join("\n");
    expect(first).toContain("debug launch");

    view.setProps(props({ title: "debug attach", session: { kind: "session", programLabel: "other" } }));
    const updated = view.render(80).join("\n");
    expect(updated).toContain("debug attach");
    expect(updated).toContain("other");

    const themed: ThemeLike = {
      fg: (token: string, text: string) => `<${token}>${text}`,
      bold: (text: string) => text,
    };
    view.setTheme(themed);
    const colored = view.render(80).join("\n");
    expect(colored).toContain("<success>");
    expect(colored).toContain("<muted>");
    expect(view.render(80)).toEqual(view.render(80));

    view.invalidate();
    expect(() => view.render(80)).not.toThrow();
  });

  it("does not repeat title or action in the body", () => {
    const text = new DebugView(plainTheme(), props({ title: "debug launch", action: "launch" })).render(120).join("\n");
    expect(text.match(/debug launch/g)).toHaveLength(1);
    expect(text.match(/launch/g)).toHaveLength(2);
  });
});
