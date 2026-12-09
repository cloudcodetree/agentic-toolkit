// Check a CLAUDE.md against what the research says belongs in one: short, exact commands, project
// facts only, plain wording, no layout dumps, no history. Prints one finding per line in the shared
// review format and a verdict. Reads only.
import path from 'node:path';
import { exists, parseArgs, readJson, readText } from './common.mjs';

export const LIMITS = { hard: 200, soft: 100, section: 25 };

const EMPHASIS = /\b(IMPORTANT|CRITICAL|MUST|NEVER|ALWAYS|MANDATORY|WARNING|DO NOT)\b|!!+/;
const GENERIC = /\b(clean code|best practices|readable code|meaningful (variable )?names|be careful|as needed|when appropriate|good (code|practices)|self-documenting|keep (it|code) simple)\b/i;
const TREE = /[├└│]──|^\s*[│ ]*[├└]/;
const DATED = /\b20\d\d-\d\d-\d\d\b/;
const HOME = /(^|[\s`'"(])(\/(?:Users|home)\/[^/\s`]+|[A-Z]:\\Users\\)/;
const HOOK_RULES = /force[- ]push|--no-verify|commit(ting)? (a )?(secret|credential|\.env)|secrets? (in|into) (a )?(file|commit)/i;
const RUNNER = /\b(npm|pnpm|yarn|bun|npx|deno|pytest|tox|nox|uv|poetry|go|cargo|make|just|gradlew?|mvn|dotnet|mix|rake|bundle|ctest|swift)\b/;
const PATHISH = /`([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+\/?)`/g;

const finding = (severity, line, what, fix) => ({ severity, line, what, fix });

// Strip inline code so emphasis and phrase checks ignore commands and identifiers.
const prose = (line) => line.replace(/`[^`]*`/g, '``');

export function checkText(text, { root = null, guarded = false } = {}) {
  const lines = text.split('\n');
  const out = [];
  const count = lines.length - (text.endsWith('\n') ? 1 : 0);
  if (count > LIMITS.hard) out.push(finding('major', 1, `${count} lines, over the ${LIMITS.hard}-line limit; long files are followed less`, 'Cut to 40 to 100 lines: move area rules to .claude/rules/<area>.md with paths:, history to the decision log'));
  else if (count > LIMITS.soft) out.push(finding('minor', 1, `${count} lines; 40 to 100 is the target`, 'Cut what Claude can learn by reading the code'));

  let fence = false;
  let comment = false;
  let section = null;
  const sections = [];
  let testCommand = false;
  let treeReported = false;
  lines.forEach((raw, i) => {
    const n = i + 1;
    if (/^```/.test(raw.trim())) { fence = !fence; if (section) section.body += 1; return; }
    if (fence) {
      if (section) section.body += 1;
      if (/\btest\b/.test(raw)) testCommand = true;
      if (TREE.test(raw) && !treeReported) { out.push(finding('major', n, 'directory tree; Claude reads the tree itself', 'Delete it. Keep only a folder whose purpose the code does not show')); treeReported = true; }
      return;
    }
    if (comment || /^\s*<!--/.test(raw)) { comment = !raw.includes('-->'); return; }
    const heading = raw.match(/^(#{2,3})\s+(.*)/);
    if (heading) { section = { title: heading[2].trim(), line: n, body: 0 }; sections.push(section); return; }
    if (section && raw.trim()) section.body += 1;
    if (/`[^`]*\btest\b[^`]*`/.test(raw) || (/\btest\b/i.test(raw) && RUNNER.test(prose(raw)))) testCommand = true;
    const p = prose(raw);
    if (EMPHASIS.test(p)) out.push(finding('minor', n, 'shouted emphasis; it makes Claude over-apply the rule', 'Say it plainly in lower case'));
    if (GENERIC.test(p)) out.push(finding('minor', n, 'generic advice the model already follows', 'Delete, or replace with the project-specific rule'));
    if (DATED.test(p)) out.push(finding('minor', n, 'dated history inside a rule', 'Keep the rule; move the date and story to the decision log'));
    if (HOME.test(raw)) out.push(finding('major', n, 'machine-specific path', 'Use a project-relative path, or move the line to CLAUDE.local.md'));
    if (guarded && HOOK_RULES.test(p)) out.push(finding('minor', n, 'a hook already enforces this', 'Drop the line, or keep one line that says the guard enforces it'));
    for (const m of raw.matchAll(/(?:^|\s)@([\w./-]+\.\w+)/g)) {
      if (root && !exists(path.resolve(root, m[1]))) out.push(finding('major', n, `import @${m[1]} points at a missing file`, 'Fix the path or remove the import'));
    }
    if (root) {
      for (const m of raw.matchAll(PATHISH)) {
        const ref = m[1];
        // Skip patterns, placeholders and module or host names such as example.com/pkg.
        if (/[*<>{}$]/.test(ref) || /^[^./][^/]*\.[^/]*\//.test(ref)) continue;
        if (!exists(path.resolve(root, ref))) out.push(finding('minor', n, `\`${ref}\` does not exist`, 'Update or remove the stale path'));
      }
    }
  });

  for (const s of sections) {
    if (s.body === 0) out.push(finding('minor', s.line, `section "${s.title}" is empty`, 'Fill it with project facts or delete the heading'));
    else if (s.body > LIMITS.section) out.push(finding('minor', s.line, `section "${s.title}" has ${s.body} lines`, 'If it applies to one area, move it to .claude/rules/<area>.md with paths: frontmatter'));
  }
  if (!testCommand) out.push(finding('major', 1, 'no exact test command', 'Add the command that runs the tests, and how to run one test'));
  return out;
}

export function verdict(findings) {
  if (findings.some((f) => f.severity === 'major' || f.severity === 'blocker')) return 'fail';
  return findings.length ? 'pass with fixes' : 'pass';
}

// Guarded when the project enables the guardrails plugin in its settings.
function isGuarded(root) {
  try {
    const settings = readJson(path.join(root, '.claude', 'settings.json'));
    return Object.entries(settings?.enabledPlugins ?? {}).some(([id, on]) => on && id.startsWith('quality-guardrails@'));
  } catch { return false; }
}

export async function main(argv) {
  const args = parseArgs(argv, ['guarded', 'json', 'help']);
  if (args.help) { console.log('usage: ai-setup-check-md [file] [--root <project dir>] [--guarded] [--json]'); return 0; }
  const file = path.resolve(args._[0] ?? 'CLAUDE.md');
  const text = readText(file);
  if (text === null) { console.error(`ai-setup-check-md: cannot read ${file}`); return 2; }
  const root = path.resolve(args.root ?? path.dirname(file));
  const findings = checkText(text, { root, guarded: Boolean(args.guarded) || isGuarded(root) });
  const rel = path.relative(process.cwd(), file) || path.basename(file);
  if (args.json) console.log(JSON.stringify({ file, findings, verdict: verdict(findings) }, null, 2));
  else {
    const order = { blocker: 0, major: 1, minor: 2 };
    for (const f of [...findings].sort((a, b) => order[a.severity] - order[b.severity] || a.line - b.line)) {
      console.log(`${f.severity} | ${rel}:${f.line} | ${f.what} | ${f.fix}`);
    }
    console.log(`VERDICT: ${verdict(findings)}`);
  }
  return verdict(findings) === 'fail' ? 1 : 0;
}
