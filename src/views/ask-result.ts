import { Panel } from "../components/panel.js";
import { displayWidth, normalizeWidth, truncate, wrap } from "../core/ansi.js";
import { sanitizeAskText } from "../core/ask-text.js";
import type { Renderable } from "../core/layout.js";
import type { Tone, UiTheme } from "../core/theme.js";

interface AskResultAnswer {
  readonly kind: "option" | "other" | "text";
  readonly text: string;
  readonly note?: string;
}

interface AskResultQuestion {
  readonly id: string;
  readonly question: string;
  readonly answers: readonly AskResultAnswer[];
}

export interface AskResultViewModel {
  readonly status: "submitted" | "discuss" | "cancelled" | "unavailable" | "busy" | "invalid" | "failed";
  readonly questions: readonly AskResultQuestion[];
  readonly message?: string;
  readonly expanded: boolean;
  readonly framed: boolean;
}

const TERMINALS = {
  submitted: { title: "Ask", tone: "accent", message: "Historical result unavailable." },
  discuss: { title: "Ask · Discuss", tone: "accent", message: "Discussion unavailable." },
  cancelled: { title: "Ask · Cancelled", tone: "muted", message: "No answers were submitted." },
  unavailable: { title: "Ask · Unavailable", tone: "warning", message: "Interactive questions are not available here." },
  busy: { title: "Ask · Busy", tone: "warning", message: "Another question is already active." },
  invalid: { title: "Ask · Invalid", tone: "error", message: "The question parameters are invalid." },
  failed: { title: "Ask · Failed", tone: "error", message: "The question could not be completed." },
} as const satisfies Record<AskResultViewModel["status"], { title: string; tone: Tone; message: string }>;

const COMPACT = { title: 1, answers: 2, notes: 1, total: 32 };
const EXPANDED = { title: 2, answers: 10, notes: 4, total: 128 };
const MIN_FRAME_WIDTH = 24;
const EMPTY_LINES: readonly string[] = [];

type Budget = typeof COMPACT;

interface TextStyle {
  readonly width: number;
  readonly first: string;
  readonly rest: string;
  readonly tone: Tone;
}

interface Preview {
  readonly lines: readonly string[];
  readonly omittedLines: number;
}

interface CachedLayout {
  readonly width: number;
  readonly lines: readonly string[];
}

interface AnswerPreview {
  readonly preview: Preview;
  readonly confirmed: boolean;
  readonly label: string;
  readonly noteText: string | undefined;
  note?: Preview;
}

export class AskResultView implements Renderable {
  private recent: CachedLayout | undefined;
  private previous: CachedLayout | undefined;

  constructor(private theme: UiTheme, private props: AskResultViewModel) {}

  setProps(props: AskResultViewModel): void {
    this.props = props;
    this.invalidate();
  }

  setTheme(theme: UiTheme): void {
    this.theme = theme;
    this.invalidate();
  }

  invalidate(): void {
    this.recent = undefined;
    this.previous = undefined;
  }

  dispose(): void {
    this.invalidate();
  }

  render(width: number): readonly string[] {
    const limit = normalizeWidth(width);
    if (limit === 0) return EMPTY_LINES;
    const { recent, previous } = this;
    if (recent?.width === limit) return recent.lines;
    if (previous?.width === limit) {
      this.recent = previous;
      this.previous = recent;
      return previous.lines;
    }

    const { theme, props } = this;
    const terminal = TERMINALS[props.status];
    const budget = props.expanded ? EXPANDED : COMPACT;
    let lines: readonly string[];
    if (props.framed && limit >= MIN_FRAME_WIDTH) {
      const panel = new Panel(theme, {
        frame: { header: [{ text: terminal.title, tone: terminal.tone }] },
        children: [{ render: (inner) => renderBody(props, theme, budget, inner) }],
      });
      lines = panel.render(limit);
    } else {
      const header = [theme.fg(terminal.tone, truncate(terminal.title, limit))];
      lines = limit <= 2 ? header : renderBody(props, theme, budget, limit, header);
    }

    this.recent = { width: limit, lines };
    this.previous = recent;
    return lines;
  }
}

