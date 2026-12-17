import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The JSON report ships in the package (verification/) and feeds thermo-explore's
    // Verified panels (P1-D5).
    reporters: ['default', 'json'],
    outputFile: { json: 'verification/vitest-quanta-exchange.json' },
    include: ['src/**/*.test.ts'],
    // The reservoir-boltzmann claim takes 1.3 s alone, but 5.3 s in CI while every engine's
    // tests run at once, past Vitest's default of 5 s (main at 35f3d36, 2026-12-17). The limit
    // guards against hangs, not speed, as in Heat Grid and Particle Lab.
    testTimeout: 30_000,
    // SIMENGR_SEEDS=random draws one base seed for the run (P3-D7).
    globalSetup: ['@simengr/verify/seed-setup'],
  },
});
