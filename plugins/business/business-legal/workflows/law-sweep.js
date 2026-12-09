export const meta = {
  name: 'law-sweep',
  description: 'Sweep every jurisdiction for laws that touch a product, one researcher per region, then adversarially verify each law said to apply at the product\'s size',
  whenToUse: 'Before launching in a new country or region, before opening a regulated feature somewhere new, and on a regular schedule after that. args: { out: "<absolute folder for the sweep files>", context: "<a paragraph on the company and product: what it does, its legal form and home jurisdiction, its size, where its data lives>", topics?: ["<area of law>", ...], regions?: ["us-federal", ...] }.',
  phases: [
    { title: 'Sweep', detail: 'up to eight researchers, one region each, primary sources only' },
    { title: 'Verify', detail: 'one adversarial verifier over every entry marked as applying, unclear or costly' },
  ],
}

// One row per law: its status, who it covers, whether it reaches a service of this size and shape,
// and a stance. The caller assembles the atlas from the structured output. The company and product
// facts are passed in as args.context, so this file holds none. Nine agents at most.

if (!args || !args.out) throw new Error('law-sweep needs args.out: an absolute folder the agents may write the sweep files to')
if (!args.context) throw new Error('law-sweep needs args.context: a paragraph on the company and product that every threshold is judged against')
const OUT = args.out

const DEFAULT_TOPICS = [
  'privacy and data protection: who is covered (user, revenue and data-sale thresholds), children\'s data, duties on a foreign service such as a local representative or registration, transfer and localisation rules',
  'minors: minimum ages, parental consent, age verification or assurance, default settings, and how each law defines the kind of service it covers',
  'online safety, content and intermediary liability: notice and takedown, time limits, transparency reports, local representatives, platform registration or licensing, risk assessments, complaint procedures',
  'content-specific duties: reporting and takedown of illegal content, impersonation, defamation notice regimes',
  'consumer and advertising law: ad labelling, sponsored-content disclosure, rules on ads to minors, dark-pattern bans, and language requirements for a product offered in the territory',
  'accessibility law for apps and websites, with its thresholds',
]
const topics = (Array.isArray(args.topics) && args.topics.length) ? args.topics : DEFAULT_TOPICS

const BRIEF = [
  'You are one researcher in a jurisdiction sweep. The goal is that this product is never surprised by a law it should have known about.',
  '',
  'THE COMPANY AND PRODUCT:',
  args.context,
  '',
  'THRESHOLDS ARE THE WHOLE QUESTION. The context above says how big the company and its user base are. For each law, say exactly who is covered and whether a service of that size and shape is.',
  '',
  'WHAT TO SWEEP, for every jurisdiction in your region, as of today. Your training data may be stale: verify the status of each law with a web search and by fetching primary sources (legislature sites, official gazettes, regulator pages, court dockets) and reputable legal trackers. Cite the URL for each entry.',
  ...topics.map((topic, index) => '(' + (index + 1) + ') ' + topic + ';'),
  'Also note laws that are ENJOINED, STRUCK DOWN, PENDING or PROPOSED, with the court or bill, since those are the ones a stale memory gets wrong. Note laws whose penalties or enforcement history against small or foreign services make them real at this size.',
  '',
  'FOR EACH ENTRY give: the jurisdiction; the law (name and number); its status (in_force | partly_enjoined | enjoined | struck_down | pending | proposed | repealed); the effective date; who is covered (the definition and every threshold, quoted or paraphrased closely); the duties in short clauses; the penalties; applies as yes (covered now at this size and shape), threshold (covered only past a threshold: name it), no (out of scope: say why) or unclear (say what would decide it); and a stance: serve (nothing to do beyond what exists), serve_with_steps (name the steps), serve_reduced (offer the product there without the regulated feature), do_not_serve (do not offer the product there yet), or monitor (a bill to watch). Prefer "unclear" over a guess. Write "unverified" when you could not reach a primary source.',
  '',
  'Write the full long-form sweep, one section per jurisdiction with sources, to ' + OUT + '/<region>.md. Completeness beats brevity here. Then return the structured summary. Write nothing anywhere else. Never run anything that changes state.',
].join('\n')

