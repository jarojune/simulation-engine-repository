/**
 * A tiny contract v1 engine, for testing `--engine <file>`: a counter that grows by `rate`
 * each step. It is not one of the six, so the CLI serves it only when told to load it.
 */

import type { Engine, ParamSchema } from '@simengr/kernel';

interface CounterParams extends Record<string, number> {
  rate: number;
}

const params: ParamSchema<CounterParams> = {
  rate: { key: 'rate', min: 0, max: 10, default: 1 },
};

export const counter: Engine<CounterParams, { n: number }> = {
  id: 'counter',
  title: 'Counter',
  params,
  init: () => ({ n: 0 }),
  timestep: () => 1,
  step: (s, p) => {
    s.n += p.rate;
  },
  observe: (s) => ({ n: s.n }),
};

/** Not an engine: the loader skips it. */
export const notAnEngine = { id: 'nothing' };
