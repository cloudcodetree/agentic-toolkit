// The phone's storage. Every app has a host/storage.ts with these exports (xplat-structure twins).
// Placeholder: replace the map with the mobile shell's file or key-value module. Write to a
// temporary file and rename it over the old one, so a crash mid-write never leaves half a save.
const memory = new Map<string, string>();

export async function readText(key: string): Promise<string | null> {
  return memory.get(key) ?? null;
}

export async function writeText(key: string, value: string): Promise<void> {
  memory.set(key, value);
}
