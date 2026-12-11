import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The JSON report ships in the package (verification/) and feeds thermo-explore's
    // Verified panels (P1-D5).
    reporters: ['default', 'json'],
    outputFile: { json: 'verification/vitest-equations.json' },
    include: ['src/**/*.test.ts'],
    // Scaffold only: remove once this package's tests arrive (phase 1, steps 2–4).
    passWithNoTests: true,
  },
});
