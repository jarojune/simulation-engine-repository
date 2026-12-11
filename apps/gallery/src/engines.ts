/**
 * The engines the gallery shows: one line per engine package. Everything else on a page comes
 * from the package itself (page.ts). A test checks that every package in engines/ is listed.
 */

import * as heatGrid from '@simengr/heat-grid';
import * as thermalNetwork from '@simengr/thermal-network';

export const ENGINE_PACKAGES: readonly {
  readonly packageName: string;
  readonly module: Readonly<Record<string, unknown>>;
}[] = [
  { packageName: '@simengr/heat-grid', module: heatGrid },
  { packageName: '@simengr/thermal-network', module: thermalNetwork },
];
