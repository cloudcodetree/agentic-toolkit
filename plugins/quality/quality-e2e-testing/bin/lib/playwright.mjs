// Playwright is the project's dependency, loaded from the project's own node_modules, so the
// plugin never pins a version and the project's browsers match its Playwright.
import { createRequire } from 'node:module';
import { join } from 'node:path';

export const PACKAGES = ['@playwright/test', 'playwright', 'playwright-core'];

export const INSTALL_HINT = 'Playwright is not installed in this project. Install it, then its browser:\n'
  + '  npm install --save-dev @playwright/test\n'
  + '  npx playwright install chromium';

/** The project's Playwright chromium launcher. Throws INSTALL_HINT when none of the packages is
 *  there. `root` is the folder that holds the project's package.json. */
export function loadChromium(root, req = createRequire(join(root, 'package.json'))) {
  for (const name of PACKAGES) {
    let mod;
    try { mod = req(name); } catch (error) {
      if (error.code === 'MODULE_NOT_FOUND' || error.code === 'ERR_MODULE_NOT_FOUND') continue;
      throw error;
    }
    if (mod?.chromium) return { chromium: mod.chromium, from: name };
  }
  throw new Error(INSTALL_HINT);
}

/** Whether a launch error means the browser itself was never downloaded. */
export const browserMissing = error => /Executable doesn't exist|playwright install/i.test(String(error?.message ?? error));
