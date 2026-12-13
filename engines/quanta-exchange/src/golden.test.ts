import { readFileSync } from 'node:fs';
import { type GoldenFile, checkGolden } from '@simengr/verify/conformance';
import { describe, expect, it } from 'vitest';
import { quantaExchange } from './quanta-exchange.js';

const golden = JSON.parse(
  readFileSync(new URL('../golden/quanta-exchange.json', import.meta.url), 'utf8'),
) as GoldenFile;

describe('Quanta Exchange: golden traces', () => {
  it(
    'reproduces every trace recorded from thermo-explore before the move, bit for bit',
    { timeout: 300_000 },
    () => {
      expect(golden.source).toBe(
        'jarojune/thermo-explore@4dedd6c1c75c4b9faed997da6634cddcd248bac8',
      );
      expect(checkGolden(quantaExchange, golden)).toEqual([]);
    },
  );
});
