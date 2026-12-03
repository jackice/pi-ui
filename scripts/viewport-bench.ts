import { performance } from "node:perf_hooks";
import { writeFileSync } from "node:fs";

import { WriteView, plainTheme } from "../src/index.js";

const WIDTH = 80;
const UPDATES = 1000;
const ROUNDS = 3;

const content = Array.from({ length: 100 }, (_, index) => {
  const number = index + 1;
  return index % 7 === 0 ? `line ${number} ${"x".repeat(120)}` : `line ${number} const value = ${number};`;
}).join("\n");

function snapshots(): string[] {
  const values: string[] = [];
  let cursor = 0;
  for (let index = 0; values.length < UPDATES && cursor < content.length; index++) {
    cursor = Math.min(content.length, cursor + 1 + (index % 8));
    values.push(content.slice(0, cursor));
  }
  return values;
}

interface Summary {
  count: number;
  p50: number;
  p95: number;
  max: number;
}

function summarize(samples: number[]): Summary {
  const sorted = [...samples].sort((left, right) => left - right);
  const at = (rank: number) => sorted[Math.max(0, Math.ceil(rank * sorted.length) - 1)] ?? 0;
  return { count: sorted.length, p50: at(0.5), p95: at(0.95), max: sorted.at(-1) ?? 0 };
}

function run(stable: boolean): { stream: Summary; cache: Summary; resize: Summary } {
  const history = snapshots();
  const height = { value: 0 };
  const stream: number[] = [];
  const viewport = { previousHeight: () => height.value };
  let lastView: WriteView | undefined;
  let lastContent = "";
  for (const value of history) {
    const view = new WriteView(plainTheme(), {
      model: { status: "streaming", path: "src/bench.ts", content: value, argsComplete: false },
      expanded: false,
      config: {
        layout: "omp",
        stableStreamingViewport: stable,
        streamingViewportRows: 12,
        viewport,
      },
    });
    const started = performance.now();
    view.render(WIDTH);
    stream.push(performance.now() - started);
    const draft = view.viewportDraft();
    if (draft !== undefined) height.value = draft.height;
    lastView = view;
    lastContent = value;
  }
  const cache: number[] = [];
  if (lastView !== undefined) {
    lastView.setProps({
      model: { status: "streaming", path: "src/bench.ts", content: lastContent, argsComplete: false },
      expanded: false,
      config: { layout: "omp", stableStreamingViewport: stable, streamingViewportRows: 12, viewport },
    });
    for (let index = 0; index < 200; index++) {
      const started = performance.now();
      lastView.render(WIDTH);
      cache.push(performance.now() - started);
    }
  }
  const resize: number[] = [];
  if (lastView !== undefined) {
    for (const width of [80, 120, 40, 80]) {
      const started = performance.now();
      lastView.render(width);
      resize.push(performance.now() - started);
    }
  }
  return { stream: summarize(stream), cache: summarize(cache), resize: summarize(resize) };
}

const results: Record<string, unknown> = {
  width: WIDTH,
  updates: UPDATES,
  rounds: ROUNDS,
  node: process.version,
  groups: {},
};
const groups = results.groups as Record<string, unknown[]>;
for (const stable of [false, true]) {
  const rounds: ReturnType<typeof run>[] = [];
  for (let round = 0; round < ROUNDS; round++) rounds.push(run(stable));
  groups[stable ? "stable" : "legacy"] = rounds;
}
const legacy = groups.legacy as ReturnType<typeof run>[];
const stable = groups.stable as ReturnType<typeof run>[];
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
results.summary = {
  legacy: {
    stream: median(legacy.map((round) => round.stream.p95)),
    cache: median(legacy.map((round) => round.cache.p95)),
    resize: median(legacy.map((round) => round.resize.p95)),
  },
  stable: {
    stream: median(stable.map((round) => round.stream.p95)),
    cache: median(stable.map((round) => round.cache.p95)),
    resize: median(stable.map((round) => round.resize.p95)),
  },
};
writeFileSync("docs/evidence/viewport-bench.json", JSON.stringify(results, null, 2) + "\n");
console.log(JSON.stringify(results.summary, null, 2));
