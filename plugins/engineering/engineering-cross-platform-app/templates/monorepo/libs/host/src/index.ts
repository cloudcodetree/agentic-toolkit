// The contracts every app's host implements and the shared code consumes. A platform difference
// is a file with the same name in each app's host/ folder, never a branch on the platform's name.

/** What this build can do. A screen asks a flag, never which platform it runs on. */
export interface Capabilities {
  /** The pointer is a finger: hit areas grow, hover never carries meaning. */
  touch: boolean;
  /** A window the person can resize, so layouts must flow. */
  resizableWindow: boolean;
  /** Files can be picked from and saved to the device's own folders. */
  localFiles: boolean;
}

/** Durable key-value text, as each platform keeps it. */
export interface Storage {
  readText(key: string): Promise<string | null>;
  writeText(key: string, value: string): Promise<void>;
}

/** Everything the shared code is handed by the app that runs it. */
export interface Host {
  capabilities: Capabilities;
  storage: Storage;
  environment: string;
}
