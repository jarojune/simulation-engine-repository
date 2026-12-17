import { readdirSync } from 'node:fs';

/** The worker module the gallery built: the one file Vite emitted for `demo/worker.ts`. */
export function builtWorker(): string {
  const dir = new URL('../dist/_astro/', import.meta.url);
  const files = readdirSync(dir).filter((f) => /^worker-[\w-]+\.js$/.test(f));
  if (files.length !== 1)
    throw new Error(`expected one built worker in dist/_astro, found ${files.length}: build first`);
  return `/_astro/${files[0]}`;
}
