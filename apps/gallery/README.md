# @simengr/gallery

**Live at [simengr-gallery.pages.dev](https://simengr-gallery.pages.dev):**
[Heat Grid](https://simengr-gallery.pages.dev/heat-grid/),
[Thermal Network](https://simengr-gallery.pages.dev/thermal-network/),
[Quanta Exchange](https://simengr-gallery.pages.dev/quanta-exchange/),
[Monte Carlo spins](https://simengr-gallery.pages.dev/monte-carlo/),
[Particle Lab](https://simengr-gallery.pages.dev/particle-lab/) and
[Piston Lab](https://simengr-gallery.pages.dev/piston-lab/).

The engine gallery: a static site with one page per engine, generated from its manifest,
its `verification/verification.json`, `CHANGELOG.md`, golden traces and the shared
bibliography ([ADR 0014](../../docs/adr/0014-gallery.md)). Private: it is deployed, not
published.

- `src/engines.ts`: the engine packages, one line each. Nothing else is per engine.
- `src/page.ts`: turns an engine package into a page, or fails with every problem it found.
- `src/pages/[engine].astro`: the one page template.
- `src/demo/`: the live demo on every page (P3-D11). `spec.ts` derives the controls, readouts,
  strip charts and grid pictures from the manifest; `demo.ts` draws them and drives the engine
  through `@simengr/runtime`'s `SimHost`; `network.ts` finds a network in a snapshot and lays it
  out, and `network-picture.ts` draws it; `span.ts` and `span-picture.ts` do the same for a beam and
  its mode shapes, and `campbell.ts` and `campbell-picture.ts` for a Campbell diagram; `worker.ts` is the one Web Worker, serving every
  engine.
  `run-link.ts` puts the demo's run record in its URL (`#run=`, raw DEFLATE in base64url) and
  reads one back from a link, a paste or a file (phase 4, step 6).
- `e2e/`: browser tests (Playwright, Chromium) against the built site: each engine's presets
  give the same frames and the same run records in a Web Worker as on the main thread, each
  record replays on the other, each page's demo runs, and its link replays its run.

```bash
pnpm test                               # the engines' tests write verification.json
pnpm --filter @simengr/gallery dev      # or build, then preview
pnpm build && pnpm test:browser         # the browser tests need the built site
```

The browser tests need Chromium for the pinned Playwright:
`pnpm --filter @simengr/gallery exec playwright install chromium`.

Deployment: CI deploys `main` to the site above, and every other branch to a preview of its
own ([`docs/deploy.md`](../../docs/deploy.md)).
