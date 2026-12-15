import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/verification/**',
      // Astro's generated types and the gallery's generated snippets.
      '**/.astro/**',
      '**/.cache/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { module: 'writable', require: 'readonly', __dirname: 'readonly' },
    },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Every package and engine must stay pure: no DOM, no timers, no randomness that is not seeded.
    files: [
      'packages/*/src/**/*.ts',
      'engines/*/src/**/*.ts',
      'tools/templates/engine/src/**/*.ts',
    ],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'window', message: 'Packages must not touch the DOM.' },
        { name: 'document', message: 'Packages must not touch the DOM.' },
        { name: 'setTimeout', message: 'Packages must not schedule work.' },
        { name: 'setInterval', message: 'Packages must not schedule work.' },
        { name: 'requestAnimationFrame', message: 'Packages must not schedule work.' },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: 'Use a seeded Rng from numerics/rng so results are reproducible.',
        },
      ],
    },
  },
);
