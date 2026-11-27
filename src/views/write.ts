import { middleTruncate, sanitizeLine, truncate } from "../core/ansi.js";
import { UI_MAX_LINES, takeLines } from "../core/limits.js";
import { CodeBlock, type Highlight } from "../components/code-block.js";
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

export class WriteView {
  private props: WriteViewProps;
  private theme: UiTheme;
  private cachedHighlight: { revision: string; language: string | undefined; source: string; rows: readonly string[] } | undefined;

  constructor(theme: UiTheme, props: WriteViewProps) {
    this.theme = theme;
    this.props = props;
  }

  setProps(props: WriteViewProps): void {
    this.props = props;
    this.cachedHighlight = undefined;
  }

  setTheme(theme: UiTheme): void {
    this.theme = theme;
    this.cachedHighlight = undefined;
  }

  invalidate(): void {}

  render(width: number): readonly string[] {
    if (this.props.config?.layout === "omp") return this.renderOmp(width);
    return this.renderLegacy(width);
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
      children: this.buildChildren(true),
    }).render(width);
  }

  private renderOmp(width: number): readonly string[] {
    const { model, config = {} } = this.props;
    const status = STATUS[model.status];
    if (width <= 0) return [];
    if (width <= 6 && model.status === "error") return narrowError(status.glyph, "Write", width);
    const children = this.buildChildren(false);
    const header: FrameLabelPart[] = [{ text: "Write", priority: 10 }];
    if (config.showPath !== false && model.path !== undefined) {
      header.push({ text: model.path, tone: "muted", priority: 2, truncate: "middle" });
    }
    if (model.status === "success" && model.lineCount !== undefined) {
      header.push({ text: `${model.lineCount} lines`, tone: "muted", priority: 8 });
    }

    return new Panel(this.theme, {
      title: "",
      frame: {
        header,
        sections: children.length === 0 ? [] : [{ children }],
        ...(model.status === "success" ? {} : { footer: [{ text: status.glyph, tone: status.tone }] }),
        borderTone: statusBorderTone(model.status),
      },
      border: "rounded",
      paddingX: 1,
      children: [],
    }).render(width);
  }

  private buildChildren(includePath: boolean): Renderable[] {
    const { model, expanded, config = {} } = this.props;
    const children: Renderable[] = [];
    const injected = config.highlighter;
    const revision = config.themeRevision?.() ?? '';
    const highlighter: Highlight | undefined = injected === undefined ? undefined : (code, language) => {
      const cached = this.cachedHighlight;
      if (cached !== undefined && cached.revision === revision && cached.language === language && cached.source === code) return cached.rows;
      const rows = injected(code, language);
      this.cachedHighlight = { revision, language, source: code, rows };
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

    const showContent = (model.status !== "error" || expanded) && (model.content?.length ?? 0) > 0;
    if (showContent) {
      const streaming = !model.argsComplete && model.status !== "success";
      const previewLines = streaming ? config.streamingPreviewLines ?? 12 : config.previewLines ?? 6;
      const limited = takeLines(model.content ?? "", UI_MAX_LINES);
      const contentLines = limited.lines;
      if (contentLines.length > 1 && contentLines.at(-1) === "" && limited.truncated === false) contentLines.pop();
      children.push(new CodeBlock(this.theme, {
        lines: contentLines.map((text, index) => ({ text, number: index + 1 })),
        ...(model.language === undefined ? {} : { language: model.language }),
        ...(highlighter === undefined ? {} : { highlight: highlighter }),
        showLineNumbers: config.lineNumbers !== false,
        preview: {
          direction: streaming ? "tail" : "head",
          maxLogicalLines: previewLines,
          maxVisualRows: config.maxPreviewRows ?? 18,
          expanded,
          ...(limited.truncated ? { hideCount: true } : {}),
        },
      }));
      if (limited.truncated) {
        children.push({
          render: (inner: number) => [truncateNotice(this.theme, "UI safety limit — available result not fully shown", inner)],
        });
      }
    }
    return children;
  }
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
