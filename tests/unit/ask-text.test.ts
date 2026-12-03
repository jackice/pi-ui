import { expect, it } from "vitest";
import { sanitizeAskText } from "../../src/core/ask-text.js";

it("A08 strips terminal sequences and forbidden Unicode without changing visible graphemes or line breaks", () => {
  const unicode = "中文 👨‍👩‍👧‍👦 ❤️ e\u0301";
  const input = `\x1b[31m${unicode}\x1b[0m\r\n\x1b]8;;https://hidden\x1b\\label\x1b]8;;\x07`
    + "\x1b]52;c;hidden\x07\x1b_hidden\x1b\\\x1bPignored\x1b\\\x1b^ignored\x1b\\\x1bXignored\x1b\\"
    + "\x9d52;c;hidden\x9c\x9fhidden\x9c\x90hidden\x1b\\\x9b2A\x1b[?1049h\x1b(B"
    + "\u061c\u200e\u200f\u202e\u2066\u2069\u206f\u0000\u007f\u0084\ud800\tend\udfff";
  expect(sanitizeAskText(input)).toBe(`${unicode}\nlabel end`);
});

it.each(["\x1b]52;c;hidden", "\x9fhidden", "\x1bPhidden", "\x1b[12;", "\x1b"])(
  "A08 drops incomplete control sequences without leaking their payload (%j)",
  (tail) => expect(sanitizeAskText(`safe${tail}`)).toBe("safe"),
);
