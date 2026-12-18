import { describe, expect, it } from 'vitest';
import { toleranceText } from './format.js';

describe('toleranceText', () => {
  it('says each ledger class in words', () => {
    expect(toleranceText({ class: 'rounding', bound: 1e-9 }, 'J')).toMatch(/^rounding error: /);
    expect(toleranceText({ class: 'order', order: 2, bound: 1e-3 }, 'J')).toMatch(/^order 2 /);
    expect(toleranceText({ class: 'solver', bound: 10, param: 'tol' }, 'm³/s')).toMatch(
      /^solver tolerance: \|residual\| ≤ 10 × tol when the solve stops$/,
    );
    expect(toleranceText({ class: 'solver', bound: 1e-6 }, 'm³/s')).toMatch(
      /^solver tolerance: \|residual\| ≤ .*m³\/s when the solve stops$/,
    );
  });
});
