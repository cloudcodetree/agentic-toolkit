// The web shell: compose the host and hand it to the shared code. The UI framework and bundler are
// the project's choice; point its `@platform/*` alias at ../host (config/platform-alias.cjs).
import type { Host } from '@shared/host';
import { capabilities } from '../host/capabilities';
import { readText, writeText } from '../host/storage';

export const host: Host = {
  capabilities,
  storage: { readText, writeText },
  environment: 'dev',
};
