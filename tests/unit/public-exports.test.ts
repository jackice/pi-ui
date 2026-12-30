import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import * as ui from "../../src/index.ts";

describe("[G05] public package contract", () => {
  it("[G05] exports the shared Hub components from the package root", () => {
    for (const name of ["TreeList", "SplitPane", "ScrollViewport", "layoutViewport", "pageOffset", "clampOffset", "Panel", "StatusLine", "ChoiceListView"] as const) {
      expect(name in ui).toBe(true);
    }
  });

  it("[G05] has no Pi SDK, pi-tui or runtime extension dependency", () => {
    const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as {
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
    const names = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.peerDependencies ?? {})];
    expect(names.some((name) => name.includes("pi-tui") || name.includes("pi-coding-agent"))).toBe(false);
  });
});
