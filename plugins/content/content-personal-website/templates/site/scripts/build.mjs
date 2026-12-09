#!/usr/bin/env node
// The one build path: check content, generate feeds and search, export the
// site, then check the policy and the variant of what was built.
//   node scripts/build.mjs             production build into out/
//   node scripts/build.mjs --preview   drafts shown, banner on, never indexed
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { projectRoot } from './lib/site.mjs';

const root = projectRoot();
const preview = process.argv.includes('--preview');
const env = { ...process.env, SITE_PREVIEW: preview ? '1' : '0' };

function run(label, file, args = []) {
  console.log(`\n> ${label}`);
  const result = spawnSync(process.execPath, [file, ...args], { cwd: root, env, stdio: 'inherit' });
  if (result.status !== 0) {
    console.error(`build stopped at: ${label}`);
    process.exit(result.status ?? 1);
  }
}

const script = (name) => path.join(root, 'scripts', name);
let nextBin;
try {
  nextBin = createRequire(path.join(root, 'package.json')).resolve('next/dist/bin/next');
} catch {
  console.error('next is not installed. Run: pnpm install');
  process.exit(1);
}

run('check content', script('check-content.mjs'));
run('feeds and sitemap', script('build-feeds.mjs'));
run('search index', script('build-search.mjs'));
run('static export', nextBin, ['build']);
if (preview) run('mark preview', script('check-build.mjs'), ['--mark-preview']);
run('content security policy', script('check-csp.mjs'), ['--out', 'out']);
run('build variant', script('check-build.mjs'), ['--expect', preview ? 'preview' : 'production']);
console.log(`\nbuilt ${preview ? 'a preview' : 'a production'} site in out/`);
