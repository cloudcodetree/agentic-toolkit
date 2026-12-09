import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { cases, hook, project, put } from './harness.mjs';

const agent = (input) => ({ tool_name: 'Agent', tool_input: { description: 'look up', prompt: 'find it', ...input } });
const task = (input) => ({ tool_name: 'Task', tool_input: { description: 'look up', prompt: 'find it', ...input } });
const workflow = { tool_name: 'Workflow', tool_input: { script: 'review.mjs' } };
const read = (file_path, extra = {}) => ({ tool_name: 'Read', tool_input: { file_path, ...extra } });

// ---- off unless the project turns it on ----
const defaults = project();
const settingsOnly = project({ settings: { git_guard: { max_file_mb: 5 } } });
for (const dir of [defaults, settingsOnly]) {
  cases('token-guard', { dir }, [
    ['allow', 'a subagent call with no model, guard off', agent({})],
    ['allow', 'a workflow, guard off', workflow],
    ['allow', 'run-batch --limit 99999'],
  ]);
}

// ---- on ----
const on = project({
  settings: {
    token_guard: {
      enabled: true,
      model_exempt_agents: ['release-reviewer', 'ops-*'],
      slice_only_files: ['docs/decisions.md', '*.log'],
      flag_caps: { '--limit': 500, '--max-results': 100 },
    },
  },
});
const at = (name) => join(on, name);

cases('token-guard', { dir: on }, [
  ['block', 'a subagent call with no model', agent({ subagent_type: 'general-purpose' })],
  ['block', 'a Task call with no model', task({})],
  ['block', 'a subagent call with an empty model', agent({ model: '' })],
  ['block', 'a subagent call that inherits the session model', agent({ model: 'inherit' })],
  ['allow', 'a subagent call that names a model', agent({ model: 'haiku' })],
  ['allow', 'a Task call that names a model', task({ model: 'sonnet' })],
  ['allow', 'an exempt agent with no model', agent({ subagent_type: 'release-reviewer' })],
  ['allow', 'an agent exempt by pattern', agent({ subagent_type: 'ops-oncall' })],

  ['block', 'a workflow with no flag file', workflow],

  ['block', 'a whole-file read of a slice-only file', read(at('docs/decisions.md'))],
  ['block', 'a whole-file read of a slice-only pattern', read(at('logs/build.log'))],
  ['allow', 'a slice of a slice-only file by offset', read(at('docs/decisions.md'), { offset: 200, limit: 80 })],
  ['allow', 'a slice of a slice-only file by limit', read(at('docs/decisions.md'), { limit: 50 })],
  ['allow', 'a whole-file read of another file', read(at('docs/setup.md'))],

  ['block', 'run-batch --limit 5000'],
  ['block', 'run-batch --limit=5000 --verbose'],
  ['block', 'search --max-results 250 "query"'],
  ['block', 'bash -c "cd jobs && run-batch --limit 5000"'],
  ['block', 'echo start; nohup run-batch --limit 501 &'],
  ['allow', 'run-batch --limit 500'],
  ['allow', 'run-batch --limit=20'],
  ['allow', 'run-batch --offset 5000'],
  ['allow', 'echo "--limit 5000 is too many"'],
  ['allow', 'run-batch --limit "$COUNT"'],
  ['allow', 'an edit is not this guard\'s business', { tool_name: 'Write', tool_input: { file_path: at('a'), content: 'x' } }],
]);

const flagged = project({ settings: { token_guard: { enabled: true } } });
put(flagged, '.claude/workflow-ok', '');
cases('token-guard', { dir: flagged }, [
  ['allow', 'a workflow when the flag file exists', workflow],
  ['block', 'a subagent call with no model, flag file or not', agent({})],
  ['allow', 'a whole-file read when no file is listed', read(join(flagged, 'docs/decisions.md'))],
  ['allow', 'run-batch --limit 99999'],
]);

const partial = project({ settings: { token_guard: { enabled: true, require_agent_model: false, block_workflows: false } } });
cases('token-guard', { dir: partial }, [
  ['allow', 'a subagent call with no model when the rule is off', agent({})],
  ['allow', 'a workflow when the rule is off', workflow],
]);

test('token-guard messages say what to do instead', () => {
  const model = hook('token-guard', agent({}), { dir: on }).reason;
  assert.match(model, /haiku for lookups/);
  const flow = hook('token-guard', workflow, { dir: on }).reason;
  assert.match(flow, /\.claude\/workflow-ok/);
  assert.match(flow, /in their own words/);
  const slice = hook('token-guard', read(at('docs/decisions.md')), { dir: on }).reason;
  assert.match(slice, /`offset` and `limit`/);
  const cap = hook('token-guard', { tool_name: 'Bash', tool_input: { command: 'run-batch --limit 5000' } }, { dir: on }).reason;
  assert.match(cap, /--limit 5000 is over the project's cap of 500/);
});
