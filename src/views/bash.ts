import { middleTruncate, sanitizeLine, truncate, wrap } from "../core/ansi.js";
import { CodeBlock, type Highlight } from "../components/code-block.js";
import { OutputBlock } from "../components/output-block.js";
import { Panel, type FrameLabelPart, type FrameSection } from "../components/panel.js";
import { UI_MAX_BYTES, UI_MAX_LINES, clampUtf8, utf8Bytes } from "../core/limits.js";
import type { Renderable } from "../core/layout.js";
import type { Tone, UiTheme } from "../core/theme.js";
import type { ToolStatus } from "../components/tool-card.js";

export interface BashTruncation {
  totalLines: number;
  outputLines: number;
  totalBytes?: number;
  outputBytes?: number;
  lastLinePartial?: boolean;
  truncatedBy?: "lines" | "bytes";
  maxBytes?: number;
}

export interface BashViewModel {
  status: ToolStatus;
  command?: string;
  output: string;
  durationMs?: number;
  cwd?: string;
  cwdKind?: "execution" | "session";
  truncation?: BashTruncation;
  fullOutputPath?: string;
}

export interface BashViewConfig {
  /** 缺省 legacy，保持既有 pi-ui 消费者布局。 */
  layout?: "legacy" | "omp";
  /** 命令语法高亮；只在 omp layout 下使用，前缀不进入高亮源。 */
  highlight?: Highlight;
  highlightLanguage?: string;
  commandRows?: number;
  outputRows?: number;
  ansi?: boolean;
  showTruncation?: boolean;
  showFullOutputPath?: boolean;
  showDuration?: boolean;
  showCwd?: boolean;
}

export interface BashViewProps {
  model: BashViewModel;
  expanded: boolean;
  config?: BashViewConfig;
  showCommand?: boolean;
}

const STATUS: Readonly<Record<ToolStatus, { glyph: string; tone: Tone }>> = {
  pending: { glyph: "○", tone: "muted" },
  streaming: { glyph: "●", tone: "accent" },
  running: { glyph: "●", tone: "accent" },
  success: { glyph: "✓", tone: "success" },
  error: { glyph: "✗", tone: "error" },
  unknown: { glyph: "?", tone: "muted" },
};

