import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The JSON report ships in the package (verification/) and feeds thermo-explore's
    // Verified panels (P1-D5).
    reporters: ['default', 'json'],
    outputFile: { json: 'verification/vitest-verify.json' },
    include: ['src/**/*.test.ts'],
    // SIMENGR_SEEDS=random draws one base seed for the run (P3-D7).
    globalSetup: ['./src/seeds/global-setup.ts'],
  },
});
