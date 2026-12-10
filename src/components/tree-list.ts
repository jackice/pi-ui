import { displayWidth, normalizeWidth, truncate } from "../core/ansi.js";
import type { UiTheme } from "../core/theme.js";

export interface TreeNode {
  id: string;
  label: string;
  children?: readonly TreeNode[];
  /** 组标题等不可选节点设为 false；缺省可选。 */
  selectable?: boolean;
  /** 行右侧对齐的次要信息；不计入 label 身份。 */
  meta?: string;
}

export interface TreeListProps {
  nodes: readonly TreeNode[];
  collapsed?: ReadonlySet<string>;
  ascii?: boolean;
  maxLines?: number;
  /** 选中节点 ID；不与 label 绑定，重复 label 仍可区分。 */
  selectedId?: string;
  /** 选中行是否处于拥有焦点的 pane；默认 true，保持 0.11.x 输出。 */
  selectedActive?: boolean;
  /** 身份优先：先给 label 至少 60% 可用宽度，再分配 meta；默认 false 保持原 meta-first。 */
  labelFirst?: boolean;
  /** 业务已提供可信分段 ANSI 时，选中不整体重着色；默认 false 保持原输出。 */
  preserveLabelTone?: boolean;
}

export interface TreeListRender {
  readonly lines: readonly string[];
  /** 与 lines 等长；仅可选节点行为节点 ID，组标题/溢出行为 undefined。 */
  readonly rows: readonly (string | undefined)[];
}

const EMPTY_RENDER: TreeListRender = { lines: [], rows: [] };

export class TreeList {
  private props: TreeListProps;
  private theme: UiTheme;
  private revision = 0;
  private cache: { width: number; revision: number; render: TreeListRender } | undefined;

  constructor(theme: UiTheme, props: TreeListProps) {
    this.theme = theme;
    this.props = props;
  }

  setProps(props: Partial<TreeListProps>): void {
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
    return this.renderRows(width).lines;
  }

  renderRows(width: number): TreeListRender {
    const limit = normalizeWidth(width);
    if (limit === 0) return EMPTY_RENDER;
    if (this.cache && this.cache.width === limit && this.cache.revision === this.revision) {
      return this.cache.render;
    }
    const render = this.build(limit);
    this.cache = { width: limit, revision: this.revision, render };
    return render;
  }

  private build(width: number): TreeListRender {
    const ascii = this.props.ascii === true;
    const collapsed = this.props.collapsed ?? new Set<string>();
    const selectedId = this.props.selectedId;
    const selectedActive = this.props.selectedActive !== false;
    const labelFirst = this.props.labelFirst === true;
    const preserveLabelTone = this.props.preserveLabelTone === true;
    const maxLines = positive(this.props.maxLines, Number.POSITIVE_INFINITY);
    const lines: string[] = [];
    const rows: (string | undefined)[] = [];
    let overflow = false;

    const push = (line: string, rowId: string | undefined): void => {
      if (lines.length < maxLines) {
        lines.push(truncate(line, width));
        rows.push(rowId);
        return;
      }
      overflow = true;
    };

    const walk = (nodes: readonly TreeNode[], ancestors: readonly boolean[]): void => {
      nodes.forEach((node, index) => {
        if (overflow) return;
        const isLast = index === nodes.length - 1;
        const connector = ascii ? (isLast ? "`- " : "|- ") : isLast ? "└─ " : "├─ ";
        const pipe = ascii ? "|  " : "│  ";
        const indent = ancestors.map((last) => (last ? "   " : pipe)).join("");
        const hasChildren = node.children !== undefined && node.children.length > 0;
        const isCollapsed = collapsed.has(node.id);
        const marker = hasChildren
          ? isCollapsed
            ? ascii
              ? "> "
              : "▸ "
            : ascii
              ? "v "
              : "▾ "
          : "  ";
        const selectable = node.selectable !== false;
        const selected = selectable && selectedId !== undefined && node.id === selectedId;
        const prefix = selectedId === undefined ? "" : selected ? "› " : "  ";
        const lead = prefix + this.theme.fg("border", indent + connector) + this.theme.fg("muted", marker);
        const available = Math.max(0, width - displayWidth(lead));
        let meta = node.meta === undefined ? undefined : truncate(node.meta, Math.max(0, available - 1));
        if (labelFirst && meta !== undefined) {
          const identity = Math.min(displayWidth(node.label), Math.max(8, Math.floor(available * 0.6)));
          meta = truncate(meta, Math.max(0, available - identity - 1));
        }
        const metaWidth = meta === undefined ? 0 : displayWidth(meta);
        const labelBudget = Math.max(0, available - (metaWidth > 0 ? metaWidth + 1 : 0));
        const label = truncate(node.label, labelBudget);
        const labelText = selected && !preserveLabelTone ? this.theme.fg(selectedActive ? "accent" : "text", label) : label;
        const line = meta === undefined || metaWidth === 0
          ? lead + labelText
          : lead + labelText + " ".repeat(Math.max(1, available - displayWidth(label) - metaWidth)) + meta;
        push(line, selectable ? node.id : undefined);
        if (hasChildren && !isCollapsed && node.children !== undefined) {
          walk(node.children, [...ancestors, isLast]);
        }
      });
    };

    walk(this.props.nodes, []);

    if (overflow && lines.length > 0) {
      lines[lines.length - 1] = truncate(this.theme.fg("muted", "…"), width);
      rows[rows.length - 1] = undefined;
    }
    return { lines, rows };
  }
}

function positive(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return fallback;
  return Math.floor(value);
}
