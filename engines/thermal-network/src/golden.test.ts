import { readFileSync } from 'node:fs';
import { type GoldenFile, checkGolden } from '@simengr/verify/conformance';
import { describe, expect, it } from 'vitest';
import { thermalNetwork } from './thermal-network.js';

const golden = JSON.parse(
  readFileSync(new URL('../golden/thermal-network.json', import.meta.url), 'utf8'),
) as GoldenFile;

describe('Thermal Network: golden traces', () => {
  it(
    'reproduces every trace recorded from thermo-explore before the move, bit for bit',
    { timeout: 120_000 },
    () => {
      expect(golden.source).toBe(
        'jarojune/thermo-explore@d6d551c104f470b5ade3abf26f71a1175aaa7c39',
      );
      expect(checkGolden(thermalNetwork, golden)).toEqual([]);
    },
  );
});
