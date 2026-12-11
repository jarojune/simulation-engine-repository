/** Numerical differentiation. */

/**
 * Fourth-order central difference f'(x) ≈ [−f(x+2h) + 8f(x+h) − 8f(x−h) + f(x−2h)] / 12h.
 * The default step scales with |x| so the same call works for x ≈ 1e5 Pa and x ≈ 1e-3 m³.
 */
export function derivative(f: (x: number) => number, x: number, h?: number): number {
  const step = h ?? 1e-3 * Math.max(Math.abs(x), 1e-8);
  return (-f(x + 2 * step) + 8 * f(x + step) - 8 * f(x - step) + f(x - 2 * step)) / (12 * step);
}

/** Partial derivative of f with respect to argument `i`, holding the others fixed. */
export function partial(
  f: (args: number[]) => number,
  args: readonly number[],
  i: number,
  h?: number,
): number {
  return derivative(
    (xi) => {
      const a = args.slice();
      a[i] = xi;
      return f(a);
    },
    args[i]!,
    h,
  );
}
