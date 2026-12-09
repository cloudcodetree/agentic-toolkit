// gate-message <message file> [--repo <dir>] [--config <file>]
//
// The commit-msg step. With `message.strip_ai_attribution` on, it first removes tool-attribution
// lines from the message (co-author trailers naming an AI assistant, "Generated with" banners,
// the robot emoji) and trims the blank lines they leave. It refuses a message that matches a
// private-facts preset or a denylist entry. Then it judges the staged change against the message rules: a path that asks for a trailer line, and files that change together. An empty
// index has nothing to judge. Exit 0 clean, 1 refused, 2 could not judge. A range is judged by
// `gate-scan <range> --only messages`.
import { readFileSync, writeFileSync } from 'node:fs';
import { changedPaths } from './changes.mjs';
import { git, loadConfig, main, parseArgs, repoRoot, sayer } from './common.mjs';
import { judgeMessage, messageFacts } from './scans.mjs';

const ROBOT = '\u{1F916}';
const ATTRIBUTION = [
  /co-authored-by:.*(claude|anthropic|copilot|chatgpt|openai|gemini)/i,
  /^.*(generated|created|written) (with|by).*(claude|anthropic|copilot|chatgpt|gemini|[^A-Za-z]AI([^A-Za-z]|$))/i,
  /noreply@anthropic\.com/i,
];

/** The message without attribution lines, trailing blank lines trimmed. */
export function stripAttribution(text) {
  const kept = text.split('\n').filter((line) => !line.includes(ROBOT) && !ATTRIBUTION.some((re) => re.test(line)));
  while (kept.length && !kept[kept.length - 1].trim()) kept.pop();
  return `${kept.join('\n')}\n`;
}

export const cli = (argv) => main('gate-message', () => {
  const say = sayer('gate-message');
  const { flags, words } = parseArgs(argv, ['repo', 'config']);
  const file = words[0];
  if (!file) throw new Error('usage: gate-message <message file> [--repo <dir>] [--config <file>]');
  const repo = repoRoot(flags.repo ?? process.cwd());
  if (!repo) throw new Error('not in a git checkout');
  const config = loadConfig(repo, flags.config);
  let message = readFileSync(file, 'utf8');
  if (config.message.strip_ai_attribution) {
    const clean = stripAttribution(message);
    if (clean !== message) { writeFileSync(file, clean); message = clean; }
  }
  const facts = messageFacts(repo, message, config);
  for (const name of facts) say(`BLOCKED: this commit message names ${name}. Reword it: a message is published with the commit`);
  const paths = changedPaths(repo, '--staged');
  if (!paths.length) return facts.length ? 1 : 0;
  const exists = (p) => git(repo, ['cat-file', '-e', `:${p}`]).ok;
  const result = judgeMessage({ paths, message, exists }, config);
  for (const p of result.problems) say(`BLOCKED: this commit ${p}`);
  return Math.max(result.status, facts.length ? 1 : 0);
});
