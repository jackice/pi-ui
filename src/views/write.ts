import { displayWidth, middleTruncate, sanitizeLine, truncate } from "../core/ansi.js";
import { clampCharsTail, takeLines, tailSource, type TailSourceResult } from "../core/limits.js";
import type { ViewportSource } from "../core/viewport.js";
import { CodeBlock, type Highlight, type PreviewPolicy } from "../components/code-block.js";
import { Panel, type FrameLabelPart } from "../components/panel.js";
import type { Renderable } from "../core/layout.js";
import type { Tone, UiTheme } from "../core/theme.js";
import type { ToolStatus } from "../components/tool-card.js";

export interface WriteViewModel {
  status: ToolStatus;
  path?: string;
  content?: string;
  argsComplete: boolean;
  lineCount?: number;
  language?: string;
  notices?: readonly string[];
}

export type WriteViewportSource = ViewportSource;

export interface WriteViewConfig {
  /** 缺省 legacy；omp 将路径与 final 成功行数放入顶部边框。 */
  layout?: "legacy" | "omp";
  previewLines?: number;
  streamingPreviewLines?: number;
  maxPreviewRows?: number;
  lineNumbers?: boolean;
  showPath?: boolean;
  highlighter?: Highlight;
  themeRevision?: () => string;
  /** 仅在 omp 生效；缺省 false 保持既有消费者行为。 */
  stableStreamingViewport?: boolean;
  /** 包含摘要行的视觉行容量；缺省 12。 */
  streamingViewportRows?: number;
  /** 提供时启用活跃视口状态读取。 */
  viewport?: ViewportSource;
}

export interface WriteViewProps {
  model: WriteViewModel;
  expanded: boolean;
  config?: WriteViewConfig;
}

const STATUS: Readonly<Record<ToolStatus, { glyph: string; tone: Tone }>> = {
  pending: { glyph: "○", tone: "muted" },
  streaming: { glyph: "●", tone: "accent" },
  running: { glyph: "●", tone: "accent" },
  success: { glyph: "✓", tone: "success" },
  error: { glyph: "✗", tone: "error" },
  unknown: { glyph: "?", tone: "muted" },
};

const DEFAULT_STREAMING_VIEWPORT_ROWS = 12;
const DEFAULT_MAX_PREVIEW_ROWS = 18;
const MIN_STREAMING_GUTTER_DIGITS = 4;
const HIGHLIGHT_CONTEXT_MAX_CHARS = 64 * 1024;

interface HighlightCache {
  revision: string;
  language: string | undefined;
  highlighter: Highlight;
  source: string;
  rows: readonly string[];
}

export class WriteView {
  private props: WriteViewProps;
  private theme: UiTheme;
  private cachedHighlight: HighlightCache | undefined;
  private lastBlock: CodeBlock | undefined;
  private activeStableViewport = false;
  private draft: { width: number; height: number; digits: number } | undefined;
  private footerSummary: string | undefined;

  constructor(theme: UiTheme, props: WriteViewProps) {
    this.theme = theme;
    this.props = props;
  }

  setProps(props: WriteViewProps): void {
    const previous = this.props;
    if (
      previous.model.content !== props.model.content
      || previous.model.path !== props.model.path
      || previous.model.language !== props.model.language
      || previous.config?.highlighter !== props.config?.highlighter
      || (previous.config?.themeRevision?.() ?? "") !== (props.config?.themeRevision?.() ?? "")
    ) {
      this.cachedHighlight = undefined;
    }
    this.props = props;
  }

  setTheme(theme: UiTheme): void {
    this.theme = theme;
    this.cachedHighlight = undefined;
  }

  invalidate(): void {}

  /** 最近一次成功渲染的稳定视口候选；由外部 wrapper 决定是否提交。 */
  viewportDraft(): { width: number; height: number; digits: number } | undefined {
    return this.draft;
  }

