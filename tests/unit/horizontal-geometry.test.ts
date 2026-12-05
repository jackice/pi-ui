import { describe, expect, it } from "vitest";

import { RENDER_WIDTH_CAP, resolveHorizontalGeometry } from "../../src/core/layout.ts";

describe("resolveHorizontalGeometry", () => {
  it("derives frame and inner width from host width", () => {
    expect(resolveHorizontalGeometry(80, 1)).toEqual({ outerWidth: 80, left: 1, right: 78, innerWidth: 78 });
    expect(resolveHorizontalGeometry(80, 0)).toEqual({ outerWidth: 80, left: 0, right: 79, innerWidth: 80 });
    expect(resolveHorizontalGeometry(120, 4)).toEqual({ outerWidth: 120, left: 4, right: 115, innerWidth: 112 });
  });

  it("clamps the inset so at least one inner column remains", () => {
    expect(resolveHorizontalGeometry(5, 10)).toEqual({ outerWidth: 5, left: 2, right: 2, innerWidth: 1 });
    expect(resolveHorizontalGeometry(3, 1)).toEqual({ outerWidth: 3, left: 1, right: 1, innerWidth: 1 });
    expect(resolveHorizontalGeometry(2, 1)).toEqual({ outerWidth: 2, left: 0, right: 1, innerWidth: 2 });
    expect(resolveHorizontalGeometry(1, 9)).toEqual({ outerWidth: 1, left: 0, right: 0, innerWidth: 1 });
  });

  it("normalizes width and inset inputs", () => {
    expect(resolveHorizontalGeometry(10.9, 1.9)).toEqual({ outerWidth: 10, left: 1, right: 8, innerWidth: 8 });
    expect(resolveHorizontalGeometry(10, Number.NaN)).toEqual({ outerWidth: 10, left: 0, right: 9, innerWidth: 10 });
    expect(resolveHorizontalGeometry(10, -2)).toEqual({ outerWidth: 10, left: 0, right: 9, innerWidth: 10 });
    expect(resolveHorizontalGeometry(Number.MAX_SAFE_INTEGER, 1)).toEqual({
      outerWidth: Number.MAX_SAFE_INTEGER,
      left: 1,
      right: Number.MAX_SAFE_INTEGER - 2,
      innerWidth: Number.MAX_SAFE_INTEGER - 2,
    });
  });

  it("returns zero geometry for invalid widths", () => {
    const zero = { outerWidth: 0, left: 0, right: 0, innerWidth: 0 };
    for (const width of [0, 0.5, 0.999, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      expect(resolveHorizontalGeometry(width, 1)).toEqual(zero);
    }
  });

  it("exposes the terminal column cap", () => {
    expect(RENDER_WIDTH_CAP).toBe(65_535);
  });
});