const ENTRIES = {
  type: 'object',
  properties: {
    region: { type: 'string' },
    headline: { type: 'string' },
    entries: { type: 'array', items: { type: 'object', properties: {
      jurisdiction: { type: 'string' }, law: { type: 'string' },
      status: { type: 'string', enum: ['in_force', 'partly_enjoined', 'enjoined', 'struck_down', 'pending', 'proposed', 'repealed'] },
      effective: { type: 'string' }, covered: { type: 'string' },
      duties: { type: 'array', items: { type: 'string' } }, penalties: { type: 'string' },
      applies: { type: 'string', enum: ['yes', 'threshold', 'no', 'unclear'] }, applies_note: { type: 'string' },
      stance: { type: 'string', enum: ['serve', 'serve_with_steps', 'serve_reduced', 'do_not_serve', 'monitor'] },
      steps: { type: 'array', items: { type: 'string' } },
      sources: { type: 'array', items: { type: 'string' } },
    }, required: ['jurisdiction', 'law', 'status', 'covered', 'duties', 'applies', 'applies_note', 'stance', 'sources'] } },
    jurisdictions_not_covered: { type: 'array', items: { type: 'string' } },
    unverified: { type: 'array', items: { type: 'string' } },
    file: { type: 'string' },
  },
  required: ['region', 'headline', 'entries', 'jurisdictions_not_covered', 'unverified', 'file'],
}

const REGIONS = [
  { key: 'us-federal', ask: 'Region: UNITED STATES, FEDERAL and cross-cutting. Cover federal statutes and agency rules, bills live in the current Congress, and the private-law layer of each app store\'s developer agreement and policies.' },
  { key: 'us-states-a-i', ask: 'Region: UNITED STATES STATES, every state from Alabama to Iowa in alphabetical order, plus the District of Columbia. Cover every one. Name each state\'s comprehensive privacy law and its thresholds, including carve-outs for small businesses and nonprofits.' },
  { key: 'us-states-k-n', ask: 'Region: UNITED STATES STATES, every state from Kansas to North Dakota in alphabetical order. Cover every one. Name each state\'s comprehensive privacy law and its thresholds, including carve-outs for small businesses and nonprofits.' },
  { key: 'us-states-o-w', ask: 'Region: UNITED STATES STATES, every state from Ohio to Wyoming in alphabetical order, plus Puerto Rico. Cover every one. Name each state\'s comprehensive privacy law and its thresholds. If the context names a home state in this range, read its small-business definition closely.' },
  { key: 'canada-latam', ask: 'Region: CANADA and LATIN AMERICA. Canada at the federal level and every province and territory with its own regime, including language law where it applies to software. Then Mexico, Brazil, Argentina, Chile, Colombia, Peru, Uruguay, Costa Rica, and any other Latin American law in force or pending.' },
  { key: 'europe', ask: 'Region: EUROPE. The European Union layer briefly, including its exemptions for micro and small enterprises, then the national layer of EVERY EU and EEA member state on top. Then Switzerland, the United Kingdom, the Channel Islands and Isle of Man, Turkey, Ukraine, Serbia and the Western Balkans. For any state the product does not serve, state that position.' },
  { key: 'apac', ask: 'Region: ASIA-PACIFIC. Australia, New Zealand, Japan, South Korea, Taiwan, Hong Kong, mainland China, Singapore, Malaysia, Indonesia, Vietnam, Thailand, the Philippines, India, Pakistan, Bangladesh, Sri Lanka. For any state the product does not serve, state that position.' },
  { key: 'mea-rest', ask: 'Region: MIDDLE EAST, AFRICA and the rest. Israel, the Gulf states, Jordan, Egypt, Morocco, Tunisia, Algeria, South Africa, Nigeria, Kenya, Ghana, Ethiopia, Uganda, Tanzania, Rwanda, Mauritius. End with a short section on the long tail (Caribbean states, Pacific island states, Central Asia) and the general rule for a market no researcher covered.' },
]

