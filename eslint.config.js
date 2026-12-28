import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/** Math's functions that ECMAScript leaves approximated, so their last bits depend on the engine. */
const APPROXIMATED =
  'exp expm1 log log1p log2 log10 pow sin cos tan asin acos atan atan2 ' +
  'sinh cosh tanh asinh acosh atanh cbrt hypot';

const MATH_RANDOM = {
  object: 'Math',
  property: 'random',
  message: 'Use a seeded Rng from numerics/rng so results are reproducible.',
};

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
      'no-restricted-properties': ['error', MATH_RANDOM],
    },
  },
  {
    // The same bits in every JavaScript engine (P4-D1). `x ** 2` is safe: it always equals x * x
    // (docs/spikes/phase4-baseline). Tests may use Math as an independent check.
    files: [
      'packages/*/src/**/*.ts',
      'engines/*/src/**/*.ts',
      'tools/templates/engine/src/**/*.ts',
    ],
    // The other exception makes networks whose EPANET solutions are recorded with this file's
    // hash (engines/pipe-network/reference): change it only with a new recording.
    ignores: ['**/*.test.ts', 'engines/pipe-network/src/friction-cases.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        MATH_RANDOM,
        ...APPROXIMATED.split(' ').map((property) => ({
          object: 'Math',
          property,
          message:
            "Its last bits differ between JavaScript engines: use the kernel's exact maths (exact.exp, …).",
        })),
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'BinaryExpression[operator="**"]:not([right.value=2])',
          message:
            "Powers other than ** 2 differ between JavaScript engines: use the kernel's exact.pow.",
        },
        {
          selector: 'AssignmentExpression[operator="**="]',
          message: "Powers differ between JavaScript engines: use the kernel's exact.pow.",
        },
      ],
    },
  },
);
