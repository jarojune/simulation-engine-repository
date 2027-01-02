/**
 * The engines the gallery shows: one line per engine package. Everything else on a page comes
 * from the package itself (page.ts). A test checks that every package in engines/ is listed.
 */

import * as beam from '@simengr/beam';
import * as driveline from '@simengr/driveline';
import * as heatGrid from '@simengr/heat-grid';
import * as monteCarlo from '@simengr/monte-carlo';
import * as particleLab from '@simengr/particle-lab';
import * as pipeNetwork from '@simengr/pipe-network';
import * as pistonLab from '@simengr/piston-lab';
import * as quantaExchange from '@simengr/quanta-exchange';
import * as thermalNetwork from '@simengr/thermal-network';
import * as torsionalModes from '@simengr/torsional-modes';
import * as vibrationLab from '@simengr/vibration-lab';

export const ENGINE_PACKAGES: readonly {
  readonly packageName: string;
  readonly module: Readonly<Record<string, unknown>>;
}[] = [
  { packageName: '@simengr/heat-grid', module: heatGrid },
  { packageName: '@simengr/thermal-network', module: thermalNetwork },
  { packageName: '@simengr/quanta-exchange', module: quantaExchange },
  { packageName: '@simengr/monte-carlo', module: monteCarlo },
  { packageName: '@simengr/particle-lab', module: particleLab },
  { packageName: '@simengr/piston-lab', module: pistonLab },
  { packageName: '@simengr/vibration-lab', module: vibrationLab },
  { packageName: '@simengr/pipe-network', module: pipeNetwork },
  { packageName: '@simengr/driveline', module: driveline },
  { packageName: '@simengr/beam', module: beam },
  { packageName: '@simengr/torsional-modes', module: torsionalModes },
];
