// The desktop shell: compose the host and hand it to the shared code. The shell (a webview shell
// such as Electron or Tauri, or a native window around the web export) is the project's choice;
// point its bundler's `@platform/*` alias at ../host (config/platform-alias.cjs).
import type { Host } from '@shared/host';
import { capabilities } from '../host/capabilities';
import { readText, writeText } from '../host/storage';

export const host: Host = {
  capabilities,
  storage: { readText, writeText },
  environment: 'dev',
};
