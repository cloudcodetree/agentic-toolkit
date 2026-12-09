// `@platform/<name>` in shared code is the building app's own host/<name>.ts. Every bundler the
// project uses points the alias at the app's host folder; TypeScript does the same with each app's
// tsconfig "paths". xplat-structure twins keeps every app's host folder to the same files and exports,
// so a shared file that compiles for one app compiles for all.
const fs = require('node:fs');
const path = require('node:path');

const PREFIX = '@platform/';
const EXTENSIONS = ['.ts', '.tsx', '.js', '.mjs'];

/** The host file for `moduleName`, null when it is not a platform import. A missing file throws:
 *  a host file exists in every app, so falling back to another app's would hide the gap. */
function resolvePlatform(moduleName, hostDir, extensions = EXTENSIONS) {
  if (!moduleName.startsWith(PREFIX)) return null;
  const name = moduleName.slice(PREFIX.length);
  for (const extension of extensions) {
    const file = path.join(hostDir, `${name}${extension}`);
    if (fs.existsSync(file)) return file;
  }
  throw new Error(`${moduleName}: no ${name}${extensions[0]} in ${hostDir} (every host file exists in every app)`);
}

/** Metro, for a React Native or Expo app inside the workspace. `config` is the app's default
 *  Metro config. The workspace root is watched and its node_modules searched after the app's; the
 *  hierarchical lookup is off so a package resolves from one place only. */
function applyMetroWorkspace(config, { projectRoot, workspaceRoot, hostDir }) {
  config.watchFolders = [...new Set([...(config.watchFolders ?? []), workspaceRoot])];
  config.resolver = config.resolver ?? {};
  config.resolver.nodeModulesPaths = [path.join(projectRoot, 'node_modules'), path.join(workspaceRoot, 'node_modules')];
  config.resolver.disableHierarchicalLookup = true;
  const previous = config.resolver.resolveRequest;
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    const file = resolvePlatform(moduleName, hostDir);
    if (file) return { type: 'sourceFile', filePath: file };
    return (previous ?? context.resolveRequest)(context, moduleName, platform);
  };
  return config;
}

/** Vite, webpack or esbuild: one alias entry. Vite: `resolve.alias: [viteAlias(hostDir)]`. */
function viteAlias(hostDir) {
  return { find: /^@platform\/(.*)$/, replacement: `${hostDir}${path.sep}$1` };
}

module.exports = { PREFIX, resolvePlatform, applyMetroWorkspace, viteAlias };
