import { sanitizeLine } from "../core/ansi.js";
import type { Renderable } from "../core/layout.js";
import type { Tone, UiTheme } from "../core/theme.js";
import { Panel } from "../components/panel.js";

export type LspToolStatus = "pending" | "streaming" | "running" | "success" | "error" | "unknown";

export interface LspTruncation {
  truncated: boolean;
  shown?: number;
  total?: number;
  unknownTotal?: boolean;
}

export interface LspLocationView {
  path: string;
  line: number;
  column: number;
  external?: boolean;
}

export interface LspSymbolView {
  name: string;
  kind: string;
  path: string;
  line: number;
  column: number;
  depth?: number;
}

export type LspDiagnosticSeverity = "error" | "warning" | "info" | "hint" | "diagnostic";

export interface LspDiagnosticView {
  path: string;
  line: number;
  column: number;
  severity: LspDiagnosticSeverity;
  code?: string;
  message: string;
  freshness?: "fresh" | "stale" | "unverified" | "pending" | "none";
}

export interface LspServerStatusView {
  label: string;
  state: string;
}

interface LspViewBase {
  title: string;
  action: string;
  toolStatus: LspToolStatus;
  serverLabel?: string;
  elapsedMs?: number;
  notice?: string;
  truncation?: LspTruncation;
}

export type LspViewModel =
  | (LspViewBase & { kind: "locations"; locations: readonly LspLocationView[] })
  | (LspViewBase & { kind: "hover"; text: string })
  | (LspViewBase & { kind: "symbols"; symbols: readonly LspSymbolView[] })
  | (LspViewBase & { kind: "diagnostics"; diagnostics: readonly LspDiagnosticView[] })
  | (LspViewBase & { kind: "server-status"; servers: readonly LspServerStatusView[] })
  | (LspViewBase & { kind: "message"; message: string; tone?: "muted" | "warning" | "error" });

export interface LspViewProps {
  model: LspViewModel;
  expanded?: boolean;
  maxCollapsedRows?: number;
  maxExpandedRows?: number;
}

const DEFAULTS = { maxCollapsedRows: 12, maxExpandedRows: 200 } as const;

const STATUS: Readonly<Record<LspToolStatus, { glyph: string; tone: Tone }>> = {
  pending: { glyph: "○", tone: "muted" },
  streaming: { glyph: "●", tone: "accent" },
  running: { glyph: "●", tone: "accent" },
  success: { glyph: "✓", tone: "success" },
  error: { glyph: "✗", tone: "error" },
  unknown: { glyph: "?", tone: "muted" },
};

const SEVERITY_TONE: Readonly<Record<LspDiagnosticSeverity, Tone>> = {
  error: "error",
  warning: "warning",
  info: "muted",
  hint: "muted",
  diagnostic: "muted",
};

export class LspView {
  private props: LspViewProps;
  private theme: UiTheme;
  private panel: Panel;

  constructor(theme: UiTheme, props: LspViewProps) {
    this.theme = theme;
    this.props = props;
    this.panel = this.buildPanel();
  }

  setProps(props: Partial<LspViewProps>): void {
    this.props = { ...this.props, ...props };
    this.panel = this.buildPanel();
  }

  setTheme(theme: UiTheme): void {
    this.theme = theme;
    this.panel = this.buildPanel();
  }

  invalidate(): void {
    this.panel.invalidate();
  }

  render(width: number): readonly string[] {
    return this.panel.render(width);
  }

  private buildPanel(): Panel {
    const model = this.props.model;
    const status = STATUS[model.toolStatus];
    const expanded = this.props.expanded === true;
    const maxRows = expanded ? DEFAULTS.maxExpandedRows : DEFAULTS.maxCollapsedRows;
    const rows = this.rows(model);
    const shown = rows.slice(0, maxRows);
    if (rows.length > maxRows) shown.push(this.theme.fg("muted", `… ${rows.length - maxRows} more`));
    if (model.notice !== undefined && model.notice.length > 0) {
      shown.unshift(this.theme.fg("warning", sanitizeLine(model.notice)));
    }
    if (model.truncation?.truncated === true) {
      const total = model.truncation.unknownTotal === true ? "unknown total" : `${model.truncation.total ?? "?"} total`;
      shown.push(this.theme.fg("muted", `… truncated (${model.truncation.shown ?? shown.length} shown, ${total})`));
    }
    const meta: string[] = [];
    if (model.serverLabel !== undefined) meta.push(model.serverLabel);
    if (model.elapsedMs !== undefined) meta.push(`${model.elapsedMs}ms`);
    const children: Renderable[] = [
      {
        render: (width: number): readonly string[] => {
          void width;
          return shown;
        },
      },
    ];
    return new Panel(this.theme, {
      title: model.title,
      titleRight: [this.theme.fg(status.tone, status.glyph), ...meta].join(" · "),
      tone: status.tone,
      border: "rounded",
      paddingX: 1,
      children,
    });
  }

  private rows(model: LspViewModel): string[] {
    if (model.kind === "hover") return model.text.split("\n").map(sanitizeRow);
    if (model.kind === "message") return [this.theme.fg(model.tone ?? "muted", sanitizeRow(model.message))];
    if (model.kind === "locations") {
      return model.locations.map((location) => {
        const prefix = location.external === true ? "↗ " : "";
        return sanitizeRow(`${prefix}${location.path}:${location.line}:${location.column}`);
      });
    }
    if (model.kind === "symbols") {
      return model.symbols.map((symbol) => {
        const indent = "  ".repeat(Math.min(Math.max(symbol.depth ?? 0, 0), 8));
        return sanitizeRow(`${indent}${symbol.name} [${symbol.kind}] ${symbol.path}:${symbol.line}:${symbol.column}`);
      });
    }
    if (model.kind === "diagnostics") {
      return model.diagnostics.map((diagnostic) => {
        const code = diagnostic.code === undefined ? "" : `(${diagnostic.code})`;
        const freshness = diagnostic.freshness === undefined || diagnostic.freshness === "fresh" ? "" : ` [${diagnostic.freshness}]`;
        const body = `${diagnostic.path}:${diagnostic.line}:${diagnostic.column} ${diagnostic.message}${code}${freshness}`;
        return `${this.theme.fg(SEVERITY_TONE[diagnostic.severity], diagnostic.severity)} ${sanitizeRow(body)}`;
      });
    }
    return model.servers.map((server) => sanitizeRow(`${server.label} ${server.state}`));
  }
}

function sanitizeRow(text: string): string {
  return sanitizeLine(text);
}
