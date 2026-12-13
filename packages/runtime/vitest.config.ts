import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The JSON report ships in the package (verification/), like the other packages'.
    reporters: ['default', 'json'],
    outputFile: { json: 'verification/vitest-runtime.json' },
    include: ['src/**/*.test.ts'],
  },
});
