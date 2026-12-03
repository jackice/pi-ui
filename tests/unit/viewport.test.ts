import { describe, expect, it } from "vitest";

import { layoutTailViewport } from "../../src/core/viewport.ts";

const rows = (count: number): string[] => Array.from({ length: count }, (_, index) => `row ${index + 1}`);

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

describe("layoutTailViewport", () => {
  it("keeps empty content at zero height until a previous height exists", () => {
    expect(layoutTailViewport({ rows: [], capacity: 12, previousHeight: 0, omittedBefore: false })).toEqual({
      rows: [],
      height: 0,
      hidden: false,
    });
    const kept = layoutTailViewport({ rows: [], capacity: 12, previousHeight: 5, omittedBefore: false });
    expect(kept.height).toBe(5);
    expect(kept.rows).toHaveLength(5);
    expect(kept.rows.every((row) => row === "")).toBe(true);
  });

  it("grows from the tail and never pre-fills the capacity", () => {
    const layout = layoutTailViewport({ rows: rows(3), capacity: 12, previousHeight: 0, omittedBefore: false });
    expect(layout.height).toBe(3);
    expect(layout.rows).toEqual(rows(3));
    expect(layout.hidden).toBe(false);
  });

  it("saturates at capacity while keeping the newest row visible", () => {
    const layout = layoutTailViewport({ rows: rows(15), capacity: 12, previousHeight: 3, omittedBefore: false });
    expect(layout.height).toBe(12);
    expect(layout.rows.at(-1)).toBe("row 15");
    expect(layout.rows[0]).toBe("… earlier content hidden");
    expect(layout.rows).toHaveLength(12);
  });

  it("reserves exactly one row for the summary and fills before the body", () => {
    const layout = layoutTailViewport({ rows: rows(5), capacity: 12, previousHeight: 12, omittedBefore: true });
    expect(layout.height).toBe(12);
    expect(layout.rows[0]).toBe("… earlier content hidden");
    expect(layout.rows.slice(1, 7)).toEqual(["", "", "", "", "", ""]);
    expect(layout.rows.slice(7)).toEqual(rows(5));
  });

  it("does not add a summary row for exactly full content without omission", () => {
    const layout = layoutTailViewport({ rows: rows(12), capacity: 12, previousHeight: 0, omittedBefore: false });
    expect(layout.height).toBe(12);
    expect(layout.rows).toEqual(rows(12));
  });

  it("moves the summary inside the budget when omission appears at capacity", () => {
    const layout = layoutTailViewport({ rows: rows(12), capacity: 12, previousHeight: 0, omittedBefore: true });
    expect(layout.height).toBe(12);
    expect(layout.rows[0]).toBe("… earlier content hidden");
    expect(layout.rows.at(-1)).toBe("row 12");
    expect(layout.rows.join("\n")).not.toContain("row 1\n");
  });

  it("returns one latest row and the hidden flag when capacity is 1", () => {
    const layout = layoutTailViewport({ rows: rows(4), capacity: 1, previousHeight: 0, omittedBefore: false });
    expect(layout).toEqual({ rows: ["row 4"], height: 1, hidden: true });
    const clean = layoutTailViewport({ rows: rows(1), capacity: 1, previousHeight: 0, omittedBefore: false });
    expect(clean).toEqual({ rows: ["row 1"], height: 1, hidden: false });
  });

  it("uses the caller summary when provided and clamps out-of-range previous height", () => {
    const layout = layoutTailViewport({
      rows: rows(2),
      capacity: 3,
      previousHeight: 99,
      omittedBefore: true,
      summary: "trimmed",
    });
    expect(layout.height).toBe(3);
    expect(layout.rows).toEqual(["trimmed", "row 1", "row 2"]);
    expect(layoutTailViewport({ rows: rows(2), capacity: 2, previousHeight: -3, omittedBefore: false }).height).toBe(2);
  });

  it("keeps capacity, monotonic growth and tail visibility for random inputs", () => {
    const random = seeded(20261201);
    for (let iteration = 0; iteration < 10_000; iteration++) {
      const capacity = 1 + Math.floor(random() * 100);
      const count = Math.floor(random() * 130);
      const previousHeight = Math.floor(random() * (capacity + 4)) - 1;
      const omittedBefore = random() < 0.4;
      const layout = layoutTailViewport({ rows: rows(count), capacity, previousHeight, omittedBefore });
      expect(layout.height).toBeLessThanOrEqual(capacity);
      expect(layout.rows).toHaveLength(layout.height);
      const clampedPrevious = Math.min(capacity, Math.max(0, previousHeight));
      expect(layout.height).toBeGreaterThanOrEqual(clampedPrevious);
      if (count > 0) expect(layout.rows.at(-1)).toBe(`row ${count}`);
      if (layout.hidden && capacity >= 2) expect(layout.rows[0]).toBe("… earlier content hidden");
      if (count === 0 && !omittedBefore) expect(layout.height).toBe(clampedPrevious);
    }
  });
});
