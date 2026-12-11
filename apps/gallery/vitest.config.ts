import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // The snippet test type-checks generated code with the TypeScript compiler.
    testTimeout: 60_000,
  },
});
