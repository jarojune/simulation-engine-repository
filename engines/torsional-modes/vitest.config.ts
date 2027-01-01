import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The JSON report feeds verification/verification.json, which ships in the package (P1-D5).
    reporters: ['default', 'json'],
    outputFile: { json: 'verification/vitest-torsional-modes.json' },
    include: ['src/**/*.test.ts'],
    // The limit guards against hangs, not speed: every engine's tests run at once in CI.
    testTimeout: 30_000,
    // SIMENGR_SEEDS=random draws one base seed for the run (P3-D7).
    globalSetup: ['@simengr/verify/seed-setup'],
  },
});
