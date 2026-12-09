import { describe, expect, it } from "vitest";

import { displayWidth } from "../../src/core/ansi.ts";
import type { Renderable } from "../../src/core/layout.ts";
import { SplitPane } from "../../src/components/split-pane.ts";

function child(name: string, lines = 20): Renderable {
  return {
    render: (width: number) => Array.from({ length: lines }, (_, index) => `${name}${index}:${"x".repeat(Math.max(0, width - name.length - String(index).length - 1))}`),
  };
}

describe("SplitPane", () => {
  it("[G01] returns no rows for zero width or height", () => {
    const pane = new SplitPane({ left: child("L"), right: child("R"), minLeftWidth: 20, minRightWidth: 30, activePane: "left", height: 5 });
    expect(pane.render(0)).toEqual([]);
    expect(new SplitPane({ left: child("L"), right: child("R"), minLeftWidth: 20, minRightWidth: 30, activePane: "left", height: 0 }).render(80)).toEqual([]);
  });

  it("[G01] splits 38/62 with one divider once the real widths fit", () => {
    const pane = new SplitPane({ left: child("L"), right: child("R"), minLeftWidth: 20, minRightWidth: 30, activePane: "left", height: 6 });
    const lines = pane.render(80);
    expect(lines).toHaveLength(6);
    expect(lines.map((line) => displayWidth(line))).toEqual([80, 80, 80, 80, 80, 80]);
    const layout = pane.layout(80);
    expect(layout).toMatchObject({ twoPane: true, leftWidth: 30, rightWidth: 49, dividerWidth: 1 });
    expect(lines[0]?.at(30)).toBe("│");
  });

  it("[G01] falls back to one active pane below the outer threshold", () => {
    const pane = new SplitPane({ left: child("L"), right: child("R"), minLeftWidth: 20, minRightWidth: 30, activePane: "right", height: 3 });
    expect(pane.layout(63).twoPane).toBe(false);
    expect(pane.render(40)[0]).toMatch(/^R0:/);
    pane.setProps({ activePane: "left" });
    expect(pane.render(40)[0]).toMatch(/^L0:/);
  });

  it("[G01] distinguishes 63 and 64 columns by actual minimum widths", () => {
    const pane = new SplitPane({ left: child("L"), right: child("R"), minLeftWidth: 20, minRightWidth: 30, activePane: "left", height: 2 });
    expect(pane.layout(63).twoPane).toBe(false);
    expect(pane.layout(64).twoPane).toBe(true);
  });

  it("[G01] clamps height, pads short children and never exceeds the width", () => {
    const pane = new SplitPane({ left: child("L", 1), right: child("R", 40), minLeftWidth: 20, minRightWidth: 30, activePane: "left", height: 4 });
    for (const width of [64, 80, 120, 240]) {
      const lines = pane.render(width);
      expect(lines).toHaveLength(4);
      for (const line of lines) expect(displayWidth(line)).toBe(width);
    }
  });

  it("[G01] caches by width, revision and height", () => {
    const pane = new SplitPane({ left: child("L"), right: child("R"), minLeftWidth: 20, minRightWidth: 30, activePane: "left", height: 2 });
    expect(pane.render(80)).toBe(pane.render(80));
    pane.setProps({ height: 3 });
    expect(pane.render(80)).toHaveLength(3);
  });
});
