import { describe, expect, it } from 'vitest';
import { EngineDriver } from './driver.js';
import { walkers } from './fixtures/walkers.js';
import type { FromWorker, ToWorker } from './protocol.js';
import { type WorkerScope, serveEngines } from './serve.js';

class FakeScope implements WorkerScope {
  onmessage: ((event: { data: ToWorker }) => void) | null = null;
  readonly posted: [FromWorker, ArrayBuffer[]][] = [];
  postMessage(message: FromWorker, transfer: ArrayBuffer[]): void {
    this.posted.push([message, transfer]);
  }
  send(data: ToWorker): void {
    this.onmessage!({ data });
  }
}

describe('serveEngines', () => {
  it('answers SimHost’s messages with the engines it serves', () => {
    const scope = new FakeScope();
    serveEngines({ walkers }, scope);
    scope.send({ type: 'init', engine: 'walkers', params: { N: 30 }, seed: 3 });
    scope.send({ type: 'inputs', inputs: { bias: 0.1 } });
    scope.send({ type: 'tick', steps: 20, snapshot: true, sentAt: 7 });
    const [[msg, transfer]] = scope.posted as [
      [Extract<FromWorker, { type: 'frame' }>, ArrayBuffer[]],
    ];
    expect(msg.sentAt).toBe(7);
    const ref = new EngineDriver(walkers, { N: 30 }, 3);
    ref.setInputs({ bias: 0.1 });
    expect(msg.frame.obs).toEqual(ref.tick(20).obs);
    expect(transfer).toEqual([msg.frame.snapshot!.buffer]);
  });

  it('refuses an engine filed under another id', () => {
    expect(() => serveEngines({ 'particle-lab': walkers }, new FakeScope())).toThrow(
      'serveEngines: the engine under "particle-lab" has id "walkers"',
    );
  });

  it('reports a command before init, and a bad command, without stopping', () => {
    const scope = new FakeScope();
    serveEngines({ walkers }, scope);
    scope.send({ type: 'tick', steps: 1, snapshot: false, sentAt: 0 });
    scope.send({ type: 'init', engine: 'walkers', params: {}, seed: 1 });
    scope.send({ type: 'inputs', inputs: { nope: 1 } });
    scope.send({ type: 'tick', steps: 1, snapshot: false, sentAt: 0 });
    expect(scope.posted.map(([m]) => m.type)).toEqual(['error', 'error', 'frame']);
    expect(scope.posted[0]![0]).toEqual({
      type: 'error',
      message: 'Engine worker received a command before init',
    });
  });
});