function formatDuration(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`;
}

function section(theme: UiTheme, title: string, block: Renderable): Renderable {
  return {
    render: (width: number) => [theme.fg("accent", title), ...block.render(width)],
  };
}

export class BashView {
  private props: BashViewProps;
  private theme: UiTheme;

  constructor(theme: UiTheme, props: BashViewProps) {
    this.theme = theme;
    this.props = props;
  }

  setProps(props: BashViewProps): void {
    this.props = props;
  }

  setTheme(theme: UiTheme): void {
    this.theme = theme;
  }

  invalidate(): void {
    // 无内部缓存；宿主重绘时直接重新组合子组件。
  }

  render(width: number): readonly string[] {
    if (this.props.config?.layout === "omp") return this.renderOmp(width);
    return this.renderLegacy(width);
  }

  private renderLegacy(width: number): readonly string[] {
    const { model, expanded, config = {}, showCommand = true } = this.props;
    const status = STATUS[model.status];
    const meta: string[] = [];
    if (config.showDuration !== false && model.durationMs !== undefined) meta.push(formatDuration(model.durationMs));
    const children: Renderable[] = [];

    if (config.showCwd === true && model.cwd !== undefined) {
      const label = model.cwdKind === "session" ? "session cwd" : "cwd";
      children.push({
        render: (inner: number) => [this.theme.fg("muted", `${label}  ${middleTruncate(sanitizeLine(model.cwd ?? ""), Math.max(1, inner - label.length - 2))}`)],
      });
    }

    if (showCommand && model.command !== undefined && model.command.length > 0) {
      children.push(section(this.theme, "Command", new CodeBlock(this.theme, {
        lines: [{ text: `$ ${model.command}`, number: null }],
        showLineNumbers: false,
        preview: { direction: "head", maxVisualRows: config.commandRows ?? 6, expanded },
      })));
    }

    const notices: string[] = [];
    if (config.showTruncation !== false && model.truncation !== undefined) {
      const { totalLines, outputLines, lastLinePartial, maxBytes } = model.truncation;
      if (outputLines < totalLines) {
        notices.push(`… output truncated: ${outputLines} of ${totalLines} lines`);
      } else if (lastLinePartial === true) {
        notices.push(maxBytes === undefined ? "… output truncated at byte limit" : `… output truncated at ${maxBytes} bytes`);
      }
    }
    if (model.output.length > 0 || notices.length > 0 || (config.showFullOutputPath !== false && model.fullOutputPath !== undefined)) {
      const blocks: Renderable[] = [];
      if (model.output.length > 0) {
        blocks.push(new OutputBlock(this.theme, {
          rows: [model.output],
          ansi: config.ansi !== false,
          preview: { direction: "tail", maxVisualRows: config.outputRows ?? 12, expanded },
        }));
      }
      children.push({
        render: (inner: number) => {
          const lines = [
            this.theme.fg("accent", "Output"),
            ...blocks.flatMap((block) => block.render(inner)),
            ...notices.map((notice) => this.theme.fg("muted", notice)),
          ];
          if (config.showFullOutputPath !== false && model.fullOutputPath !== undefined) {
            const prefix = inner >= 20 ? "Full output: " : "Out: ";
            lines.push(this.theme.fg("muted", `${prefix}${middleTruncate(sanitizeLine(model.fullOutputPath), Math.max(4, inner - prefix.length))}`));
          }
          return lines;
        },
      });
    }

    return new Panel(this.theme, {
      title: "Bash",
      titleRight: [this.theme.fg(status.tone, status.glyph), ...meta].join(" · "),
      tone: status.tone,
      border: "rounded",
      paddingX: 1,
      children,
    }).render(width);
  }

  private renderOmp(width: number): readonly string[] {
    const { model, expanded, config = {}, showCommand = true } = this.props;
    if (width <= 0) return [];
    const status = STATUS[model.status];
    if (width <= 6 && model.status === "error") {
      if (width === 1) return [status.glyph];
      const source = sanitizeLine(model.output.length > 0 ? model.output : "bash error").split("\n");
      return source.slice(0, 4).map((line, index) => truncate(`${index === 0 ? `${status.glyph} ` : "  "}${line}`, width));
    }
    const sections: FrameSection[] = [];
    const commandChildren: Renderable[] = [];

    if (config.showCwd === true && model.cwd !== undefined) {
      const label = model.cwdKind === "execution" ? "execution cwd" : "cwd (context)";
      commandChildren.push({
        render: (inner: number) => [
          this.theme.fg("muted", `${label}  ${middleTruncate(sanitizeLine(model.cwd ?? ""), Math.max(1, inner - label.length - 2))}`),
        ],
      });
    }

    if (showCommand && model.command !== undefined && model.command.length > 0) {
      const { highlight, highlightLanguage, commandRows } = config;
      commandChildren.push({
        render: (inner: number) => renderCommand(this.theme, model.command ?? "", inner, {
          expanded,
          maxVisualRows: commandRows ?? 6,
          ...(highlight === undefined ? {} : { highlight }),
          ...(highlightLanguage === undefined ? {} : { language: highlightLanguage }),
        }),
      });
    }

    if (commandChildren.length > 0) sections.push({ children: commandChildren });

    const notices: string[] = [];
    if (config.showTruncation !== false && model.truncation !== undefined) {
      const { totalLines, outputLines, lastLinePartial, maxBytes } = model.truncation;
      if (outputLines < totalLines) {
        notices.push(`… output truncated: ${outputLines} of ${totalLines} lines`);
      } else if (lastLinePartial === true) {
        notices.push(maxBytes === undefined ? "… output truncated at byte limit" : `… output truncated at ${maxBytes} bytes`);
      }
    }
    const showPath = config.showFullOutputPath !== false && model.fullOutputPath !== undefined;
    if (model.output.length > 0 || notices.length > 0 || showPath) {
      const outputChildren: Renderable[] = [];
      if (model.output.length > 0) {
        outputChildren.push(new OutputBlock(this.theme, {
          rows: [model.output],
          ansi: config.ansi !== false,
          preview: { direction: "tail", maxVisualRows: config.outputRows ?? 12, expanded },
        }));
      }
      if (notices.length > 0 || showPath) {
        outputChildren.push({
          render: (inner: number) => {
            const lines = notices.flatMap((notice) => wrap(notice, inner).map((line) => this.theme.fg("muted", line)));
            if (showPath) {
              const prefix = inner >= 20 ? "Full output: " : "Out: ";
              lines.push(this.theme.fg("muted", `${prefix}${middleTruncate(sanitizeLine(model.fullOutputPath ?? ""), Math.max(4, inner - prefix.length))}`));
            }
            return lines;
          },
        });
      }
      sections.push({ label: "Output", children: outputChildren });
    }

    const footer: FrameLabelPart[] = [{ text: status.glyph, tone: status.tone }];
    if (config.showDuration !== false && model.durationMs !== undefined) {
      footer.push({ text: formatDuration(model.durationMs), tone: "muted" });
    }

    return new Panel(this.theme, {
      title: "",
      frame: {
        header: [],
        sections,
        footer,
        borderTone: borderToneFor(model.status),
      },
      border: "rounded",
      paddingX: 1,
      children: [],
    }).render(width);
  }
}

function borderToneFor(status: ToolStatus): Tone {
  if (status === "error") return "error";
  if (status === "running" || status === "streaming") return "accent";
  return "border";
}

interface CommandRenderOptions {
  expanded: boolean;
  maxVisualRows: number;
  highlight?: Highlight;
  language?: string;
}

const HIGHLIGHT_MAX_LINES = 10_000;
const HIGHLIGHT_MAX_BYTES = 256 * 1024;

function renderCommand(theme: UiTheme, command: string, width: number, options: CommandRenderOptions): string[] {
  if (width <= 0) return [];
  const clamped = clampUtf8(command, UI_MAX_BYTES);
  const allLines = sanitizeLine(clamped.text).split("\n");
  const sourceLines = allLines.slice(0, UI_MAX_LINES);
  let safety = clamped.truncated || sourceLines.length < allLines.length;
  let highlighted: readonly string[] | undefined;
  const highlightLimit = options.expanded ? Math.min(sourceLines.length, 200) : sourceLines.length;
  const highlightSource = sourceLines.slice(0, highlightLimit).join("\n");
  if (options.highlight !== undefined && highlightLimit <= HIGHLIGHT_MAX_LINES && utf8Bytes(highlightSource) <= HIGHLIGHT_MAX_BYTES) {
    try {
      const result = options.highlight(highlightSource, options.language);
      if (result.length === highlightLimit) {
        highlighted = [...result, ...sourceLines.slice(highlightLimit)];
      }
    } catch {
      // 高亮失败时退回纯文本。
    }
  }

  const prefixed = sourceLines.map((line, index) => `${index === 0 ? "$ " : "  "}${highlighted?.[index] ?? line}`);
  const rows: string[] = [];
  for (const line of prefixed) {
    if (rows.length >= UI_MAX_LINES) {
      safety = true;
      break;
    }
    const visuals = wrap(line, width);
    if (rows.length + visuals.length > UI_MAX_LINES) {
      rows.push(...visuals.slice(0, UI_MAX_LINES - rows.length));
      safety = true;
      break;
    }
    rows.push(...visuals);
  }

  if (!options.expanded && rows.length > options.maxVisualRows) {
    const shown = rows.slice(0, Math.max(0, options.maxVisualRows));
    const hidden = rows.length - shown.length;
    const summary = safety ? `… ${hidden} more rows · UI safety limit` : `… ${hidden} more rows`;
    return [...shown, theme.fg("muted", summary)];
  }
  if (safety) rows.push(theme.fg("muted", "UI safety limit — available command not fully shown"));
  return rows;
}
