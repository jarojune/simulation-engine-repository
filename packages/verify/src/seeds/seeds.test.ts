import { afterEach, describe, expect, it, vi } from 'vitest';
import setup from './global-setup.js';
import { deriveSeed, seedMode, testSeed } from './seeds.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

const random = (base: string) => {
  vi.stubEnv('SIMENGR_SEEDS', 'random');
  vi.stubEnv('SIMENGR_SEED_BASE', base);
};

describe('seedMode', () => {
  it('is fixed unless SIMENGR_SEEDS is random', () => {
    expect(seedMode({})).toEqual({ mode: 'fixed' });
    expect(seedMode({ SIMENGR_SEEDS: 'fixed' })).toEqual({ mode: 'fixed' });
    expect(seedMode({ SIMENGR_SEEDS: 'random', SIMENGR_SEED_BASE: '4294967295' })).toEqual({
      mode: 'random',
      base: 4294967295,
    });
  });

  it('rejects what it would otherwise ignore or misread', () => {
    expect(() => seedMode({ SIMENGR_SEEDS: 'rand' })).toThrow(/SIMENGR_SEEDS is "rand"/);
    expect(() => seedMode({ SIMENGR_SEED_BASE: '5' })).toThrow(/the base would be ignored/);
    expect(() => seedMode({ SIMENGR_SEEDS: 'random' })).toThrow(/no SIMENGR_SEED_BASE/);
    for (const base of ['-1', '1.5', '4294967296', '0x10', '012', ' 3'])
      expect(() => seedMode({ SIMENGR_SEEDS: 'random', SIMENGR_SEED_BASE: base })).toThrow(
        /not an integer from 0 to 4294967295/,
      );
  });
});

describe('deriveSeed', () => {
  it('derives seeds as the step 0 sweep did', () => {
    // Values from tools/phase3-seed-sweep.ts's mix().
    expect(deriveSeed(1, 'a test', 5)).toBe(4201930629);
    expect(deriveSeed(4000000000, 'gas > speeds', 0)).toBe(202077470);
  });
});

describe('testSeed', () => {
  it('is the seed itself by default', () => {
    expect(testSeed(5)).toBe(5);
    expect(testSeed(0)).toBe(0);
  });

  it('with random seeds, derives one from the base, the test name and the seed', () => {
    random('123');
    const name = expect.getState().currentTestName!;
    expect(name).toBe(
      'testSeed > with random seeds, derives one from the base, the test name and the seed',
    );
    expect(testSeed(5)).toBe(deriveSeed(123, name, 5));
    expect(testSeed(5)).toBe(testSeed(5));
    const seeds = new Set([testSeed(5), testSeed(6), testSeed(5, 'another test')]);
    expect(seeds.size).toBe(3);
    random('124');
    expect(testSeed(5)).not.toBe(deriveSeed(123, name, 5));
  });

  it('rejects a seed that is not a 32-bit unsigned integer', () => {
    for (const n of [-1, 1.5, 2 ** 32, Number.NaN])
      expect(() => testSeed(n)).toThrow(/a seed is an integer from 0 to 4294967295/);
  });
});

describe('the global setup', () => {
  it('draws a base for a random run that has none, and prints it', () => {
    vi.stubEnv('SIMENGR_SEEDS', 'random');
    vi.stubEnv('SIMENGR_SEED_BASE', '');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    setup();
    const base = process.env.SIMENGR_SEED_BASE!;
    expect(base).toMatch(/^\d+$/);
    expect(log).toHaveBeenCalledWith(expect.stringContaining(`SIMENGR_SEED_BASE=${base}`));
    log.mockRestore();
  });

  it('keeps a base it is given, and does nothing for fixed seeds', () => {
    random('77');
    setup();
    expect(process.env.SIMENGR_SEED_BASE).toBe('77');
    vi.unstubAllEnvs();
    vi.stubEnv('SIMENGR_SEEDS', '');
    vi.stubEnv('SIMENGR_SEED_BASE', '');
    setup();
    expect(process.env.SIMENGR_SEED_BASE).toBe('');
  });

  it('fails once, up front, on a bad setting', () => {
    random('x');
    expect(() => setup()).toThrow(/SIMENGR_SEED_BASE is "x"/);
  });
});
