import { describe, expect, it } from "vitest";

import { clampUtf8, clampUtf8Tail, tailSource, UI_MAX_BYTES, utf8Bytes } from "../../src/core/limits.ts";

describe("clampUtf8", () => {
  it("does not leave dangling ZWJ or half a flag", () => {
    const family = "👩‍👩‍👧‍👦".repeat(10);
    const cut = clampUtf8(family, 100).text;
    expect(cut.endsWith("\u200D")).toBe(false);

    const flags = "🇨🇳".repeat(20);
    const flagCut = clampUtf8(flags, 50).text;
    const tail = [...flagCut].slice(-2);
    const regional = tail.filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code >= 0x1f1e6 && code <= 0x1f1ff;
    });
    expect(regional.length % 2).toBe(0);
  });
});

describe("tailSource", () => {
  it("returns real tail lines with real numbers", () => {
    const content = Array.from({ length: 100 }, (_, index) => `line ${index + 1}`).join("\n");
    const tail = tailSource(content, 3);
    expect(tail.lines.map((line) => line.text)).toEqual(["line 98", "line 99", "line 100"]);
    expect(tail.lines.map((line) => line.number)).toEqual([98, 99, 100]);
    expect(tail.omitted).toBe(true);
    expect(tail.safety).toBe(false);
    expect(tail.totalLines).toBe(100);
  });

  it("handles empty content, trailing LF, CRLF and empty lines", () => {
    expect(tailSource("", 12)).toEqual({ lines: [], omitted: false, safety: false, totalLines: 0 });
    expect(tailSource("\n", 12).lines).toEqual([{ text: "", number: 1 }]);
    const content = "a\r\n\r\nb\r\n";
    const tail = tailSource(content, 12);
    expect(tail.lines).toEqual([
      { text: "a", number: 1 },
      { text: "", number: 2 },
      { text: "b", number: 3 },
    ]);
    expect(tail.omitted).toBe(false);
    expect(tail.totalLines).toBe(3);
  });

  it("keeps the newest logical lines when logical cap is small", () => {
    const content = Array.from({ length: 30 }, (_, index) => `l${index + 1}`).join("\n");
    const tail = tailSource(content, 2);
    expect(tail.lines).toEqual([
      { text: "l29", number: 29 },
      { text: "l30", number: 30 },
    ]);
    expect(tail.omitted).toBe(true);
  });

  it("degrades to a bounded byte suffix instead of showing the head", () => {
    const content = `${"HEAD".repeat(10)}${"x".repeat(UI_MAX_BYTES + 64)}`;
    const tail = tailSource(content, 12);
    expect(tail.safety).toBe(true);
    expect(tail.totalLines).toBeUndefined();
    expect(tail.omitted).toBe(true);
    expect(tail.lines.every((line) => line.number === null)).toBe(true);
    expect(tail.lines.join("")).not.toContain("HEADHEAD");
    expect(tail.lines.at(-1)?.text.endsWith("x")).toBe(true);
  });

  it("flags more than 20k lines but still numbers the real tail", () => {
    const content = Array.from({ length: 20_001 }, (_, index) => `${index + 1}`).join("\n");
    const tail = tailSource(content, 2);
    expect(tail.safety).toBe(true);
    expect(tail.totalLines).toBe(20_001);
    expect(tail.lines.map((line) => line.number)).toEqual([20_000, 20_001]);
  });

  it("cuts multi-byte and grapheme boundaries safely", () => {
    const family = "👩‍👩‍👧‍👦";
    const content = `${"a".repeat(UI_MAX_BYTES)}${family.repeat(10)}`;
    const tail = tailSource(content, 1);
    const text = tail.lines[0]?.text ?? "";
    expect(text).not.toMatch(/^\uFFFD/u);
    expect(text.endsWith("\u200D")).toBe(false);
    expect([...text].every((char) => char !== "\uFFFD")).toBe(true);

    const flagTail = tailSource("🇨🇳".repeat(140_000), 1).lines[0]?.text ?? "";
    const chars = [...flagTail];
    expect(chars.length).toBeGreaterThan(0);
    expect(chars.every((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code >= 0x1f1e6 && code <= 0x1f1ff;
    })).toBe(true);
    expect(chars.length % 2).toBe(0);
  });
});

describe("clampUtf8Tail", () => {
  it("bounds a huge single line without encoding the whole string", () => {
    const line = "x".repeat(4 * UI_MAX_BYTES);
    const clamped = clampUtf8Tail(line, 4096);
    expect(clamped.truncated).toBe(true);
    expect(clamped.text.length).toBeLessThanOrEqual(4096);
    expect(clamped.text).not.toContain("\uFFFD");

    const cjk = `${"中".repeat(UI_MAX_BYTES)}尾`;
    const tail = clampUtf8Tail(cjk, 1024);
    expect(utf8Bytes(tail.text)).toBeLessThanOrEqual(1024);
    expect(tail.text.endsWith("尾")).toBe(true);
  });
});