function renderBody(
  vm: AskResultViewModel,
  theme: UiTheme,
  budget: Budget,
  width: number,
  lines: string[] = [],
): readonly string[] {
  const questionStyle: TextStyle = { width, first: "", rest: "", tone: "text" };
  if (vm.status !== "submitted" || vm.questions.length === 0) {
    const message = vm.status === "submitted" ? "" : sanitizeAskText(vm.message ?? "");
    const terminal = TERMINALS[vm.status];
    const preview = wrapPreview(message.trim() ? message : terminal.message, width, budget.answers);
    const style = vm.status === "discuss" ? questionStyle : { ...questionStyle, tone: "muted" as const };
    appendPreview(lines, preview, style, theme, omission(preview.omittedLines));
    return lines;
  }

  const inset = width >= 12 ? "  " : "";
  const titleStyle: TextStyle = width >= 6
    ? { width: width - 3, first: "Q: ", rest: " > ", tone: "text" }
    : questionStyle;
  const mark = width >= 6 ? `${theme.fg("success", "✓")} ` : "";
  const rest = mark ? `${inset}  ` : inset;
  const answerStyle: TextStyle = { width: width - rest.length, first: inset + mark, rest, tone: "text" };
  const missingStyle: TextStyle = { width: width - inset.length, first: inset, rest: inset, tone: "muted" };
  const noteRest = inset.repeat(3);
  const noteStyle: TextStyle = { width: width - noteRest.length, first: inset.repeat(2), rest: noteRest, tone: "muted" };

  // 先为所有题保留一行题目、一行答案，再按原题序消耗实际需要的额外行。
  let spare = budget.total - vm.questions.length * 2;
  for (const question of vm.questions) {
    const text = sanitizeAskText(question.question);
    const title = wrapPreview(text.trim() ? text : "Question unavailable", titleStyle.width, Math.min(budget.title, spare + 1));
    appendPreview(lines, title, titleStyle, theme, omission(title.omittedLines));
    spare -= title.lines.length - 1;

    const answerBudget = Math.min(budget.answers, spare + 1);
    let answerRows = answerBudget;
    const answers: AnswerPreview[] = [];
    let omittedAnswerLines = 0;
    for (const answer of question.answers) {
      if (answerRows === 0) break;
      const label = sanitizeAskText(answer.text);
      const confirmed = label.trim().length > 0;
      let value = confirmed ? label : "Answer unavailable";
      let prefix = "";
      if (confirmed) {
        if (answer.kind === "other") prefix = "Other: ";
        else if (answer.kind === "text") prefix = "Text: ";
        else if (/^(?:Other(?::|\s*$)|Text:)/.test(label.trimStart())) {
          value = label.trim() === "Other" ? "Other (option)" : `Option: ${label}`;
        }
      }
      const preview = wrapPreview(value, (confirmed ? answerStyle : missingStyle).width, answerRows, prefix);
      answers.push({ preview, confirmed, label, noteText: confirmed && answer.kind === "option" ? answer.note : undefined });
      answerRows -= preview.lines.length;
      omittedAnswerLines += preview.omittedLines;
    }
    if (answers.length === 0) {
      lines.push(missingStyle.first + theme.fg("muted", truncate("Answer unavailable", missingStyle.width)));
      continue;
    }
    spare -= answerBudget - answerRows - 1;

    const noteCount = question.answers.reduce((count, answer) =>
      count + (answer.kind === "option" && answer.note !== undefined ? 1 : 0), 0);
    let noteRows = Math.min(budget.notes, spare);
    let lastNote: AnswerPreview | undefined;
    let shownNotes = 0;
    let omittedNoteLines = 0;
    // 仅展开能与可见选项相邻的备注；未显示的备注计入明确的省略提示。
    for (const answer of answers) {
      if (noteRows === 0) break;
      if (answer.noteText === undefined) continue;
      const note = sanitizeAskText(answer.noteText);
      if (!note.trim()) continue;
      const preview = wrapPreview(note, noteStyle.width, noteRows, `Note · ${answer.label}: `);
      answer.note = preview;
      lastNote = answer;
      noteRows -= preview.lines.length;
      spare -= preview.lines.length;
      shownNotes++;
      omittedNoteLines += preview.omittedLines;
    }

    const omittedNotes = noteCount - shownNotes;
    const standaloneNoteMarker = lastNote === undefined && omittedNotes > 0 && noteRows > 0;
    const noteMarker = omission(omittedNoteLines, 0, omittedNotes);
    const answerMarker = omission(
      omittedAnswerLines,
      question.answers.length - answers.length,
      lastNote === undefined && !standaloneNoteMarker ? omittedNotes : 0,
    );
    const lastAnswer = answers.at(-1);
    for (const answer of answers) {
      appendPreview(lines, answer.preview, answer.confirmed ? answerStyle : missingStyle, theme,
        answer === lastAnswer ? answerMarker : "");
      if (answer.note !== undefined) {
        appendPreview(lines, answer.note, noteStyle, theme, answer === lastNote ? noteMarker : "");
      }
    }
    if (standaloneNoteMarker) {
      lines.push(noteStyle.first + theme.fg("muted", displayWidth(noteMarker) <= noteStyle.width ? noteMarker : "…"));
      spare--;
    }
  }
  return lines;
}

