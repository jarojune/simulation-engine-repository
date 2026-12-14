import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The JSON report ships in the package (verification/) and feeds thermo-explore's
    // Verified panels (P1-D5).
    reporters: ['default', 'json'],
    outputFile: { json: 'verification/vitest-particle-lab.json' },
    include: ['src/**/*.test.ts'],
    // SIMENGR_SEEDS=random draws one base seed for the run (P3-D7).
    globalSetup: ['@simengr/verify/seed-setup'],
    // Tests that average several long runs (thermal walls, barometric, diffusion) take up to
    // 11 s alone, and twice that on a busy machine, past Vitest's 5 s default. Piston Lab sets
    // a longer limit in its test file, for its slowest claims.
    testTimeout: 60_000,
  },
});
