#!/usr/bin/env node
// Reads a soak-sample.sh CSV: memory growth as a slope after warm-up, CPU percent from jiffy deltas,
// and threads and file descriptors that should stay flat. Exit 0 healthy, 1 a flag raised, 2 unusable input.
//   node soak-analyze.mjs <soak.csv> [--cores 8] [--max-growth 512] [--warmup 0.2] [--hz 100]
// --max-growth is KB per minute of PSS or native heap after warm-up; --warmup the share of samples ignored.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export function parseCsv(text) {
  const [head, ...lines] = text.trim().split('\n');
  const names = head.split(',').map((s) => s.trim());
  return lines.map((line) => Object.fromEntries(line.split(',').map((value, i) => [names[i], value.trim() === '' ? null : Number(value)])));
}

/** Least-squares slope of y over x. */
export function slope(xs, ys) {
  const n = xs.length;
  if (n < 3) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0) || 1;
  return xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / den;
}

const percentile = (values, p) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
};

/** The report: { lines, flags }. */
export function analyze(rows, { cores = 8, maxGrowth = 512, warmup = 0.2, hz = 100 } = {}) {
  const alive = rows.filter((r) => r.pss_kb !== null);
  const lines = [];
  const flags = [];
  const gaps = rows.length - alive.length;
  if (gaps) flags.push(`the app was not running in ${gaps} sample(s): a crash or a kill`);
  if (alive.length < 5) throw new Error(`only ${alive.length} usable samples; run longer or tick faster`);
  const steady = alive.slice(Math.floor(alive.length * warmup));
  const minutes = (steady.at(-1).t_s - steady[0].t_s) / 60;
  lines.push(`samples ${rows.length}, steady window ${minutes.toFixed(1)} min after ${Math.floor(alive.length * warmup)} warm-up samples`);
  for (const column of ['pss_kb', 'native_kb']) {
    const values = steady.filter((r) => r[column] !== null);
    if (values.length < 3) continue;
    const growth = slope(values.map((r) => r.t_s / 60), values.map((r) => r[column]));
    lines.push(`${column}: ${values[0][column]} to ${values.at(-1)[column]}, slope ${growth.toFixed(0)} KB/min`);
    if (growth > maxGrowth) flags.push(`${column} grows ${growth.toFixed(0)} KB/min after warm-up (limit ${maxGrowth})`);
  }
  for (const column of ['threads', 'fds']) {
    const sampled = steady.filter((r) => r[column] !== null);
    const values = sampled.map((r) => r[column]);
    if (values.length < 3) { lines.push(`${column}: not sampled`); continue; }
    const rise = slope(sampled.map((r) => r.t_s / 60), values);
    lines.push(`${column}: min ${Math.min(...values)}, max ${Math.max(...values)}, slope ${rise.toFixed(2)}/min`);
    if (values.at(-1) > values[0] && rise > 0.5) flags.push(`${column} climb from ${values[0]} to ${values.at(-1)}: a leak`);
  }
  const cpu = [];
  for (let i = 1; i < steady.length; i += 1) {
    const dt = steady[i].t_s - steady[i - 1].t_s;
    const dj = steady[i].jiffies - steady[i - 1].jiffies;
    if (dt > 0 && dj >= 0) cpu.push((dj / hz / dt) * 100);
  }
  if (cpu.length) {
    lines.push(`cpu (% of one core): p50 ${percentile(cpu, 0.5).toFixed(0)}, p95 ${percentile(cpu, 0.95).toFixed(0)}, max ${Math.max(...cpu).toFixed(0)}; of ${cores} cores: p50 ${(percentile(cpu, 0.5) / cores).toFixed(1)}`);
  }
  return { lines, flags };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name, fallback) => {
    const at = args.indexOf(`--${name}`);
    return at === -1 ? fallback : Number(args[at + 1]);
  };
  const file = args.find((arg, i) => !arg.startsWith('--') && !args[i - 1]?.startsWith('--'));
  try {
    if (!file) throw new Error('usage: soak-analyze.mjs <soak.csv> [--cores 8] [--max-growth 512] [--warmup 0.2] [--hz 100]');
    const { lines, flags } = analyze(parseCsv(readFileSync(file, 'utf8')), {
      cores: option('cores', 8), maxGrowth: option('max-growth', 512), warmup: option('warmup', 0.2), hz: option('hz', 100),
    });
    for (const line of lines) console.log(`[soak] ${line}`);
    for (const flag of flags) console.log(`[soak] FLAG ${flag}`);
    console.log(flags.length ? `[soak] ${flags.length} flag(s)` : '[soak] healthy: no growth, no leaks, no gaps');
    process.exit(flags.length ? 1 : 0);
  } catch (error) {
    console.error(`[soak] ${error.message}`);
    process.exit(2);
  }
}
