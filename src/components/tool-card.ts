import { sanitizeLine, truncate } from "../core/ansi.js";
import { sanitizeSgr } from "../core/safe-sgr.js";
import { Panel, type PanelFrameOptions, type Renderable } from "./panel.js";
import type { Tone, UiTheme } from "../core/theme.js";

export type ToolStatus = "pending" | "streaming" | "running" | "success" | "error" | "unknown";

export interface ToolCardSection {
  title?: string;
  rows: readonly string[];
}

export interface ToolCardProps {
  title: string;
  status: ToolStatus;
  meta?: readonly string[];
  sections?: readonly ToolCardSection[];
  frame?: PanelFrameOptions;
  /** 缺省 true；false 时隐藏 legacy 标题/状态，frame 显式 header 仍然生效。 */
  showHeader?: boolean;
  /** opt-in：标题右侧状态同时显示语义文字（如 ✓ succeeded）。默认仅 glyph。 */
  showStatusText?: boolean;
}

const STATUS: Readonly<Record<ToolStatus, { glyph: string; tone: Tone; label: string }>> = {
  pending: { glyph: "○", tone: "muted", label: "queued" },
  streaming: { glyph: "●", tone: "accent", label: "running" },
  running: { glyph: "●", tone: "accent", label: "running" },
  success: { glyph: "✓", tone: "success", label: "succeeded" },
  error: { glyph: "✗", tone: "error", label: "failed" },
  unknown: { glyph: "?", tone: "muted", label: "unknown" },
};

export class ToolCard {
  private props: ToolCardProps;
  private theme: UiTheme;
  private revision = 0;
  private cache: { width: number; revision: number; lines: readonly string[] } | undefined;

  constructor(theme: UiTheme, props: ToolCardProps) {
    this.theme = theme;
    this.props = props;
  }

  setProps(props: Partial<ToolCardProps>): void {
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
    if (this.cache && this.cache.width === width && this.cache.revision === this.revision) return this.cache.lines;
    const lines = this.build(width);
    this.cache = { width, revision: this.revision, lines };
    return lines;
  }

  private build(width: number): readonly string[] {
    const status = STATUS[this.props.status];
    const meta = (this.props.meta ?? []).map(sanitizeLine).filter((item) => item.length > 0);
    const statusText = this.props.showStatusText === true ? `${status.glyph} ${status.label}` : status.glyph;
    const sections = (this.props.sections ?? []).filter((section) => section.rows.length > 0);
    const children: Renderable[] = this.props.frame?.sections === undefined
      ? [{ render: (inner: number) => this.renderSections(sections, inner) }]
      : [];
    const showHeader = this.props.showHeader !== false;
    // Panel 的 legacy titleRight 会 sanitize 后统一涂成 muted；状态色必须走结构化 frame label，
    // 否则 ✓/● 与语义状态永远显示为白色。
    const frame = showHeader || this.props.frame !== undefined
      ? {
          ...this.props.frame,
          ...(this.props.frame?.header === undefined && showHeader
            ? { header: [{ text: sanitizeLine(this.props.title), tone: status.tone }] }
            : {}),
          ...(this.props.frame?.headerRight === undefined && showHeader
            ? {
                headerRight: [
                  { text: statusText, tone: status.tone },
                  ...meta.map((text) => ({ text, tone: "muted" as const })),
                ],
              }
            : {}),
        }
      : undefined;
    return new Panel(this.theme, {
      title: "",
      titleRight: "",
      tone: status.tone,
      border: "rounded",
      paddingX: 1,
      ...(frame === undefined ? {} : { frame }),
      children,
    }).render(width);
  }

  private renderSections(sections: readonly ToolCardSection[], width: number): string[] {
    const lines: string[] = [];
    for (const [index, section] of sections.entries()) {
      if (index > 0) lines.push("");
      if (section.title !== undefined) lines.push(this.theme.fg("accent", truncate(sanitizeLine(section.title), width)));
      for (const row of section.rows) lines.push(truncate(sanitizeSgr(row, true), width));
    }
    return lines;
  }
}
