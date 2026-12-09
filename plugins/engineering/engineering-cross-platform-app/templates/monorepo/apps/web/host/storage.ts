// The browser's storage. Every app has a host/storage.ts with these exports (xplat-structure twins).
// A second tab of the same app can write between this tab's read and write: when that matters,
// keep the text last read and refuse a write that finds anything else there.

export async function readText(key: string): Promise<string | null> {
  return globalThis.localStorage?.getItem(key) ?? null;
}

export async function writeText(key: string, value: string): Promise<void> {
  globalThis.localStorage?.setItem(key, value);
}
