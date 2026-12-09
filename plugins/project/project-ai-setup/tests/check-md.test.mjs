// ai-setup-check-md: flags what does not belong in a CLAUDE.md, passes a short factual one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run, tree } from './helpers.mjs';

const check = (files, ...args) => {
  const root = tree(files);
  const r = run('bin/ai-setup-check-md', ['CLAUDE.md', ...args], { cwd: root });
  return { ...r, lines: r.stdout.trim().split('\n') };
};

const GOOD = [
  '# shop', '', 'Order intake service for the warehouse team.', '',
  '## Commands', '', '- Test: `npm test`', '- One test: `npx vitest run <file>`', '',
  '## Invariants', '', '- Money is integer cents. The schema test fails on a float column.', '',
  '## Gotchas', '', '- `src/generated/` is written by the build. Edit the schema instead.', '',
].join('\n');

test('a short factual file passes', () => {
  const r = check({ 'CLAUDE.md': GOOD, 'src/generated/x.ts': '' });
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(r.lines, ['VERDICT: pass']);
});

test('every finding uses the shared one-line format', () => {
  const r = check({ 'CLAUDE.md': '# x\n\nIt is IMPORTANT to write clean code.\n' });
  for (const line of r.lines.slice(0, -1)) assert.match(line, /^(blocker|major|minor) \| CLAUDE\.md:\d+ \| .+ \| .+$/);
  assert.match(r.lines.at(-1), /^VERDICT: (pass|pass with fixes|fail)$/);
});

test('no test command fails the file', () => {
  const r = check({ 'CLAUDE.md': '# x\n\nA tool.\n' });
  assert.equal(r.code, 1);
  assert.ok(r.lines.some((l) => l.startsWith('major') && l.includes('no exact test command')));
  assert.equal(r.lines.at(-1), 'VERDICT: fail');
});

test('a test command without backticks still counts, and a section holding only a code block is not empty', () => {
  const r = check({ 'CLAUDE.md': '# x\n\nA tool.\n\n## Commands\n\n- **Test:** npm test\n\n## Checks\n\n```\nmake lint\n```\n' });
  assert.deepEqual(r.lines, ['VERDICT: pass']);
});

test('length: over 100 lines is minor, over 200 is major', () => {
  const body = (n) => `${GOOD}${Array.from({ length: n }, (_, i) => `- fact ${i}`).join('\n')}\n`;
  const long = check({ 'CLAUDE.md': body(90), 'src/generated/x.ts': '' });
  assert.ok(long.lines.some((l) => /^minor \| CLAUDE\.md:1 \| \d+ lines; 40 to 100/.test(l)));
  const huge = check({ 'CLAUDE.md': body(200), 'src/generated/x.ts': '' });
  assert.ok(huge.lines.some((l) => /^major \| CLAUDE\.md:1 \| \d+ lines, over the 200-line limit/.test(l)));
});

test('shouting, generic advice and dated history are minor findings; commands in backticks are not shouting', () => {
  const r = check({ 'CLAUDE.md': `${GOOD}- NEVER edit the lockfile by hand.\n- Follow best practices.\n- Ports moved to 8080 (decided 2026-03-02).\n- Run \`MUST_RUN=1 npm test\` for the slow suite.\n`, 'src/generated/x.ts': '' });
  const minors = r.lines.filter((l) => l.startsWith('minor'));
  assert.ok(minors.some((l) => l.includes(':17 |') && l.includes('shouted emphasis')));
  assert.ok(minors.some((l) => l.includes(':18 |') && l.includes('generic advice')));
  assert.ok(minors.some((l) => l.includes(':19 |') && l.includes('dated history')));
  assert.ok(!minors.some((l) => l.includes(':20 |')), 'emphasis inside backticks is ignored');
  assert.equal(r.lines.at(-1), 'VERDICT: pass with fixes');
});

test('a directory tree, a home path and a broken import are major', () => {
  const home = ['', 'Users', 'someone', 'notes.md'].join('/');
  const r = check({ 'CLAUDE.md': `@docs/missing.md\n${GOOD}\n\`\`\`\nsrc/\n├── api/\n└── web/\n\`\`\`\n- Notes live in ${home}\n`, 'src/generated/x.ts': '' });
  const majors = r.lines.filter((l) => l.startsWith('major'));
  assert.ok(majors.some((l) => l.includes('directory tree')));
  assert.ok(majors.some((l) => l.includes('machine-specific path')));
  assert.ok(majors.some((l) => l.includes('import @docs/missing.md')));
  assert.equal(r.code, 1);
});

test('stale paths are flagged; existing paths, patterns and module names are not', () => {
  const r = check({ 'CLAUDE.md': `${GOOD}- See \`docs/old/plan.md\` and \`src/api/\`.\n- Globs like \`src/**/*.ts\` and \`example.com/pkg/x\` are fine.\n`, 'src/generated/x.ts': '', 'src/api/a.ts': '' });
  const stale = r.lines.filter((l) => l.includes('does not exist'));
  assert.equal(stale.length, 1);
  assert.match(stale[0], /docs\/old\/plan\.md/);
});

test('empty and long sections are reported', () => {
  const long = Array.from({ length: 30 }, (_, i) => `- ui rule ${i}`).join('\n');
  const r = check({ 'CLAUDE.md': `${GOOD}## Layout\n\n<!-- fill me -->\n\n## UI\n\n${long}\n`, 'src/generated/x.ts': '' });
  assert.ok(r.lines.some((l) => l.includes('section "Layout" is empty')));
  assert.ok(r.lines.some((l) => l.includes('section "UI" has 30 lines') && l.includes('.claude/rules/')));
});

test('rules a guard hook enforces are flagged only when the guardrails plugin is on', () => {
  const text = `${GOOD}- Never force-push to main.\n`;
  const off = check({ 'CLAUDE.md': text, 'src/generated/x.ts': '' });
  assert.ok(!off.lines.some((l) => l.includes('a hook already enforces this')));
  const on = check({ 'CLAUDE.md': text, 'src/generated/x.ts': '', '.claude/settings.json': { enabledPlugins: { 'quality-guardrails@shelf': true } } });
  assert.ok(on.lines.some((l) => l.includes('a hook already enforces this')));
});

test('a missing file exits 2 with a message', () => {
  const r = run('bin/ai-setup-check-md', ['nope.md'], { cwd: tree() });
  assert.equal(r.code, 2);
  assert.match(r.stderr, /cannot read/);
});
