import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The JSON report ships in the package (verification/) and feeds thermo-explore's
    // Verified panels (P1-D5).
    reporters: ['default', 'json'],
    outputFile: { json: 'verification/vitest-equations.json' },
    include: ['src/**/*.test.ts'],
    // The limit guards against hangs, not speed: every package's tests run at once in CI.
    testTimeout: 30_000,
  },
});
