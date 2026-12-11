/**
 * Every engine page, built once per site build. A page that cannot be built throws, and the
 * build fails with the list of problems (page.ts).
 */

import { ENGINE_PACKAGES } from './engines.ts';
import { buildEnginePage, type EnginePage } from './page.ts';
import { readEngineSources } from './sources.ts';

let cached: EnginePage[] | undefined;

export function enginePages(): EnginePage[] {
  cached ??= ENGINE_PACKAGES.map(({ packageName, module }) =>
    buildEnginePage(readEngineSources(packageName, module)),
  );
  return cached;
}
