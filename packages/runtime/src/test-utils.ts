/** Test doubles for SimHost: a manual animation-frame scheduler and an in-process worker. */

import {
  createWorkerEndpoint,
  type EngineRegistry,
  type FromWorker,
  type ToWorker,
} from './protocol.js';
import type { Scheduler, WorkerLike } from './sim-host.js';

export class ManualScheduler implements Scheduler {
  private queue = new Map<number, (t: number) => void>();
  private nextId = 1;
  time = 0;

  request(cb: (t: number) => void): number {
    const id = this.nextId++;
    this.queue.set(id, cb);
    return id;
  }

  cancel(id: number): void {
    this.queue.delete(id);
  }

  get pending(): number {
    return this.queue.size;
  }

  /** Run one animation frame: every callback queued so far. */
  frame(): void {
    this.time += 16;
    const due = [...this.queue.values()];
    this.queue.clear();
    for (const cb of due) cb(this.time);
  }
}

/**
 * Runs the real worker endpoint in-process. Messages are structured-cloned with transfer,
 * like postMessage, and delivered only when `deliver()` is called, so tests control latency.
 */
export class InProcessWorker implements WorkerLike {
  onmessage: ((e: { data: FromWorker }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  terminated = false;
  readonly sent: ToWorker[] = [];
  private outbox: FromWorker[] = [];
  private inbox: ToWorker[] = [];
  private handle: (msg: ToWorker) => void;

  constructor(engines: EngineRegistry) {
    this.handle = createWorkerEndpoint(engines, (msg, transfer) => {
      this.outbox.push(structuredClone(msg, { transfer }));
    });
  }

  postMessage(msg: ToWorker): void {
    this.sent.push(msg);
    this.inbox.push(structuredClone(msg));
  }

  /** Let the worker process its inbox, then deliver its replies to the host. */
  deliver(): void {
    for (const m of this.inbox.splice(0)) this.handle(m);
    for (const m of this.outbox.splice(0)) this.onmessage?.({ data: m });
  }

  terminate(): void {
    this.terminated = true;
  }
}
