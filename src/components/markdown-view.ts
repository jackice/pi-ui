import { normalizeWidth, sanitizeText, truncate, wrap } from "../core/ansi.js";
import type { UiTheme } from "../core/theme.js";

export interface MarkdownViewProps {
  markdown: string;
  /** 可选正文宽度上限；实际仍以 render(width) 为准。 */
  maxWidth?: number;
}

const EMPTY: readonly string[] = [];

/**
 * 有限、安全的 Markdown：标题、段落、列表、引用、inline code、粗斜体、fence。
 * 不做 HTML 执行、链接、图片或完整 CommonMark；未知语法按净化后的原文展示。
 */
export class MarkdownView {
  private props: MarkdownViewProps;
  private theme: UiTheme;
  private revision = 0;
  private cache: { width: number; revision: number; lines: readonly string[] } | undefined;

  constructor(theme: UiTheme, props: MarkdownViewProps) {
    this.theme = theme;
    this.props = props;
  }

  setProps(props: Partial<MarkdownViewProps>): void {
    this.props = { ...this.props, ...props };
    this.invalidate();
  }

  setTheme(theme: UiTheme): void {
    this.theme = theme;
    this.invalidate();
  }

  invalidate(): void {
    this.revision++;
    this.cache = undefined;
  }

  render(width: number): readonly string[] {
    const limit = Math.min(normalizeWidth(width), this.props.maxWidth ?? Number.MAX_SAFE_INTEGER);
    if (limit === 0) return EMPTY;
    if (this.cache !== undefined && this.cache.width === limit && this.cache.revision === this.revision) return this.cache.lines;
    const lines = renderMarkdown(this.props.markdown, limit, this.theme);
    this.cache = { width: limit, revision: this.revision, lines };
    return lines;
  }
}

export function renderMarkdown(markdown: string, width: number, theme: UiTheme): string[] {
  const limit = Math.max(1, Math.floor(width));
  const out: string[] = [];
  let fence = false;
  for (const raw of sanitizeText(markdown).split("\n")) {
    if (/^```/u.test(raw.trim())) {
      if (fence) {
        fence = false;
        out.push("  └──");
      } else {
        fence = true;
        const info = raw.trim().slice(3).trim();
        out.push(info.length === 0 ? "  ┌──" : `  ┌─ ${truncate(info, Math.max(1, limit - 5))}`);
      }
      continue;
    }
    if (fence) {
      for (const line of wrap(`  │ ${raw}`, limit)) out.push(line);
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/u.exec(raw);
    if (heading !== null) {
      const text = theme.bold(theme.fg("accent", truncate(inline(heading[2] ?? ""), Math.max(1, limit))));
      out.push(text);
      continue;
    }
    const quote = /^>\s?(.*)$/u.exec(raw);
    if (quote !== null) {
      for (const line of wrap(`│ ${inline(quote[1] ?? "")}`, limit)) out.push(theme.fg("muted", line));
      continue;
    }
    const unordered = /^\s*[-*+]\s+(.*)$/u.exec(raw);
    if (unordered !== null) {
      for (const line of wrap(`• ${inline(unordered[1] ?? "")}`, limit)) out.push(line);
      continue;
    }
    const ordered = /^(\s*)(\d+)[.)]\s+(.*)$/u.exec(raw);
    if (ordered !== null) {
      const prefix = `${" ".repeat(Math.min(8, (ordered[1] ?? "").length))}${ordered[2]}. `;
      for (const line of wrap(`${prefix}${inline(ordered[3] ?? "")}`, limit)) out.push(line);
      continue;
    }
    if (raw.trim().length === 0) { out.push(""); continue; }
    for (const line of wrap(inline(raw), limit)) out.push(line);
  }
  if (fence) out.push(theme.fg("muted", "  └──"));
  return out;
}

function inline(text: string): string {
  return text
    .replace(/`([^`]+)`/gu, "$1")
    .replace(/\*\*([^*]+)\*\*/gu, "$1")
    .replace(/__([^_]+)__/gu, "$1")
    .replace(/\*([^*]+)\*/gu, "$1")
    .replace(/_([^_]+)_/gu, "$1")
    .replace(/!\[([^\]]*)\]\(([^)]*)\)/gu, "$1")
    .replace(/\[([^\]]+)\]\(([^)]*)\)/gu, "$1");
}
