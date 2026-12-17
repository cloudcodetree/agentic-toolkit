// site-unpublish: remove a post for good and leave a tombstone that says why.
// The tombstone lets a check prove the removal is complete, and stops the id from
// being published again by accident. Git history keeps the old body.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { POST_ID, findRoot, loadSettings, parseArgs, regenerate, runProjectScripts } from './common.mjs';
import { refuseLinks, safeWrite } from './safe-write.mjs';
import { postPaths, readIndex, writeIndex } from './publish.mjs';

const USAGE = 'usage: site-unpublish <post-id> --reason "why it is removed" [--dry-run] [--no-checks]';

export function removal(list, tombstones, id, reason, now = new Date()) {
  const post = list.find((p) => p.id === id);
  const next = list.filter((p) => p.id !== id);
  const stones = tombstones.some((t) => t.id === id)
    ? tombstones
    : [{ id, title: post?.title ?? null, date: post?.date ?? null, reason, removedAt: now.toISOString().slice(0, 10) }, ...tombstones];
  return { post, next, stones };
}

export function cli(argv) {
  const args = parseArgs(argv, ['dry-run', 'no-checks', 'help']);
  const id = args._[0];
  if (args.help || !id) { console.error(USAGE); process.exitCode = 2; return; }
  if (typeof args.reason !== 'string' || !args.reason.trim()) {
    console.error('--reason is required. A removal with no recorded reason cannot be told apart from lost data.');
    process.exitCode = 2;
    return;
  }
  if (!POST_ID.test(id)) { console.error(`not a post id: ${id}`); process.exitCode = 2; return; }
  const root = findRoot();
  const settings = loadSettings(root);
  const p = postPaths(root, settings);
  const index = readIndex(p.index);
  const tombstones = existsSync(p.tombstones) ? JSON.parse(readFileSync(p.tombstones, 'utf8')) : [];
  const body = path.join(p.dir, `${id}.md`);
  const { post, next, stones } = removal(index.list, tombstones, id, args.reason.trim());
  if (!post && !existsSync(body)) { console.error(`${id} is not in the index and has no body file; nothing to remove`); process.exitCode = 1; return; }

  console.log(`post:  ${post ? `${post.title} (${post.date})` : '(no index entry)'}`);
  if (args['dry-run']) {
    console.log(`would remove: index ${index.list.length} -> ${next.length}, delete ${path.relative(root, body)}, tombstones ${tombstones.length} -> ${stones.length}`);
    return;
  }
  // Every path is checked before the first change, so a refusal leaves the project as it was.
  try {
    for (const file of [p.index, body, p.tombstones]) refuseLinks(file, root);
  } catch (e) { console.error(`not removed: ${e.message}`); process.exitCode = 1; return; }
  const before = { index: readFileSync(p.index), body: existsSync(body) ? readFileSync(body) : null, stones: existsSync(p.tombstones) ? readFileSync(p.tombstones) : null };
  writeIndex(p.index, next, index.wrapped, root);
  rmSync(body, { force: true });
  safeWrite(p.tombstones, `${JSON.stringify(stones, null, 2)}\n`, { root });

  const failure = args['no-checks'] ? null : runProjectScripts(root, settings.afterPublish);
  if (failure) {
    safeWrite(p.index, before.index, { root });
    if (before.body) safeWrite(body, before.body, { root });
    if (before.stones) safeWrite(p.tombstones, before.stones, { root }); else rmSync(p.tombstones, { force: true });
    regenerate(root, settings.afterPublish);
    console.error(`not removed: ${failure.script} failed, so every change was rolled back.\n${failure.output}`);
    process.exitCode = 1;
    return;
  }
  console.log(`removed: ${id}. Index ${index.list.length} -> ${next.length}, tombstone in ${path.relative(root, p.tombstones)}`);
  console.log(`/blog/${id}/ returns 404 after the next build and deploy. Commit the posts folder as one change.`);
}
