import { normalizeWidth, sanitizeLine } from "../core/ansi.js";
import { fromPiTheme, type ThemeLike, type Tone, type UiTheme } from "../core/theme.js";
import type { Renderable } from "../core/layout.js";
import { Panel } from "../components/panel.js";

export const DEBUG_VIEW_API_VERSION = 1;

export type DebugToolStatus = "pending" | "streaming" | "running" | "success" | "error" | "unknown";

export interface DebugTruncation {
  truncated: boolean;
  shown?: number;
  total?: number;
  unknownTotal?: boolean;
}

export interface DebugLocationView {
  path: string;
  line: number;
  column?: number;
}

export interface DebugSessionView {
  kind: "session";
  programLabel?: string;
  stopReason?: string;
  location?: DebugLocationView;
  adapterLabel?: string;
  sessionState?: string;
}

export interface DebugBreakpointView {
  path: string;
  requestedLine: number;
  actualLine?: number;
  verified: boolean;
  message?: string;
}

export interface DebugThreadView {
  id: number;
  name: string;
  state: "stopped" | "running" | "unknown";
}

export interface DebugStackFrameView {
  name: string;
  location?: DebugLocationView;
  current?: boolean;
}

export interface DebugScopeView {
  name: string;
  expensive: boolean;
}

export interface DebugVariableView {
  name: string;
  type?: string;
  valuePreview: string;
  hasChildren: boolean;
}

export interface DebugOutputView {
  lines: readonly string[];
  lost: boolean;
  truncated: boolean;
}

export interface DebugMessageView {
  message: string;
  tone?: "muted" | "warning" | "error";
}

interface DebugViewBase {
  title: string;
  action: string;
  toolStatus: DebugToolStatus;
  adapterLabel?: string;
  sessionLabel?: string;
  sessionState?: string;
  elapsedMs?: number;
  notice?: string;
  truncation?: DebugTruncation;
}

export type DebugViewModel =
  | (DebugViewBase & { kind: "session"; session: DebugSessionView })
  | (DebugViewBase & { kind: "breakpoints"; breakpoints: readonly DebugBreakpointView[] })
  | (DebugViewBase & { kind: "threads"; threads: readonly DebugThreadView[] })
  | (DebugViewBase & { kind: "stack"; frames: readonly DebugStackFrameView[] })
  | (DebugViewBase & { kind: "scopes"; scopes: readonly DebugScopeView[] })
  | (DebugViewBase & { kind: "variables"; variables: readonly DebugVariableView[] })
  | (DebugViewBase & { kind: "output"; output: DebugOutputView })
  | (DebugViewBase & { kind: "message"; messageView: DebugMessageView });

export interface DebugViewProps {
  model: DebugViewModel;
  expanded?: boolean;
  maxCollapsedRows?: number;
  maxExpandedRows?: number;
}

const DEFAULTS = { maxCollapsedRows: 12, maxExpandedRows: 200 } as const;

const STATUS: Readonly<Record<DebugToolStatus, { glyph: string; tone: Tone }>> = {
  pending: { glyph: "○", tone: "muted" },
  streaming: { glyph: "●", tone: "accent" },
  running: { glyph: "●", tone: "accent" },
  success: { glyph: "✓", tone: "success" },
  error: { glyph: "✗", tone: "error" },
  unknown: { glyph: "?", tone: "muted" },
};

const THREAD_STATE: Readonly<Record<DebugThreadView["state"], { glyph: string; tone: Tone; label: string }>> = {
  stopped: { glyph: "■", tone: "muted", label: "stopped" },
  running: { glyph: "●", tone: "accent", label: "running" },
  unknown: { glyph: "?", tone: "muted", label: "unknown" },
};

export class DebugView {
  private props: DebugViewProps;
  private theme: UiTheme;
  private revision = 0;
  private cache: { width: number; revision: number; lines: readonly string[] } | undefined;

  constructor(theme: ThemeLike, props: DebugViewProps) {
    this.theme = fromPiTheme(theme);
    this.props = props;
  }

  setProps(props: DebugViewProps): void {
    this.props = props;
    this.invalidate();
  }

  setTheme(theme: ThemeLike): void {
    this.theme = fromPiTheme(theme);
    this.invalidate();
  }

  invalidate(): void {
    this.revision++;
    this.cache = undefined;
  }

  render(width: number): string[] {
    const limit = normalizeWidth(width);
    if (limit === 0) return [];
    if (this.cache && this.cache.width === limit && this.cache.revision === this.revision) {
      return [...this.cache.lines];
    }
    const lines = this.build(limit);
    this.cache = { width: limit, revision: this.revision, lines };
    return [...lines];
  }

