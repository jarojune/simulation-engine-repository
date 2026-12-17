import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The JSON report ships in the package (verification/), like the other packages'.
    reporters: ['default', 'json'],
    outputFile: { json: 'verification/vitest-protocol.json' },
    include: ['src/**/*.test.ts'],
    // The CLI tests start Node child processes, which load TypeScript through tsx.
    testTimeout: 60_000,
    // SIMENGR_SEEDS=random draws one base seed for the run (P3-D7).
    globalSetup: ['@simengr/verify/seed-setup'],
  },
});