  render(width: number): readonly string[] {
    this.draft = undefined;
    this.lastBlock = undefined;
    this.footerSummary = undefined;
    this.activeStableViewport = false;
    const rows = this.props.config?.layout === "omp" ? this.renderOmp(width) : this.renderLegacy(width);
    const block = this.renderedBlock();
    if (this.activeStableViewport && block !== undefined) {
      const layout = block.viewportLayout();
      if (layout !== undefined) this.draft = { width, height: layout.height, digits: layout.digits };
    }
    return rows;
  }

  private renderLegacy(width: number): readonly string[] {
    const { model } = this.props;
    const status = STATUS[model.status];
    const meta: string[] = [];
    if (model.lineCount !== undefined) meta.push(`${model.lineCount} lines`);
    return new Panel(this.theme, {
      title: "Write",
      titleRight: [this.theme.fg(status.tone, status.glyph), ...meta].join(" · "),
      tone: status.tone,
      border: "rounded",
      paddingX: 1,
      children: this.buildChildren(true, width),
    }).render(width);
  }

  private renderOmp(width: number): readonly string[] {
    const { model, config = {} } = this.props;
    const status = STATUS[model.status];
    if (width <= 0) return [];
    if (width <= 6 && model.status === "error") return narrowError(status.glyph, "Write", width);
    const children = this.buildChildren(false, width);
    const header: FrameLabelPart[] = [{ text: "Write", priority: 10 }];
    if (config.showPath !== false && model.path !== undefined) {
      header.push({ text: model.path, tone: "muted", priority: 2, truncate: "middle" });
    }
    if (model.status === "success" && model.lineCount !== undefined) {
      header.push({ text: `${model.lineCount} lines`, tone: "muted", priority: 8 });
    }
    const footer: FrameLabelPart[] = [];
    if (model.status !== "success") footer.push({ text: status.glyph, tone: status.tone });
    if (this.footerSummary !== undefined) footer.push({ text: this.footerSummary, tone: "muted", priority: 1 });

    return new Panel(this.theme, {
      title: "",
      frame: {
        header,
        sections: children.length === 0 ? [] : [{ children }],
        ...(footer.length === 0 ? {} : { footer }),
        borderTone: statusBorderTone(model.status),
      },
      border: "rounded",
      paddingX: 1,
      children: [],
    }).render(width);
  }

  private buildChildren(includePath: boolean, width: number): Renderable[] {
    const { model, expanded, config = {} } = this.props;
    const children: Renderable[] = [];
    const injected = config.highlighter;
    const revision = config.themeRevision?.() ?? "";
    const highlighter: Highlight | undefined = injected === undefined ? undefined : (code, language) => {
      const cached = this.cachedHighlight;
      if (
        cached !== undefined
        && cached.highlighter === injected
        && cached.revision === revision
        && cached.language === language
        && cached.source === code
      ) return cached.rows;
      const rows = injected(code, language);
      this.cachedHighlight = { revision, language, highlighter: injected, source: code, rows };
      return rows;
    };

    if (includePath && config.showPath !== false && model.path !== undefined) {
      children.push({
        render: (inner: number) => [this.theme.fg("muted", middleTruncate(sanitizeLine(model.path ?? ""), inner))],
      });
    }

    const notices = (model.notices ?? []).flatMap((notice) => sanitizeLine(notice).split("\n"));
    if (notices.length > 0) {
      children.push({
        render: (inner: number) => notices.map((notice) => truncateNotice(this.theme, notice, inner)),
      });
    }

    const content = model.content ?? "";
    const stable = this.stableViewport(width);
    const showContent = stable !== undefined || ((model.status !== "error" || expanded) && content.length > 0);
    if (showContent) {
      const previewLines = stable !== undefined
        ? stable.previewLines
        : (!model.argsComplete && model.status !== "success" ? config.streamingPreviewLines ?? 12 : config.previewLines ?? 6);
      const limited = stable === undefined ? takeLines(content, 20000) : undefined;
      if (limited !== undefined && limited.lines.length > 1 && limited.lines.at(-1) === "" && limited.truncated === false) {
        limited.lines.pop();
      }
      const tail = stable === undefined ? undefined : tailSource(content, previewLines);
      const contentLines = stable === undefined
        ? (limited?.lines ?? []).map((text, index) => ({ text, number: index + 1 }))
        : tail?.lines ?? [];
      const minDigits = Math.max(MIN_STREAMING_GUTTER_DIGITS, config.viewport?.previousDigits?.(width) ?? 0);
      const preview: PreviewPolicy = stable === undefined
        ? {
            direction: !model.argsComplete && model.status !== "success" ? "tail" : "head",
            maxLogicalLines: previewLines,
            maxVisualRows: config.maxPreviewRows ?? DEFAULT_MAX_PREVIEW_ROWS,
            expanded,
            ...(limited?.truncated ? { hideCount: true } : {}),
          }
        : {
            direction: "tail",
            maxLogicalLines: previewLines,
            maxVisualRows: stable.capacity,
            expanded,
            minLineDigits: minDigits,
            stableViewport: {
              capacity: stable.capacity,
              previousHeight: config.viewport?.previousHeight(width) ?? 0,
              omittedBefore: tail?.omitted === true,
              safety: tail?.safety === true,
            },
          };
      const block = new CodeBlock(this.theme, {
        lines: contentLines,
        ...(model.language === undefined ? {} : { language: model.language }),
        ...(highlighter === undefined ? {} : { highlight: highlighter }),
        ...(stable !== undefined && tail !== undefined && !tail.safety && content.length <= HIGHLIGHT_CONTEXT_MAX_CHARS
          ? { highlightSource: content }
          : {}),
        showLineNumbers: config.lineNumbers !== false,
        preview,
      });
      children.push(block);
      if (stable !== undefined) {
        this.activeStableViewport = true;
        this.lastBlock = block;
        this.footerSummary = stable.capacity === 1 ? footerSummaryFor(tail, width, config.lineNumbers !== false, minDigits) : undefined;
      } else if (limited?.truncated === true) {
        children.push({
          render: (inner: number) => [truncateNotice(this.theme, "UI safety limit — available result not fully shown", inner)],
        });
      }
    }
    return children;
  }