function wrapPreview(text: string, width: number, rows: number, prefix = ""): Preview {
  const blankPrefix = /^(?:[^\S\n]*\n)+/.exec(text)?.[0];
  let skipped = 0;
  if (blankPrefix !== undefined) {
    let blankRows = 0;
    for (let i = blankPrefix.indexOf("\n"); i !== -1; i = blankPrefix.indexOf("\n", i + 1)) blankRows++;
    // 当行预算只能显示开头的空行时，保留可识别的内容，并将略过的空行计入提示。
    if (blankRows >= rows) {
      text = text.slice(blankPrefix.length);
      skipped = blankRows;
    }
  }
  const value = prefix + text;
  const lines = !value.includes("\n") && displayWidth(value) <= width ? [value] : wrap(value, width);
  const omittedLines = Math.max(0, lines.length - rows);
  if (omittedLines > 0) lines.length = rows;
  return { lines, omittedLines: omittedLines + skipped };
}

function omission(lines: number, items = 0, notes = 0): string {
  if (lines === 0 && items === 0 && notes === 0) return "";
  const parts: string[] = [];
  if (lines > 0) parts.push(`+${lines} ${lines === 1 ? "line" : "lines"}`);
  if (items > 0) parts.push(`+${items} ${items === 1 ? "item" : "items"}`);
  if (notes > 0) parts.push(`+${notes} ${notes === 1 ? "note" : "notes"}`);
  return `… ${parts.join(" · ")}`;
}

function appendPreview(output: string[], preview: Preview, style: TextStyle, theme: UiTheme, marker: string): void {
  for (const [index, line] of preview.lines.entries()) {
    const prefix = index === 0 ? style.first : style.rest;
    if (!marker || index + 1 < preview.lines.length) {
      output.push(prefix + theme.fg(style.tone, truncate(line, style.width)));
      continue;
    }
    // 标记可合并到最后一行，但窄屏优先保留可辨认的文本，而不是只显示计数。
    let hint = marker;
    let available = style.width - displayWidth(hint) - 1;
    if (available < Math.min(displayWidth(line), 4)) {
      hint = "…";
      available = style.width - 2;
    }
    const visible = truncate(line, available, "").trimEnd();
    output.push(prefix + (visible ? theme.fg(style.tone, visible) + " " : "") + theme.fg("muted", hint));
  }
}
