import { describe, expect, it } from "vitest";

import { displayWidth } from "../../src/core/ansi.ts";
import { ScrollViewport, clampOffset, layoutViewport, pageOffset } from "../../src/components/scroll-viewport.ts";

const rows = ["a", "b", "c", "d", "e"];

describe("ScrollViewport", () => {
  it("[G02] returns an empty layout for zero height", () => {
    expect(layoutViewport({ rows, offset: 2, height: 0 })).toEqual({
      rows: [], offset: 0, maxOffset: 0, hiddenBefore: false, hiddenAfter: false,
    });
  });

  it("[G02] clamps offsets and reports hidden content on both sides", () => {
    const layout = layoutViewport({ rows, offset: 1, height: 2 });
    expect(layout).toEqual({ rows: ["b", "c"], offset: 1, maxOffset: 3, hiddenBefore: true, hiddenAfter: true });
    expect(layoutViewport({ rows, offset: 99, height: 2 }).offset).toBe(3);
    expect(layoutViewport({ rows, offset: -4, height: 2 }).offset).toBe(0);
  });

  it("[G02] follows the end only when followEnd is explicit", () => {
    expect(layoutViewport({ rows, offset: 0, height: 2, followEnd: true })).toMatchObject({ rows: ["d", "e"], offset: 3, hiddenAfter: false });
    expect(layoutViewport({ rows, offset: 0, height: 2, followEnd: false })).toMatchObject({ rows: ["a", "b"], offset: 0 });
  });

  it("[G02] keeps the anchor stable when new rows are appended and follow is off", () => {
    const before = layoutViewport({ rows, offset: 1, height: 2 });
    const after = layoutViewport({ rows: [...rows, "f"], offset: before.offset, height: 2 });
    expect(after.rows).toEqual(["b", "c"]);
  });

  it("[G02] pages, clamps and handles one-row and empty inputs", () => {
    expect(pageOffset(0, 2, 1, 3)).toBe(2);
    expect(pageOffset(2, 2, 1, 3)).toBe(3);
    expect(pageOffset(3, 2, -1, 3)).toBe(1);
    expect(clampOffset(9, 3)).toBe(3);
    expect(layoutViewport({ rows: [], offset: 0, height: 2 }).rows).toEqual([]);
    expect(layoutViewport({ rows: ["x"], offset: 0, height: 1 }).rows).toEqual(["x"]);
  });

  it("[G02] renders exactly the height budget and requested width", () => {
    for (const height of [1, 2, 5, 8]) {
      const viewport = new ScrollViewport({ rows, offset: 1, height });
      const lines = viewport.render(20);
      expect(lines).toHaveLength(height);
      for (const line of lines) expect(displayWidth(line)).toBe(20);
    }
    expect(new ScrollViewport({ rows, offset: 0, height: 0 }).render(20)).toEqual([]);
  });

  it("[G02] invalidates when props change", () => {
    const viewport = new ScrollViewport({ rows, offset: 0, height: 2 });
    expect(viewport.render(10)).toBe(viewport.render(10));
    viewport.setProps({ offset: 2 });
    expect(viewport.render(10)[0]).toContain("c");
  });
});
