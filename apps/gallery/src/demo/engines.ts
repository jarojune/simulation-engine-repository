/**
 * The engines the live demos run, by id: the same packages as ../engines.ts, which the
 * build reads for the pages. A test checks the two lists agree.
 */

import { beam } from '@simengr/beam';
import { driveline } from '@simengr/driveline';
import { heatGrid } from '@simengr/heat-grid';
import { monteCarlo } from '@simengr/monte-carlo';
import { particleLab } from '@simengr/particle-lab';
import { pipeNetwork } from '@simengr/pipe-network';
import { pistonLab } from '@simengr/piston-lab';
import { quantaExchange } from '@simengr/quanta-exchange';
import { thermalNetwork } from '@simengr/thermal-network';
import { torsionalModes } from '@simengr/torsional-modes';
import { vibrationLab } from '@simengr/vibration-lab';
import type { DemoEngine } from './spec.ts';

export const ENGINES: Readonly<Record<string, DemoEngine>> = {
  [heatGrid.id]: heatGrid,
  [thermalNetwork.id]: thermalNetwork,
  [quantaExchange.id]: quantaExchange,
  [monteCarlo.id]: monteCarlo,
  [particleLab.id]: particleLab,
  [pistonLab.id]: pistonLab,
  [vibrationLab.id]: vibrationLab,
  [pipeNetwork.id]: pipeNetwork,
  [driveline.id]: driveline,
  [beam.id]: beam,
  [torsionalModes.id]: torsionalModes,
};
