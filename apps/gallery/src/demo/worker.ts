/**
 * The gallery's engine worker (P3-D6, P3-D11): it serves every engine with a page, so one
 * worker module covers the site. SimHost on each page sends it `init` with its engine's id.
 */

import { serveEngines } from '@simengr/runtime';
import { ENGINES } from './engines.ts';

serveEngines(ENGINES);
