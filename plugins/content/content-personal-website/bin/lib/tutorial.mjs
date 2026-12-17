// site-tutorial: scaffold a lesson the same way every time. Adds a draft entry to the
// manifest as the next part of its series and writes an MDX stub with TODO markers.
// The writing, testing and release stay with the author.
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { SLUG, findRoot, loadSettings, parseArgs, today, validDate } from './common.mjs';
import { createFile, lexists, refuseLinks, safeWrite } from './safe-write.mjs';

const USAGE = `usage: site-tutorial <slug> --series "Series name" --title "Lesson title" [options]

  --type verified|anchored  verified: every result comes from a real run (default)
                            anchored: concepts here, the run happens in a linked official notebook or doc
  --excerpt <text>          one-line summary (default: a TODO)
  --tags a,b                topics (default: Tutorial)
  --date YYYY-MM-DD         (default: today)
  --read <minutes>          read time (default: 10)
  --dry-run                 show the entry and the stub, write nothing`;

export function stub({ title, type }) {
  const lines = [
    `**TODO: one sentence that promises what the learner will be able to do after "${title}".**`,
    '',
    'TODO: where this lesson sits in the series, and why it matters.',
    '',
  ];
  if (type === 'verified') {
    lines.push(
      '<Callout tone="tip">',
      'Code along step by step. TODO: link the companion repository. Each step is a git tag (`step-01`, `step-02`, ...), so you can check out or compare any step.',
      '</Callout>',
    );
  } else {
    lines.push(
      '<Callout tone="warn">',
      'TODO: say what this needs that a laptop lacks, such as a GPU or a specific version. Read here for the ideas, and run it in the official notebook: TODO link, checked live.',
      '</Callout>',
    );
  }
  lines.push(
    '',
    '## What you will be able to do',
    '',
    '- TODO: an action, not a topic',
    '',
    '## Step 1: TODO',
    '',
    type === 'verified'
      ? 'TODO: the step. Paste output from a real run only, and say which command produced it.'
      : 'TODO: the step. Mark code as illustrative; this page shows no output from a local run.',
    '',
    '## Check yourself',
    '',
    'TODO: one question the learner answers before reading on.',
    '',
    '## Where to go next',
    '',
    '- TODO',
    '',
    '*Sources: TODO*',
    '',
  );
  return lines.join('\n');
}

export function addLesson(manifest, { slug, series, title, type, excerpt, tags, date, readTime }) {
  if (manifest.tutorials.some((t) => t.slug === slug)) throw new Error(`slug already in the manifest: ${slug}`);
  const part = manifest.tutorials.filter((t) => t.series === series).reduce((n, t) => Math.max(n, t.part || 0), 0) + 1;
  const entry = { slug, series, part, title, excerpt, date, tags, readTime, type, draft: true };
  return { manifest: { ...manifest, tutorials: [...manifest.tutorials, entry] }, entry };
}

export function cli(argv) {
  const args = parseArgs(argv, ['dry-run', 'help']);
  const slug = args._[0];
  const fail = (m, code = 1) => { console.error(m); process.exitCode = code; };
  if (args.help || !slug) return fail(USAGE, 2);
  if (!SLUG.test(slug)) return fail('slug must be lowercase words joined by hyphens, such as reranking-for-search', 2);
  if (typeof args.series !== 'string' || typeof args.title !== 'string') return fail('--series and --title are required', 2);
  const type = args.type === undefined ? 'verified' : args.type;
  if (!['verified', 'anchored'].includes(type)) return fail('--type must be verified or anchored', 2);
  const date = typeof args.date === 'string' ? args.date : today();
  if (!validDate(date)) return fail('--date must be YYYY-MM-DD', 2);
  const readTime = args.read === undefined ? 10 : Number(args.read);
  if (!Number.isInteger(readTime) || readTime < 1) return fail('--read must be a whole number of minutes', 2);

  const root = findRoot();
  const settings = loadSettings(root);
  const manifestFile = path.join(root, settings.tutorialManifest);
  const page = path.join(root, settings.tutorialsDir, `${slug}.mdx`);
  if (lexists(page)) return fail(`page already exists: ${path.relative(root, page)}`);
  const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : { releasedSeries: [], tutorials: [] };
  manifest.tutorials ||= [];
  manifest.releasedSeries ||= [];

  let result;
  try {
    result = addLesson(manifest, {
      slug, series: args.series, title: args.title, type, date, readTime,
      excerpt: typeof args.excerpt === 'string' ? args.excerpt : `TODO: one-line summary of ${args.title}.`,
      tags: typeof args.tags === 'string' ? args.tags.split(',').map((t) => t.trim()).filter(Boolean) : ['Tutorial'],
    });
  } catch (e) { return fail(e.message); }

  const body = stub({ title: args.title, type });
  if (args['dry-run']) { console.log(JSON.stringify(result.entry, null, 2)); console.log(body); return; }
  try {
    for (const file of [page, manifestFile]) refuseLinks(file, root);
  } catch (e) { return fail(e.message); }
  createFile(page, body, { root });
  try {
    safeWrite(manifestFile, `${JSON.stringify(result.manifest, null, 2)}\n`, { root });
  } catch (e) {
    // The page was created just now, exclusively: remove it so a retry is not stopped by it.
    unlinkSync(page);
    return fail(`${e.message}. The new page was removed; fix the manifest and run again.`);
  }

  const e = result.entry;
  console.log(`scaffolded: ${e.series}, part ${e.part}: ${e.title} (${type}, draft)`);
  console.log(`  manifest: ${path.relative(root, manifestFile)}`);
  console.log(`  page:     ${path.relative(root, page)}  (fill every TODO)`);
  console.log('release: set "draft": false on the lesson when it is reviewed.');
  if (!manifest.releasedSeries.includes(e.series)) console.log(`  The series "${e.series}" is not released yet: add it to releasedSeries too, as a separate decision.`);
}
