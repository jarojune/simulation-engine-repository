import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests against the built gallery (P3-D11): run `pnpm build` first. The preview
 * server serves `dist/` as a static host would.
 */
const PORT = 4331;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // `--ignore-lock` keeps the server in the foreground, where Playwright can manage it;
    // without it, Astro may start a background server and exit.
    command: `pnpm exec astro preview --port ${PORT} --ignore-lock`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
