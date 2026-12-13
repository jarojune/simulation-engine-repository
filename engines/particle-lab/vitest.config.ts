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
    // The kinetic-theory and thermal-wall tests take 2–4 s on a CI runner, and up to
    // 6 s when the golden-trace test runs beside them, past Vitest's 5 s default.
    // Piston Lab sets the same limit in its test file.
    testTimeout: 30_000,
  },
});
