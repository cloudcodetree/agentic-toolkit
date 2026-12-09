import type { Capabilities } from '@shared/host';

export const capabilities: Capabilities = {
  touch: typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(pointer: coarse)').matches,
  resizableWindow: true,
  localFiles: false,
};
