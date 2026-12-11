import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The JSON report ships in the package (verification/) and feeds thermo-explore's
    // Verified panels (P1-D5).
    reporters: ['default', 'json'],
    outputFile: { json: 'verification/vitest-thermal-network.json' },
    include: ['src/**/*.test.ts'],
  },
});
