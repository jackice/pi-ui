export const UI_MAX_BYTES = 1024 * 1024;
export const UI_MAX_LINES = 20000;

export function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function clampUtf8(text: string, maxBytes: number): { text: string; truncated: boolean } {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(text);
  if (bytes.length <= maxBytes) return { text, truncated: false };
  let decoded = new TextDecoder().decode(bytes.slice(0, Math.max(0, maxBytes)))
    .replace(/\uFFFD+$/u, "")
    .replace(/\p{M}+$/u, "")
    .replace(/[\u200D\uFE0F]+$/u, "");
  const chars = [...decoded];
  let regional = 0;
  for (let index = chars.length - 1; index >= 0; index--) {
    const code = chars[index]?.codePointAt(0) ?? 0;
    if (code >= 0x1f1e6 && code <= 0x1f1ff) regional++;
    else break;
  }
  if (regional % 2 === 1) decoded = chars.slice(0, -1).join("");
  return { text: decoded, truncated: true };
}

export function takeLines(text: string, maxLines: number): { lines: string[]; truncated: boolean } {
  const lines: string[] = [];
  let start = 0;
  while (lines.length < maxLines) {
    const index = text.indexOf("\n", start);
    if (index < 0) {
      lines.push(text.slice(start));
      return { lines, truncated: false };
    }
    const value = text.slice(start, index);
    lines.push(value.endsWith("\r") ? value.slice(0, -1) : value);
    start = index + 1;
  }
  return { lines, truncated: start < text.length };
}

export function clampChars(text: string, maxChars: number): { text: string; truncated: boolean } {
  if (text.length <= maxChars) return { text, truncated: false };
  let cut = text.slice(0, maxChars);
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
  return { text: cut.replace(/\p{M}+$/u, ""), truncated: true };
}

/** 保留 UTF-8 后缀；不返回半截多字节字符或孤立组合符。 */
export function clampUtf8Tail(text: string, maxBytes: number): { text: string; truncated: boolean } {
  if (maxBytes <= 0) return { text: "", truncated: text.length > 0 };
  if (text.length > maxBytes) {
    // 超长行先按码元取有界后缀，避免对整行做 UTF-8 编码。
    const bounded = new TextEncoder().encode(text.slice(text.length - maxBytes));
    return { text: decodeUtf8Tail(bounded, maxBytes), truncated: true };
  }
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= maxBytes) return { text, truncated: false };
  return { text: decodeUtf8Tail(bytes, maxBytes), truncated: true };
}

function decodeUtf8Tail(bytes: Uint8Array, maxBytes: number): string {
  return trimLeadingGrapheme(new TextDecoder().decode(bytes.slice(Math.max(0, bytes.length - maxBytes))));
}

/** 保留字符后缀；不返回半截代理对、孤立组合符或落单区域指示符。 */
export function clampCharsTail(text: string, maxChars: number): { text: string; truncated: boolean } {
  if (maxChars <= 0) return { text: "", truncated: text.length > 0 };
  if (text.length <= maxChars) return { text, truncated: false };
  let cut = text.slice(text.length - maxChars);
  if (/^[\uDC00-\uDFFF]/u.test(cut)) cut = cut.slice(1);
  return { text: trimLeadingGrapheme(cut), truncated: true };
}

export interface TailSourceLine {
  text: string;
  number: number | null;
}

export interface TailSourceResult {
  /** 按当前快照截取的逻辑尾部，顺序与正文一致。 */
  lines: TailSourceLine[];
  /** 尾部之前确实还有未展示内容。 */
  omitted: boolean;
  /** 触发了字节/行数安全限制，编号或内容不可信。 */
  safety: boolean;
  /** 可信统计到的完整逻辑行数；安全降级时为 undefined。 */
  totalLines: number | undefined;
}

/**
 * 读取正文的真实逻辑尾部。超过安全预算时只按字节后缀降级，
 * 绝不把文件头部当作最新内容。
 */
export function tailSource(text: string, maxLines: number): TailSourceResult {
  const limit = Math.min(UI_MAX_LINES, Math.max(1, Number.isFinite(maxLines) ? Math.floor(maxLines) : 1));
  if (text.length === 0) return { lines: [], omitted: false, safety: false, totalLines: 0 };
  const body = text.endsWith("\n") ? text.slice(0, -1) : text;
  if (body.length === 0) return { lines: [{ text: "", number: 1 }], omitted: false, safety: false, totalLines: 1 };

  // UTF-16 码元数不大于 UTF-8 字节数，因此可据此跳过昂贵的编码。
  if (text.length > UI_MAX_BYTES || utf8Bytes(text) > UI_MAX_BYTES) {
    const tail = collectTail(body, limit, UI_MAX_BYTES);
    return {
      lines: tail.lines.map((line) => ({ text: line, number: null })),
      omitted: true,
      safety: true,
      totalLines: undefined,
    };
  }

  const totalLines = countNewlines(body) + 1;
  const tail = collectTail(body, limit, UI_MAX_BYTES);
  const firstNumber = totalLines - tail.lines.length + 1;
  return {
    lines: tail.lines.map((line, index) => ({ text: line, number: firstNumber + index })),
    omitted: totalLines > tail.lines.length,
    safety: totalLines > UI_MAX_LINES,
    totalLines,
  };
}

function collectTail(body: string, limit: number, maxBytes: number): { lines: string[] } {
  const lines: string[] = [];
  let end = body.length;
  let bytes = 0;
  while (lines.length < limit) {
    const index = end === 0 ? -1 : body.lastIndexOf("\n", end - 1);
    let line = body.slice(index + 1, end);
    end = index;
    if (line.endsWith("\r")) line = line.slice(0, -1);
    const clamped = clampUtf8Tail(line, maxBytes - bytes);
    lines.unshift(clamped.text);
    bytes += utf8Bytes(clamped.text);
    if (index < 0 || bytes >= maxBytes) break;
  }
  return { lines };
}

function countNewlines(text: string): number {
  let count = 0;
  let index = text.indexOf("\n");
  while (index >= 0) {
    count++;
    index = text.indexOf("\n", index + 1);
  }
  return count;
}

function trimLeadingGrapheme(text: string): string {
  let value = text
    .replace(/^\uFFFD+/u, "")
    .replace(/^\p{M}+/u, "")
    .replace(/^[\u200D\uFE0F]+/u, "");
  const chars = [...value];
  let regional = 0;
  for (const char of chars) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x1f1e6 && code <= 0x1f1ff) regional++;
    else break;
  }
  if (regional % 2 === 1) value = chars.slice(1).join("");
  return value;
}
