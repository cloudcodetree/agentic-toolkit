#!/usr/bin/env node
// Check a lesson pipeline artifact against its contract.
// Usage: node check-artifact.mjs <kind> <file> [--research research.json] [--require-citations]
// kind: syllabus | research | canonical | video | blog | talk
// Prints one problem per line and exits 1, or prints "ok" and exits 0. Standard library only.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const nonEmpty = (v) => typeof v === 'string' && v.trim() !== '';
const PLACEHOLDER = /\bTODO\b|\bFIXME\b|^\s*\.\.\.\s*$|<your[- ]/im;

function need(problems, obj, where, fields) {
  for (const [name, type] of Object.entries(fields)) {
    const v = obj?.[name];
    const ok = type === 'string' ? nonEmpty(v) : type === 'array' ? Array.isArray(v) && v.length > 0 : v !== undefined;
    if (!ok) problems.push(`${where}: missing or empty "${name}" (${type})`);
  }
}

function each(problems, list, where, fields, extra) {
  if (!Array.isArray(list)) return;
  list.forEach((item, i) => {
    const label = `${where}[${i}]`;
    if (!isObj(item)) return problems.push(`${label}: not an object`);
    need(problems, item, label, fields);
    extra?.(item, label);
  });
}

const kinds = {
  syllabus(d, p) {
    need(p, d, 'syllabus', { course: 'string', modules: 'array' });
    const ids = new Set();
    each(p, d.modules, 'modules', { id: 'string', title: 'string', lessons: 'array' }, (m, label) =>
      each(p, m.lessons, `${label}.lessons`, { lessonId: 'string', title: 'string', objectives: 'array' }, (l, ll) => {
        if (ids.has(l.lessonId)) p.push(`${ll}: duplicate lessonId "${l.lessonId}"`);
        ids.add(l.lessonId);
      }));
    for (const m of d.modules ?? []) for (const l of m.lessons ?? [])
      for (const pre of l.prerequisites ?? []) if (!ids.has(pre)) p.push(`lesson ${l.lessonId}: unknown prerequisite "${pre}"`);
  },
  research(d, p) {
    need(p, d, 'research', { lessonId: 'string', title: 'string', sources: 'array', facts: 'array' });
    const ids = new Set((d.sources ?? []).map((s) => s.id));
    each(p, d.sources, 'sources', { id: 'string', url: 'string', kind: 'string' });
    each(p, d.facts, 'facts', { id: 'string', claim: 'string', sourceIds: 'array' }, (f, label) => {
      for (const id of f.sourceIds ?? []) if (!ids.has(id)) p.push(`${label}: unknown source id "${id}"`);
    });
  },
  canonical(d, p, ctx) {
    need(p, d, 'canonical', { lessonId: 'string', title: 'string', objectives: 'array', sections: 'array' });
    const examples = new Set((d.codeExamples ?? []).map((e) => e.id));
    const known = ctx.research ? new Set((ctx.research.sources ?? []).map((s) => s.id)) : null;
    const cite = (ids, label) => {
      if (ctx.requireCitations && (!ids || ids.length === 0)) p.push(`${label}: no sourceIds and citations are required`);
      if (known) for (const id of ids ?? []) if (!known.has(id)) p.push(`${label}: cites "${id}", which is not in the research sources`);
    };
    each(p, d.sections, 'sections', { heading: 'string', body: 'string' }, (s, label) => {
      cite(s.sourceIds, label);
      for (const id of s.codeExampleIds ?? []) if (!examples.has(id)) p.push(`${label}: unknown code example "${id}"`);
    });
    each(p, d.codeExamples, 'codeExamples', { id: 'string', language: 'string', code: 'string' }, (e, label) => {
      if (PLACEHOLDER.test(e.code ?? '')) p.push(`${label}: code holds a placeholder (TODO, FIXME or ...)`);
      cite(e.sourceIds, label);
    });
  },
  video(d, p) {
    need(p, d, 'video', { title: 'string', description: 'string', chapters: 'array' });
    each(p, d.chapters, 'chapters', { title: 'string', script: 'string' });
  },
  blog(d, p) {
    need(p, d, 'blog', { title: 'string', excerpt: 'string', tags: 'array', body: 'string' });
    if (nonEmpty(d.excerpt) && d.excerpt.length > 200) p.push(`blog: excerpt is ${d.excerpt.length} characters, limit 200`);
  },
  talk(d, p) {
    need(p, d, 'talk', { title: 'string', slides: 'array' });
    each(p, d.slides, 'slides', { title: 'string', bullets: 'array' }, (s, label) => {
      if ((s.bullets ?? []).length > 5) p.push(`${label}: ${s.bullets.length} bullets, limit 5`);
    });
  },
};

export function check(kind, data, ctx = {}) {
  const problems = [];
  if (!kinds[kind]) return [`unknown kind "${kind}"; use one of ${Object.keys(kinds).join(', ')}`];
  if (!isObj(data)) return ['artifact is not a JSON object'];
  kinds[kind](data, problems, ctx);
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [kind, file, ...rest] = process.argv.slice(2);
  if (!kind || !file) {
    console.error('usage: check-artifact.mjs <kind> <file> [--research research.json] [--require-citations]');
    process.exit(2);
  }
  const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
  const at = rest.indexOf('--research');
  let problems;
  try {
    const ctx = { requireCitations: rest.includes('--require-citations'), research: at >= 0 ? read(rest[at + 1]) : null };
    problems = check(kind, read(file), ctx);
  } catch (error) {
    problems = [`cannot read input: ${error.message}`];
  }
  console.log(problems.length ? problems.join('\n') : 'ok');
  process.exit(problems.length ? 1 : 0);
}
