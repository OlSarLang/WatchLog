import { registerSW } from 'virtual:pwa-register';

/**
 * App updates. The service worker checks for a new version whenever the app loads and, when it
 * finds one, installs it and reloads the page by itself. "Check for updates" just asks right now.
 */
let registration: ServiceWorkerRegistration | undefined;

export function initUpdates() {
  registerSW({
    immediate: true,
    onRegisteredSW(_url, reg) {
      registration = reg;
    },
  });
}

export type UpdateResult = 'updating' | 'latest' | 'unavailable';

export async function checkForUpdate(): Promise<UpdateResult> {
  const reg = registration;
  if (!reg) return 'unavailable'; // e.g. the local dev server, which has no offline/update support
  const found = new Promise<boolean>((resolve) => {
    reg.addEventListener('updatefound', () => resolve(true), { once: true });
    setTimeout(() => resolve(false), 4000);
  });
  await reg.update();
  if (reg.installing || reg.waiting) return 'updating';
  return (await found) ? 'updating' : 'latest';
}
