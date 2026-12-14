# @simengr/gallery

**Live at [simengr-gallery.pages.dev](https://simengr-gallery.pages.dev):**
[Heat Grid](https://simengr-gallery.pages.dev/heat-grid/),
[Thermal Network](https://simengr-gallery.pages.dev/thermal-network/),
[Quanta Exchange](https://simengr-gallery.pages.dev/quanta-exchange/),
[Monte Carlo spins](https://simengr-gallery.pages.dev/monte-carlo/),
[Particle Lab](https://simengr-gallery.pages.dev/particle-lab/) and
[Piston Lab](https://simengr-gallery.pages.dev/piston-lab/). The last four are not yet on npm;
their pages say so.

The engine gallery: a static site with one page per engine, generated from its manifest,
its `verification/verification.json`, `CHANGELOG.md`, golden traces and the shared
bibliography ([ADR 0014](../../docs/adr/0014-gallery.md)). Private: it is deployed, not
published.

- `src/engines.ts`: the engine packages, one line each. Nothing else is per engine.
- `src/page.ts`: turns an engine package into a page, or fails with every problem it found.
- `src/pages/[engine].astro`: the one page template.

```bash
pnpm test                               # the engines' tests write verification.json
pnpm --filter @simengr/gallery dev      # or build, then preview
```

Deployment: CI deploys `main` to the site above, and every other branch to a preview of its
own ([`docs/deploy.md`](../../docs/deploy.md)).
