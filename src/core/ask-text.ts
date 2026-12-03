// 先移除完整的控制串（含 8-bit C1）；不能仅去掉引导字节而回显载荷。
const TERMINAL_SEQUENCES = /(?:\x1b\]|\x9d)[\s\S]*?(?:\x07|\x1b\\|\x9c|$)|(?:\x1b[PX^_]|[\x90\x98\x9e\x9f])[\s\S]*?(?:\x1b\\|\x9c|$)|(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]?|\x1b[ -/]*[0-~]?/g;
// Unicode 模式只匹配孤立 surrogate，保留补充字符、ZWJ、变体选择符及组合符。
const UNSAFE_CHARACTERS = /[\x00-\x09\x0b-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u206f\ud800-\udfff]/gu;

export function sanitizeAskText(text: string): string {
  return text.replace(TERMINAL_SEQUENCES, "").replace(/\r\n/g, "\n").replace(/\t/g, " ").replace(UNSAFE_CHARACTERS, "");
}
