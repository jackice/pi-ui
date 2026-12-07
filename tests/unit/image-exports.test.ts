import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as root from "../../src/index.ts";

describe("image subpath", () => {
  it("does not initialize image support from the root entry", () => {
    expect("createImageBudget" in root).toBe(false);
    expect("KITTY_PLACEHOLDER" in root).toBe(false);
  });

  it("declares the ./image export", () => {
    const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as {
      exports?: Record<string, unknown>;
    };
    expect(pkg.exports?.["./image"]).toBeDefined();
  });
});
