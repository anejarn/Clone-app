import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Next.js's request stores need the AsyncLocalStorage its server installs on globalThis; outside the server they are
 * inert. Installed first (setup file), so that tests/integration/rls-enforced.test.ts can run handlers inside a work
 * store, as the web server does.
 */
const g = globalThis as unknown as { AsyncLocalStorage?: typeof AsyncLocalStorage };
g.AsyncLocalStorage ??= AsyncLocalStorage;
