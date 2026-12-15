// @ts-check
import { defineConfig } from 'astro/config';
import process from 'node:process';

// The production address, used for canonical links. A custom domain only needs this line (or
// SITE_URL at build time) changed; see docs/deploy.md.
const site = process.env.SITE_URL ?? 'https://simengr-gallery.pages.dev';

export default defineConfig({
  site,
  // Static pages, built in CI and deployed to Cloudflare Pages (P2-D8, ADR 0014).
  output: 'static',
  // The live demos' engine worker is a module worker (src/demo/worker.ts).
  vite: { worker: { format: 'es' } },
});
