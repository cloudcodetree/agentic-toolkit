// A headed run on macOS keeps the user's focus. macOS gives focus to every new window, and a new
// page opens one per scenario. Chromium's Target.createTarget takes `background`, which opens the
// window behind the app in front while it is still driven. The browser's own launch still comes
// to the front once, so the first page hands focus back to the app that was in front before.
import { execFileSync } from 'node:child_process';

/** Windows open behind only on a headed run on a Mac outside CI. */
export const behindWanted = (env = process.env, platform = process.platform, headless = false) =>
  platform === 'darwin' && !env.CI && !headless;

const TEST_BROWSER = /Chrome_for_Testing|Chromium/;

/** The app behind the test browser in `lsappinfo visibleProcessList` output (front to back), as
 *  its ASN: the one the launch took focus from. Null when the test browser is not in front. */
export function appBehind(list) {
  const apps = [...list.matchAll(/(ASN:0x[0-9a-f]+-0x[0-9a-f]+)-"([^"]*)"/g)].map(([, asn, name]) => ({ asn, name }));
  if (!apps.length || !TEST_BROWSER.test(apps[0].name)) return null;
  return apps.find(app => !TEST_BROWSER.test(app.name))?.asn ?? null;
}

let handedBack = false;
/** Once a run: the app the launch took focus from goes back in front. Never fails a run. */
function handFocusBack() {
  if (handedBack) return;
  handedBack = true;
  try {
    const asn = appBehind(execFileSync('lsappinfo', ['visibleProcessList'], { encoding: 'utf8' }));
    if (!asn) return;
    const id = execFileSync('lsappinfo', ['info', '-only', 'bundleid', asn], { encoding: 'utf8' }).match(/="([^"]+)"/)?.[1];
    if (id) execFileSync('open', ['-b', id]);
  } catch { /* lsappinfo or open missing: focus stays where the launch put it */ }
}

/** browser.newContext, with the id Chromium knows the context by, or null when not wanted. */
export async function newContextWithId(browser, options, wanted) {
  if (!wanted) return { context: await browser.newContext(options), id: null };
  const cdp = await browser.newBrowserCDPSession();
  try {
    const known = new Set((await cdp.send('Target.getBrowserContexts')).browserContextIds);
    const context = await browser.newContext(options);
    const id = (await cdp.send('Target.getBrowserContexts')).browserContextIds.find(c => !known.has(c)) ?? null;
    return { context, id };
  } finally { await cdp.detach(); }
}

/** The context's page, its window opened behind when the context's id is known. Init scripts,
 *  video and tracing apply to it as to any page of the context. */
export async function newPageBehind(browser, context, id) {
  if (!id) return context.newPage();
  handFocusBack();
  const cdp = await browser.newBrowserCDPSession();
  try {
    const waiting = context.waitForEvent('page');
    await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId: id, background: true });
    return await waiting;
  } finally { await cdp.detach(); }
}