  private renderedBlock(): CodeBlock | undefined {
    return this.lastBlock;
  }

  private stableViewport(width: number): { capacity: number; previewLines: number } | undefined {
    const { model, expanded, config = {} } = this.props;
    if (config.layout !== "omp" || config.stableStreamingViewport !== true || config.viewport === undefined) return undefined;
    if (expanded || width <= 0) return undefined;
    if (model.status === "success" || model.status === "error") return undefined;
    const capacity = Math.max(1, Math.min(
      config.streamingViewportRows ?? DEFAULT_STREAMING_VIEWPORT_ROWS,
      config.maxPreviewRows ?? DEFAULT_MAX_PREVIEW_ROWS,
    ));
    return { capacity, previewLines: config.streamingPreviewLines ?? 12 };
  }
}


function footerSummaryFor(
  tail: TailSourceResult | undefined,
  width: number,
  lineNumbers: boolean,
  minDigits: number,
): string | undefined {
  if (tail === undefined) return undefined;
  if (tail.safety) return "UI safety limit";
  const inner = width - 4;
  const digits = Math.max(
    minDigits,
    ...tail.lines.map((line) => (line.number === null ? 1 : String(line.number).length)),
  );
  const gutter = lineNumbers && inner - (digits + 1) >= 1 ? digits + 1 : 0;
  const available = Math.max(1, inner - gutter);
  const last = tail.lines.at(-1)?.text;
  const lastText = last === undefined ? "" : clampCharsTail(last, available * 2).text;
  const wrapped = lastText.length > 0 && displayWidth(lastText) > available;
  if (tail.omitted || tail.lines.length > 1 || wrapped) return "… earlier content hidden";
  return undefined;
}

function narrowError(glyph: string, label: string, width: number): string[] {
  if (width <= 1) return [glyph];
  return [truncate(`${glyph} ${label}`, width)];
}

function statusBorderTone(status: ToolStatus): Tone {
  if (status === "error") return "error";
  if (status === "running" || status === "streaming") return "accent";
  return "border";
}

function truncateNotice(theme: UiTheme, notice: string, width: number): string {
  return theme.fg("muted", truncate(sanitizeLine(notice), Math.max(1, width)));
}
