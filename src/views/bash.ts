import { displayWidth, middleTruncate, sanitizeLine, truncate, wrap } from "../core/ansi.js";
import { CodeBlock, type Highlight } from "../components/code-block.js";
import { OutputBlock } from "../components/output-block.js";
import type { ViewportSource } from "../core/viewport.js";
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
  /** 仅 omp 生效；缺省 false 保持既有消费者行为。 */
  stableStreamingViewport?: boolean;
  /** 包含摘要行的视觉行容量；缺省 12。 */
  streamingViewportRows?: number;
  /** 提供时启用活跃视口状态读取。 */
  viewport?: ViewportSource;
  prepareRunningGlyph?: boolean;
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
  private draft: { width: number; height: number } | undefined;
  private outputBlock: OutputBlock | undefined;
  private stableActive = false;
  private footerSummary: string | undefined;
  private glyphOffset: number | undefined;
  private preparedGlyph: { width: number; offset: number; rows: readonly string[] } | undefined;

  constructor(theme: UiTheme, props: BashViewProps) {
    this.theme = theme;
    this.props = props;
  }

  setProps(props: BashViewProps): void {
    this.props = props;
    this.invalidate();
  }

  setTheme(theme: UiTheme): void {
    this.theme = theme;
    this.invalidate();
  }

  invalidate(): void {
    this.preparedGlyph = undefined;
  }

  renderRunningGlyph(width: number, glyph: string): readonly string[] | undefined {
    const prepared = this.preparedGlyph;
    if (!prepared || prepared.width !== width || !/^[\x21-\x7e\u2801-\u28ff]$/u.test(glyph) || displayWidth(glyph) !== 1) return undefined;
    const rows = prepared.rows.slice();
    const last = rows.length - 1;
    const footer = rows[last]!;
    rows[last] = footer.slice(0, prepared.offset) + glyph + footer.slice(prepared.offset + 1);
    return rows;
  }

  /** 最近一次成功渲染的稳定输出视口候选；由外部 wrapper 决定是否提交。 */
  viewportDraft(): { width: number; height: number } | undefined {
    return this.draft;
  }

  render(width: number): readonly string[] {
    this.preparedGlyph = undefined;
    this.glyphOffset = undefined;
    this.draft = undefined;
    this.outputBlock = undefined;
    this.stableActive = false;
    this.footerSummary = undefined;
    const rows = this.props.config?.layout === "omp" ? this.renderOmp(width) : this.renderLegacy(width);
    const block = this.renderedOutput();
    if (this.stableActive && block !== undefined) {
      const layout = block.viewportLayout();
      if (layout !== undefined) this.draft = { width, height: layout.height };
    }
    if (this.glyphOffset !== undefined && rows.at(-1)?.[this.glyphOffset] === STATUS.running.glyph) {
      this.preparedGlyph = { width, offset: this.glyphOffset, rows };
    }
    return rows;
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

  private renderedOutput(): OutputBlock | undefined {
    return this.outputBlock;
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
    const capacity = Math.max(1, Math.min(config.streamingViewportRows ?? 12, config.outputRows ?? 12));
    const stableActive = config.stableStreamingViewport === true
      && config.viewport !== undefined
      && !expanded
      && model.status !== "success"
      && model.status !== "error";
    this.stableActive = stableActive;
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
        const output = new OutputBlock(this.theme, {
          rows: [model.output],
          ansi: config.ansi !== false,
          preview: {
            direction: "tail",
            maxVisualRows: config.outputRows ?? 12,
            expanded,
            ...(stableActive
              ? { stableViewport: { capacity, previousHeight: config.viewport?.previousHeight(width) ?? 0 } }
              : {}),
          },
        });
        if (stableActive) {
          this.outputBlock = output;
          this.footerSummary = capacity === 1 ? footerSummaryFor(model.output, width) : undefined;
        }
        outputChildren.push(output);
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
    if (this.footerSummary !== undefined) {
      footer.push({ text: this.footerSummary, tone: "muted", priority: 1 });
    }

    return new Panel(this.theme, {
      title: "",
      frame: {
        header: [],
        sections,
        footer,
        ...(config.prepareRunningGlyph === true && model.status === "running" ? {
          onFooterLabel: (text: string, styled: string, offset: number) => {
            const index = styled.indexOf(STATUS.running.glyph);
            if (text === STATUS.running.glyph && index >= 0) this.glyphOffset = offset + index;
          },
        } : {}),
        borderTone: borderToneFor(model.status),
      },
      border: "rounded",
      paddingX: 1,
      children: [],
    }).render(width);
  }
}

function footerSummaryFor(output: string, width: number): string | undefined {
  const available = Math.max(1, width - 4);
  const last = output.split("\n").at(-1) ?? "";
  if (output.includes("\n") || displayWidth(sanitizeLine(last)) > available) return "… earlier output hidden";
  return undefined;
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