const picked = (Array.isArray(args.regions) && args.regions.length)
  ? REGIONS.filter(r => args.regions.includes(r.key))
  : REGIONS
if (!picked.length) throw new Error('args.regions named no known region; known: ' + REGIONS.map(r => r.key).join(', '))
log('sweeping ' + picked.length + ' region(s): ' + picked.map(r => r.key).join(', '))

phase('Sweep')
const sweeps = await parallel(picked.map(r => () =>
  agent(BRIEF + '\n\n' + r.ask + ' Write to ' + OUT + '/' + r.key + '.md.', { label: 'sweep:' + r.key, phase: 'Sweep', model: 'opus', schema: ENTRIES })))
sweeps.forEach((s, i) => log('sweep:' + picked[i].key + ' -> ' + (s ? (s.entries || []).length + ' entries' : 'NULL')))

phase('Verify')
const flagged = []
sweeps.forEach((s, i) => {
  if (!s) return
  for (const e of s.entries || []) {
    if (e.applies === 'yes' || e.applies === 'unclear' || e.stance === 'do_not_serve' || e.stance === 'serve_reduced') {
      flagged.push(Object.assign({ region: picked[i].key }, e))
    }
  }
})
log('verify: ' + flagged.length + ' entries marked as applying, unclear, or costly to serve')

const VERDICTS = {
  type: 'object',
  properties: {
    verdicts: { type: 'array', items: { type: 'object', properties: {
      jurisdiction: { type: 'string' }, law: { type: 'string' },
      verdict: { type: 'string', enum: ['confirmed', 'overstated', 'wrong', 'unverifiable'] },
      corrected_applies: { type: 'string', enum: ['yes', 'threshold', 'no', 'unclear'] },
      corrected_stance: { type: 'string', enum: ['serve', 'serve_with_steps', 'serve_reduced', 'do_not_serve', 'monitor'] },
      note: { type: 'string' }, sources: { type: 'array', items: { type: 'string' } },
    }, required: ['jurisdiction', 'law', 'verdict', 'corrected_applies', 'corrected_stance', 'note'] } },
    missed: { type: 'array', items: { type: 'string' } },
    file: { type: 'string' },
  },
  required: ['verdicts', 'missed', 'file'],
}

const verify = flagged.length ? await agent([
  'You are the adversarial verifier of a jurisdiction sweep. The context the researchers had:',
  BRIEF,
  '',
  'Below is every entry the regional researchers marked as applying now (applies = yes), as unclear, or as costly to serve (stance do_not_serve or serve_reduced). Their long-form notes are under ' + OUT + ', one file per region. For each entry, check by web search and by fetching primary sources that the law exists as described, that its status and dates are right as of today, that the coverage definition and thresholds are quoted correctly, and that the applies and stance judgements follow for a service of this size and shape. Give a verdict (confirmed, overstated, wrong or unverifiable), a corrected applies and stance, a note, and sources. Default to unverifiable when you cannot reach a primary source. Never default to confirmed. Be hardest on: a do_not_serve where a threshold already excludes the service; an "applies: yes" built on a definition the product does not meet; an enjoined law treated as in force; a date before the law takes effect. Then list the laws or jurisdictions the sweep missed that a regulator, a store reviewer or a plaintiff would name. Write your full notes to ' + OUT + '/verify.md and return the structured verdicts.',
  '',
  'FLAGGED ENTRIES:',
  JSON.stringify(flagged, null, 1),
].join('\n'), { label: 'verify:atlas', phase: 'Verify', model: 'opus', schema: VERDICTS }) : null

return { sweeps: Object.fromEntries(picked.map((r, i) => [r.key, sweeps[i]])), flagged_count: flagged.length, verify }