  private build(width: number): readonly string[] {
    const model = this.props.model;
    const status = STATUS[model.toolStatus];
    const expanded = this.props.expanded === true;
    const configured = expanded ? this.props.maxExpandedRows : this.props.maxCollapsedRows;
    const maxRows = limitRows(configured, expanded ? DEFAULTS.maxExpandedRows : DEFAULTS.maxCollapsedRows);

    const rows = this.rows(model);
    if (model.notice !== undefined && model.notice.length > 0) {
      rows.unshift(this.theme.fg("warning", sanitizeRow(model.notice)));
    }
    const shown = rows.slice(0, maxRows);
    if (rows.length > maxRows) {
      const omitted = rows.length - maxRows;
      shown.push(this.theme.fg("muted", `… ${omitted} more`));
    }
    if (model.truncation?.truncated === true) {
      const shownCount = model.truncation.shown ?? rows.length;
      const total =
        model.truncation.unknownTotal === true ? "unknown total" : `${model.truncation.total ?? "?"} total`;
      shown.push(this.theme.fg("muted", `… truncated (${shownCount} shown, ${total})`));
    }

    const meta: string[] = [];
    if (model.action.length > 0) meta.push(sanitizeRow(model.action));
    const inSessionBody = model.kind === "session";
    const adapter = model.adapterLabel ?? (inSessionBody ? model.session.adapterLabel : undefined);
    if (adapter !== undefined && !inSessionBody) meta.push(sanitizeRow(adapter));
    if (model.sessionLabel !== undefined) meta.push(sanitizeRow(model.sessionLabel));
    const state = model.sessionState ?? (inSessionBody ? model.session.sessionState : undefined);
    if (state !== undefined && !inSessionBody) meta.push(sanitizeRow(state));
    if (model.elapsedMs !== undefined) meta.push(`${model.elapsedMs}ms`);

    const children: Renderable[] = [
      {
        render: (inner: number): readonly string[] => {
          void inner;
          return shown;
        },
      },
    ];
    return new Panel(this.theme, {
      title: sanitizeRow(model.title),
      titleRight: [this.theme.fg(status.tone, status.glyph), ...meta].join(" · "),
      tone: status.tone,
      border: "rounded",
      paddingX: 1,
      children,
    }).render(width);
  }

  private rows(model: DebugViewModel): string[] {
    if (model.kind === "session") return this.sessionRows(model.session, model);
    if (model.kind === "breakpoints") return model.breakpoints.map((item) => this.breakpointRow(item));
    if (model.kind === "threads") return model.threads.map((item) => this.threadRow(item));
    if (model.kind === "stack") return model.frames.map((item) => this.frameRow(item));
    if (model.kind === "scopes") {
      return model.scopes.map((item) => {
        const name = this.theme.fg("text", sanitizeRow(item.name));
        return item.expensive
          ? `${name} ${this.theme.fg("warning", "[expensive]")}`
          : name;
      });
    }
    if (model.kind === "variables") return model.variables.map((item) => this.variableRow(item));
    if (model.kind === "output") return this.outputRows(model.output);
    const tone: Tone = model.messageView.tone ?? "muted";
    return [this.theme.fg(tone, sanitizeRow(model.messageView.message))];
  }

  private sessionRows(session: DebugSessionView, model: DebugViewModel): string[] {
    const rows: string[] = [];
    if (session.programLabel !== undefined) {
      rows.push(`${this.theme.fg("muted", "program")} ${sanitizeRow(session.programLabel)}`);
    }
    const adapter = model.adapterLabel ?? session.adapterLabel;
    if (adapter !== undefined) rows.push(`${this.theme.fg("muted", "adapter")} ${sanitizeRow(adapter)}`);
    const state = model.sessionState ?? session.sessionState;
    if (state !== undefined) rows.push(`${this.theme.fg("muted", "state")} ${sanitizeRow(state)}`);
    if (session.stopReason !== undefined) {
      rows.push(`${this.theme.fg("muted", "stop")} ${sanitizeRow(session.stopReason)}`);
    }
    if (session.location !== undefined) {
      rows.push(`${this.theme.fg("muted", "at")} ${sanitizeRow(locationText(session.location))}`);
    }
    return rows;
  }

  private breakpointRow(item: DebugBreakpointView): string {
    const text = sanitizeRow(breakpointText(item));
    if (!item.verified) {
      return `${this.theme.fg("warning", "○")} ${text} ${this.theme.fg("warning", "[unverified]")}`;
    }
    return `${this.theme.fg("success", "●")} ${text}`;
  }

  private threadRow(item: DebugThreadView): string {
    const state = THREAD_STATE[item.state];
    return `${this.theme.fg(state.tone, state.glyph)} ${sanitizeRow(item.name)} ${this.theme.fg("muted", `(${state.label})`)}`;
  }

  private frameRow(item: DebugStackFrameView): string {
    const marker = item.current === true ? this.theme.fg("accent", "▸") : " ";
    const location = item.location === undefined ? "" : ` ${this.theme.fg("muted", sanitizeRow(locationText(item.location)))}`;
    return `${marker} ${sanitizeRow(item.name)}${location}`;
  }

  private variableRow(item: DebugVariableView): string {
    const marker = item.hasChildren ? this.theme.fg("muted", "▸") : " ";
    const type = item.type === undefined ? "" : this.theme.fg("muted", `: ${sanitizeRow(item.type)}`);
    const value = sanitizeRow(item.valuePreview);
    return `${marker} ${sanitizeRow(item.name)}${type} = ${value}`;
  }

  private outputRows(output: DebugOutputView): string[] {
    const rows = output.lines.map((line) => this.theme.fg("text", sanitizeRow(line)));
    if (output.lost) rows.push(this.theme.fg("warning", "[output lost]"));
    if (output.truncated) rows.push(this.theme.fg("muted", "[output truncated]"));
    return rows;
  }
}

function breakpointText(item: DebugBreakpointView): string {
  const actual = item.actualLine;
  const location =
    actual === undefined || actual === item.requestedLine
      ? `${item.path}:${item.requestedLine}`
      : `${item.path}:${item.requestedLine} → ${actual}`;
  return item.message === undefined || item.message.length === 0 ? location : `${location} — ${item.message}`;
}

function locationText(location: DebugLocationView): string {
  return location.column === undefined
    ? `${location.path}:${location.line}`
    : `${location.path}:${location.line}:${location.column}`;
}

function sanitizeRow(text: string): string {
  return sanitizeLine(text).replace(/\n/g, " ");
}

function limitRows(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return fallback;
  return Math.floor(value);
}
