// Which of a label's matches a step acts on. Pure, so the rule is tested without a browser: the
// driver measures every match and hands the facts here.

/** `matches`: [{ tier, visible, hit }]. Tier 0 is a control found by role and name, tier 1 an
 *  element found by its label, tier 2 visible text. `hit` says a finger at the centre lands on it.
 *  The lowest tier with a visible match decides: its one visible match, else its one hittable
 *  match, else the label is ambiguous. Returns { index } or { why, ambiguous? }. */
export function choose(matches) {
  const tiers = [...new Set(matches.map(m => m.tier))].sort((a, b) => a - b);
  for (const tier of tiers) {
    const shown = matches.map((m, index) => ({ ...m, index })).filter(m => m.tier === tier && m.visible);
    if (shown.length === 0) continue;
    if (shown.length === 1) return { index: shown[0].index };
    const onTop = shown.filter(m => m.hit);
    if (onTop.length === 1) return { index: onTop[0].index };
    return {
      why: onTop.length === 0 ? `${shown.length} matches, none on top` : `${onTop.length} matches a finger could hit`,
      ambiguous: true,
    };
  }
  return { why: 'no visible match' };
}
