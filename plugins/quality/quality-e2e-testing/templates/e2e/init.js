// Runs in the page before the app's own scripts, in every scenario and the canary.
// window.__e2e holds { scenario, size, target, flags, canary }; `flags` comes from the scenario file.
// Put fake signed-in state here, where the app keeps it, so no scenario signs in through a real
// third party. Give any expiry a date far ahead, so the app never asks for a refresh.
(() => {
  const { flags = {} } = window.__e2e ?? {};

  // Example, for an app that keeps its session in localStorage:
  // localStorage.setItem('session', JSON.stringify({ user: 'e2e', expires: Date.now() + 30 * 24 * 3600 * 1000 }));

  // "flags": { "linksFail": true } makes every window.open throw, to test the app's error path.
  if (flags.linksFail) {
    window.open = () => { throw new Error('No browser to open links in (linksFail)'); };
  }
})();
