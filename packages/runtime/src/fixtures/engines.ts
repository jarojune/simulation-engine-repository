/** The six engines of this repository, by id, for the run record tests. */

import { heatGrid } from '@simengr/heat-grid';
import { monteCarlo } from '@simengr/monte-carlo';
import { particleLab } from '@simengr/particle-lab';
import { pistonLab } from '@simengr/piston-lab';
import { quantaExchange } from '@simengr/quanta-exchange';
import { thermalNetwork } from '@simengr/thermal-network';
import type { EngineRegistry } from '../protocol.js';

export const engines: EngineRegistry = {
  'heat-grid': heatGrid,
  'monte-carlo': monteCarlo,
  'particle-lab': particleLab,
  'piston-lab': pistonLab,
  'quanta-exchange': quantaExchange,
  'thermal-network': thermalNetwork,
};
