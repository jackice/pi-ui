/** Wrap a terminal sequence in tmux DCS passthrough, escaping ESC bytes. */
export function wrapTmuxPassthrough(sequence: string): string {
  return `\x1bPtmux;${sequence.replaceAll('\x1b', '\x1b\x1b')}\x1b\\`;
}

export function isTmuxPassthroughEnabled(value: string | undefined): boolean {
  return value === 'on' || value === 'all';
}
