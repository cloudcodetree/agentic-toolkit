// The mobile shell: compose the host and hand it to the shared code. The native shell (React
// Native with Expo, Capacitor or another) is the project's choice; point its bundler's
// `@platform/*` alias at ../host (config/platform-alias.cjs has a Metro helper).
import type { Host } from '@shared/host';
import { capabilities } from '../host/capabilities';
import { readText, writeText } from '../host/storage';

export const host: Host = {
  capabilities,
  storage: { readText, writeText },
  environment: 'dev',
};
