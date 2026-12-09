// Serves the project's built web app, never its dev server: the run tests what ships. Any path
// that is not a file gets index.html, so a single-page app's routes load.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { loadConfig } from './config.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.map': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.webmanifest': 'application/manifest+json',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2', '.wav': 'audio/wav', '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.pdf': 'application/pdf',
};

/** Why `dist` may not be served, or null. `mark` is { file, build }: the build command writes that
 *  file into the export, so a run never serves another flavour of the build by mistake. */
export function refusal(dist, mark, buildHint = 'the build command') {
  if (!mark) return null;
  let found = null;
  try { found = JSON.parse(readFileSync(join(dist, mark.file), 'utf8')); } catch { /* no mark */ }
  if (!found) return `${dist} carries no build mark (${mark.file}): build it again with ${buildHint}`;
  if (found.build !== mark.build) return `${dist} holds the ${found.build} build, and this run needs the ${mark.build} build: ${buildHint}`;
  return null;
}

/** The file a request path names inside `root`, or null for anything outside it or not a file. */
export async function fileFor(root, pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return null; }
  const path = normalize(join(root, decoded));
  if (path !== root && !path.startsWith(root.endsWith(sep) ? root : root + sep)) return null;
  try { return (await stat(path)).isFile() ? path : null; } catch { return null; }
}

/** Starts the server and resolves once it listens. Rejects when the port is taken, because a
 *  server another session left there would serve the wrong build. */
export function startServer({ root, port, host = '127.0.0.1', buildHint = 'the build command' }) {
  const base = resolve(root);
  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    const path = (await fileFor(base, pathname)) ?? join(base, 'index.html');
    try {
      const body = await readFile(path);
      res.writeHead(200, { 'content-type': TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(`no build here: run ${buildHint} first`);
    }
  });
  return new Promise((done, fail) => {
    server.once('error', error => fail(error.code === 'EADDRINUSE'
      ? new Error(`port ${port} is in use, perhaps by another run: set E2E_PORT to a free port`)
      : error));
    server.listen(port, host, () => done(server));
  });
}

/** e2e-serve: serves the target's build on the configured port until stopped. */
export async function main(argv, env = process.env) {
  const config = loadConfig(undefined, env);
  const name = env.E2E_TARGET || 'local';
  const target = config.targets[name];
  if (!target?.serve) throw new Error(`target ${name} has no serve folder to serve`);
  const root = resolve(config.root, target.serve);
  const refused = refusal(root, config.buildMark, target.build);
  if (refused) throw new Error(refused);
  await startServer({ root, port: config.port, buildHint: target.build });
  console.log(`e2e-serve: ${root} on http://127.0.0.1:${config.port}`);
}
