import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The JSON report ships in the package (verification/), like the other packages'.
    reporters: ['default', 'json'],
    outputFile: { json: 'verification/vitest-runtime.json' },
    include: ['src/**/*.test.ts'],
    // The run record tests start a worker thread per preset; the limit guards against hangs.
    testTimeout: 30_000,
    // SIMENGR_SEEDS=random draws one base seed for the run (P3-D7).
    globalSetup: ['@simengr/verify/seed-setup'],
  },
});
