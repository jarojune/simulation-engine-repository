# Deploying the gallery

The gallery (`apps/gallery`) is a static build hosted on **Cloudflare Pages**
([ADR 0014](adr/0014-gallery.md)). CI deploys it, as thermo-explore deploys its site: the
`deploy` job in `.github/workflows/ci.yml` runs after the `check` job has passed, and uploads
the exact build that was tested.

| Push to          | Goes to                                                 |
| ---------------- | ------------------------------------------------------- |
| `main`           | production: `https://simengr-gallery.pages.dev`         |
| any other branch | a preview: `https://<branch>.simengr-gallery.pages.dev` |

Slashes and other unusual characters in branch names become `-` in preview URLs. Each
deployment also gets a permanent URL of its own, which the job's summary and the GitHub
"Deployments" panel link to. If the `simengr-gallery.pages.dev` subdomain is already taken,
Cloudflare adds a suffix; the job reads the real URL from Wrangler's output.

## One-time setup

The deploy job skips itself, with a notice, until these two repository secrets exist.

1. **Create an API token** in the Cloudflare dashboard: _My Profile → API Tokens → Create
   Token → Create Custom Token_, with the single permission **Account → Cloudflare Pages →
   Edit**, limited to your account.
2. **Find your account ID** on the dashboard's _Workers & Pages_ overview, in the right-hand
   sidebar.
3. **Add both as GitHub Actions secrets** of this repository under _Settings → Secrets and
   variables → Actions → New repository secret_:
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
4. **Push any branch.** The first deploy creates the `simengr-gallery` Pages project, with
   `main` as its production branch.

Don't also connect the repository through Cloudflare's own Git integration. That would build
the site a second time, without the tests the pages are built from. Projects created by direct
upload, as this one is, cannot be switched to Git integration anyway.

## Building it yourself

The pages are built from each engine's `verification/verification.json`, which the engine's
tests write. Run the tests first:

```bash
pnpm test
pnpm --filter @simengr/gallery build
pnpm --filter @simengr/gallery preview
```

`pnpm --filter @simengr/gallery dev` serves it with live reload. A build that cannot generate
a page stops with the list of problems, such as a manifest without a required field.

## Site address and headers

- `site` in `apps/gallery/astro.config.mjs` is the production address, used for canonical
  links. For a custom domain, add it in the Pages project under _Custom domains_, then change
  `site` (or set `SITE_URL` in the build environment).
- `apps/gallery/public/_headers` caches hashed assets under `/_astro/` for a year and sets a
  few conservative security headers on every page.
- `404.html` is served, with status 404, for any path without a page.

## Deploying by hand

```bash
pnpm test && pnpm build
npx wrangler@4 pages deploy apps/gallery/dist --project-name=simengr-gallery --branch=my-branch
```

Run `npx wrangler login` first, or set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
