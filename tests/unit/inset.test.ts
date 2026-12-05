import { describe, expect, it } from "vitest";

import { displayWidth } from "../../src/core/ansi.ts";
import { Inset, RENDER_WIDTH_CAP, type Renderable } from "../../src/core/layout.ts";

function child(lines: readonly string[], calls: number[] = []): Renderable {
  return {
    render(width: number) {
      calls.push(width);
      return lines;
    },
  };
}

describe("Inset", () => {
  it("skips the child for zero or over-cap widths", () => {
    const calls: number[] = [];
    const inset = new Inset(child([], calls), 1);
    expect(inset.render(0)).toEqual([]);
    expect(inset.render(RENDER_WIDTH_CAP + 1)).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("renders the child at the frame width and pads both sides", () => {
    const calls: number[] = [];
    const inset = new Inset(child(["alpha", ""], calls), 2);
    const lines = inset.render(10);
    expect(calls).toEqual([6]);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe("  alpha   ");
    expect(displayWidth(lines[0]!)).toBe(10);
    expect(lines[1]).toBe("          ");
  });

  it("keeps an empty row array empty and a single blank line visible", () => {
    expect(new Inset(child([]), 1).render(10)).toEqual([]);
    const blank = new Inset(child([""]), 1).render(10);
    expect(blank).toEqual(["          "]);
  });

  it("fits ANSI, wide characters and long lines to the display width", () => {
    const inset = new Inset(child(["\u001B[31m中文abc\u001B[39m", "abcdefghij"]), 1);
    const lines = inset.render(8);
    expect(displayWidth(lines[0]!)).toBe(8);
    expect(displayWidth(lines[1]!)).toBe(8);
    expect(lines[1]).toBe(" abcde… ");
  });

  it("caches by child lines identity and width", () => {
    const calls: number[] = [];
    const inset = new Inset(child(["a"], calls), 1);
    expect(inset.render(10)).toHaveLength(1);
    expect(inset.render(10)).toHaveLength(1);
    expect(calls).toEqual([8, 8]);
    expect(inset.render(12)).toHaveLength(1);
    expect(calls).toEqual([8, 8, 10]);
  });

  it("invalidates its own cache and the child only on invalidate", () => {
    let invalidations = 0;
    const source: Renderable = {
      render: () => ["a"],
      invalidate: () => {
        invalidations += 1;
      },
    };
    const inset = new Inset(source, 1);
    inset.render(10);
    inset.setHorizontal(1);
    expect(invalidations).toBe(0);
    inset.setHorizontal(2);
    expect(invalidations).toBe(0);
    expect(inset.render(10)).toHaveLength(1);
    inset.invalidate();
    expect(invalidations).toBe(1);
    expect(inset.render(10)).toHaveLength(1);
    inset.invalidate();
    expect(invalidations).toBe(2);
  });

  it("handles the cap boundary without allocating rows for an empty child", () => {
    const calls: number[] = [];
    const inset = new Inset(child([], calls), 0);
    expect(inset.render(RENDER_WIDTH_CAP)).toEqual([]);
    expect(calls).toEqual([RENDER_WIDTH_CAP]);
    expect(inset.render(RENDER_WIDTH_CAP + 1)).toEqual([]);
    expect(calls).toEqual([RENDER_WIDTH_CAP]);
  });
});
