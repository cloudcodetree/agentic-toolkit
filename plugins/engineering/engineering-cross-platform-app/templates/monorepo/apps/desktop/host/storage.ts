// The desktop's storage. Every app has a host/storage.ts with these exports (xplat-structure twins).
// Placeholder: replace the map with the desktop shell's file API, in the app's own data folder,
// named after the environment's id so dev, beta and prod never share saved data. Write to a
// temporary file and rename it over the old one; on Windows retry the open and the rename briefly,
// because a reader holding the file makes either fail.
const memory = new Map<string, string>();

export async function readText(key: string): Promise<string | null> {
  return memory.get(key) ?? null;
}

export async function writeText(key: string, value: string): Promise<void> {
  memory.set(key, value);
}
