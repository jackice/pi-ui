import { plainTheme } from '../src/core/theme.js';
import { AskView, type AskViewModel } from '../src/views/ask.js';
import { AskResultView, type AskResultViewModel } from '../src/views/ask-result.js';

const theme = plainTheme();
const results: { name: string; p95: number; limit: number; samples: number[] }[] = [];
function bench(name: string, limit: number, prepare: (i: number) => void, render: () => readonly string[]): void {
  const samples: number[] = [];
  for (let i = 0; i < 1100; i++) {
    prepare(i);
    const before = performance.now();
    render();
    if (i >= 100) samples.push(performance.now() - before);
  }
  const p95 = samples.slice().sort((a, b) => a - b)[949]!;
  results.push({ name, p95, limit, samples });
}

for (const [locale, word] of [['en', 'Choice'], ['zh', '问答']] as const) {
  for (const width of [0, 1, 2, 20, 40, 80, 120]) {
    const extreme = width <= 40;
    const options = extreme ? 8 : 4;
    const rows: AskViewModel['rows'] = Array.from({ length: options }, (_, i) => ({
      key: `o${i}`, kind: 'choice', text: `${word} ${i}`, description: word.repeat(extreme ? 48 : 6),
    }));
    const base: AskViewModel = { revision: 0, contentRevision: 0, title: 'Ask', active: 0,
      tabs: Array.from({ length: extreme ? 8 : 3 }, (_, i) => ({ label: `${word} ${i}`, answered: false })),
      rows, help: 'Enter confirm · Esc cancel · [ / ] scroll', viewportRows: width >= 40 ? (width === 40 ? 2 : 14) : 0,
      scrollOffset: 0 };
    const live = new AskView(theme, base);
    bench(`${locale}/live/focus/${width}`, extreme ? 10 : 2, (i) => live.setProps({ ...base, revision: i,
      rows: rows.map((row, index) => ({ ...row, focused: index === i % options, selected: index === i % options })) }), () => live.render(width));
    bench(`${locale}/live/edit/${width}`, extreme ? 10 : 2, (i) => live.setProps({ ...base, revision: i,
      contentRevision: i + 1, rows: [{ key: 'edit', kind: 'text', text: `${word.repeat(extreme ? 250 : 25)} ${i}`, focused: true }],
      cursor: { rowKey: 'edit', graphemeOffset: i % 12 } }), () => live.render(width));
  }

  for (const width of [0, 1, 2, 40, 80, 120]) for (const count of [1, 3, 8]) for (const expanded of [false, true]) {
    const extreme = width <= 40 || count === 8;
    const questions = Array.from({ length: count }, (_, i) => ({ id: `q${i}`, question: `${word} ${i}`,
      answers: Array.from({ length: extreme ? 8 : 2 }, () => ({ kind: 'option' as const,
        text: word.repeat(extreme ? 28 : 1), note: word.repeat(extreme ? 52 : 4) })) }));
    const view = new AskResultView(theme, { status: 'submitted', questions, expanded, framed: true });
    for (const cold of [true, false]) bench(`${locale}/history/${count}/${width}/${expanded}/${cold ? 'cold' : 'warm'}`,
      extreme ? 10 : 2, () => { if (cold) view.invalidate(); }, () => view.render(width));
  }
  const statuses = ['discuss', 'cancelled', 'unavailable', 'busy', 'invalid', 'failed'] satisfies AskResultViewModel['status'][];
  for (const status of statuses) for (const width of [80, 120]) for (const expanded of [false, true]) {
    const view = new AskResultView(theme, { status, questions: [], message: word, expanded, framed: false });
    for (const cold of [true, false]) bench(`${locale}/status/${status}/${width}/${expanded}/${cold ? 'cold' : 'warm'}`,
      2, () => { if (cold) view.invalidate(); }, () => view.render(width));
  }
}

console.log(JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch, results }));
if (results.some(({ p95, limit }) => p95 > limit)) process.exitCode = 1;
