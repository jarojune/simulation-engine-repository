/**
 * Layering rules (docs/phase-1-plan.md §1):
 *   kernel    → nothing
 *   equations → kernel (verify in tests only)
 *   verify    → kernel
 * No package has third-party or Node built-in runtime dependencies, and packages reach
 * each other only through their package names. The one exception is
 * @simengr/verify/conformance, which runs only in Node under Vitest: it may use Node built-ins
 * and vitest (ADR 0013).
 * @type {import('dependency-cruiser').IConfiguration}
 */
module.exports = {
  forbidden: [
    {
      name: 'kernel-depends-on-nothing',
      comment: '@simengr/kernel must not depend on any other package in this repository.',
      severity: 'error',
      from: { path: '^packages/kernel/' },
      to: { path: '^packages/(?!kernel/)' },
    },
    {
      name: 'equations-only-kernel',
      comment:
        '@simengr/equations depends only on the kernel. Its tests may also use @simengr/verify.',
      severity: 'error',
      from: { path: '^packages/equations/', pathNot: '\\.test\\.ts$' },
      to: { path: '^packages/(?!equations/|kernel/)' },
    },
    {
      name: 'equations-tests-only-kernel-and-verify',
      severity: 'error',
      from: { path: '^packages/equations/.+\\.test\\.ts$' },
      to: { path: '^packages/(?!equations/|kernel/|verify/)' },
    },
    {
      name: 'verify-only-kernel',
      comment: '@simengr/verify depends only on the kernel.',
      severity: 'error',
      from: { path: '^packages/verify/' },
      to: { path: '^packages/(?!verify/|kernel/)' },
    },
    {
      name: 'cross-package-by-name',
      comment:
        'Import another package by its name (@simengr/...), never by a relative path into its folder.',
      severity: 'error',
      from: { path: '^packages/([^/]+)/' },
      to: { path: '^packages/', pathNot: '^packages/$1/', dependencyTypes: ['local'] },
    },
    {
      name: 'no-runtime-deps',
      comment:
        'Package sources must not import third-party packages or Node built-ins, so they run unchanged in Node, a Web Worker or a browser. Tests may.',
      severity: 'error',
      from: {
        path: '^packages/[^/]+/src/',
        pathNot: ['\\.test\\.ts$', '^packages/verify/src/conformance/'],
      },
      to: {
        dependencyTypes: [
          'core',
          'npm',
          'npm-dev',
          'npm-optional',
          'npm-peer',
          'npm-no-pkg',
          'npm-unknown',
        ],
        pathNot: '^packages/',
      },
    },
    {
      name: 'conformance-only-node-and-vitest',
      comment:
        '@simengr/verify/conformance may use Node built-ins and vitest (a peer dependency), and no other third-party package (ADR 0013).',
      severity: 'error',
      from: { path: '^packages/verify/src/conformance/', pathNot: '\\.test\\.ts$' },
      to: {
        dependencyTypes: [
          'npm',
          'npm-dev',
          'npm-optional',
          'npm-peer',
          'npm-no-pkg',
          'npm-unknown',
        ],
        pathNot: ['^packages/', '(^|/)node_modules/vitest/'],
      },
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'not-to-unresolvable',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    // Not node_modules: excluding it would hide third-party imports from no-runtime-deps.
    exclude: { path: '^packages/[^/]+/(dist|verification)/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'default'],
      extensions: ['.ts', '.js', '.mjs'],
    },
  },
};
