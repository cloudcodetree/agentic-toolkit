export const meta = {
  name: 'keyframe-pass',
  description: 'Generate a keyframe for each shot against the locked kit, then continuity-check each frame as soon as it exists. Pipelined: one frame is reviewed while the next renders. Returns a per-shot report so the showrunner can gate the next phase.',
  phases: [
    { title: 'Keyframe' },
    { title: 'Continuity' },
  ],
}

// args: { shots: [{ id, type, prompt, anchors }], budgetVerdict: 'APPROVED' | 'WARN-THEN-APPROVE' }
// Build shots from script/shots.md. Get budgetVerdict from the price-batch skill first.
const shots = args && Array.isArray(args.shots) ? args.shots : null
if (!shots || shots.length === 0) {
  return { error: 'keyframe-pass needs args.shots = [{ id, type, prompt, anchors }, ...] built from the shot list' }
}
const verdict = args.budgetVerdict
if (verdict !== 'APPROVED' && verdict !== 'WARN-THEN-APPROVE') {
  return { error: 'keyframe-pass needs args.budgetVerdict of APPROVED or WARN-THEN-APPROVE from the price-batch skill. No paid generation without it.' }
}

const VERDICT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    shot: { type: 'string' },
    pass: { type: 'boolean' },
    issues: { type: 'array', items: { type: 'string' } },
    fix: { type: 'string', description: 'the proper fix and its owner if not pass; never a mirror-flip' },
  },
  required: ['shot', 'pass', 'issues', 'fix'],
}

const RULES = [
  'PIPELINE RULES:',
  'Anchor, do not describe: cite the locked references in kit/manifest.md instead of describing a face, hand, mark, place or prop.',
  'The acting hand comes from the identity card in kit/characters/ and is verified by the thumb test; never mirror-flip.',
  'Counter the known biases listed in the tool sheet.',
  'Keep keyframes clean; effects belong to animation.',
  'Paths are defaults; .claude/content-ai-video.json overrides them.',
].join(' ')

// Each shot is keyframed, then immediately continuity-checked. No barrier between shots.
const results = await pipeline(
  shots,
  (s) => agent(
    `${RULES}\n\nGenerate the keyframe for shot ${s.id} (${s.type || 'shot'}). Prompt stub: ${s.prompt}. Anchors: ${s.anchors || 'see the Anchors column in script/shots.md'}. Use the generate-keyframe skill: pick the tier by shot type, cite the kit, counter the tool's biases, file it as keyframes/${s.id}.png, log it to the ledger, and self-verify before returning. Report the file path, tier, anchors used and cost.`,
    { label: `keyframe:${s.id}`, phase: 'Keyframe', agentType: 'content-ai-video:keyframe-artist', model: 'sonnet' }
  ),
  (_made, s) => agent(
    `${RULES}\n\nReview keyframes/${s.id}.png for shot ${s.id} with the check-continuity skill in keyframes mode. Open the frame, the kit plates it must match, and the neighboring shots. Run the full checklist: acting hand, marks, identity, wardrobe, place and props, eyeline and screen direction, duplicates, anatomy, stray text, style, anchored not described, motion not in stills. Default to not pass; try to refute continuity. Return the verdict.`,
    { label: `continuity:${s.id}`, phase: 'Continuity', agentType: 'content-ai-video:continuity-supervisor', model: 'opus', schema: VERDICT }
  ),
)

const verdicts = results.filter(Boolean)
const failed = verdicts.filter(v => v && v.pass === false)
log(`keyframe-pass: ${verdicts.length} shots reviewed, ${failed.length} need fixes`)
return {
  total: verdicts.length,
  passed: verdicts.filter(v => v && v.pass).map(v => v.shot),
  failed: failed.map(v => ({ shot: v.shot, issues: v.issues, fix: v.fix })),
  gate: failed.length === 0
    ? 'OPEN: every keyframe passed continuity; set KEY-PASS and present to the showrunner'
    : 'CLOSED: fix the failed shots in the still layer before any video spend',
}
