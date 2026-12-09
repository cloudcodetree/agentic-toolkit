// One result.json turned into findings. Pure. Certain findings are bugs a machine proved. Notes
// are shown on the report and never filed. The judge's doubts live apart, in verdicts.json.

import { redactUrlsIn } from './redact.mjs';

export const CERTAIN = ['step-failed', 'page-error', 'console-error', 'crash', 'blank', 'outside-request'];
export const NOTES = ['scenario-error', 'standin-gap'];

export const signature = (scenario, size, step, kind) => `${scenario}/${size}/${step}/${kind}`;

/** { certain, notes }, walking the steps in order. Nothing after a failed step counts. */
export function findingsOf(result) {
  const certain = [], notes = [];
  const add = (list, step, kind, detail) => list.push({
    signature: signature(result.scenario, result.size, step, kind), kind, scenario: result.scenario, size: result.size, step, detail,
  });
  for (const step of result.steps) {
    if (step.pageErrors?.length) add(certain, step.index, 'page-error', step.pageErrors[0]);
    if (step.consoleErrors?.length) add(certain, step.index, 'console-error', step.consoleErrors[0]);
    if (step.outside?.length) add(certain, step.index, 'outside-request', redactUrlsIn(step.outside.join('\n')));
    if (step.blank) add(certain, step.index, 'blank', 'no visible element carries a name, a role or a heading');
    for (const url of step.gaps ?? []) add(notes, step.index, 'standin-gap', redactUrlsIn(url));
    if (!step.ok) {
      if (step.ambiguous) add(notes, step.index, 'scenario-error', step.error);
      else add(certain, step.index, 'step-failed', step.error);
      break;
    }
  }
  if (result.crashed) add(certain, result.steps.length ? result.steps.at(-1).index : 0, 'crash', 'the page crashed');
  return { certain, notes };
}
