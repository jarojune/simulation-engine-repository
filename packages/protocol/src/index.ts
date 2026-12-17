/**
 * @simengr/protocol: the `simengr` command and its JSON protocol (docs/protocol.md;
 * docs/phase-4-plan.md, P4-D4 to P4-D6). Node only (ADR 0026): it reads stdio and runs sweeps in
 * `worker_threads`. The server itself, `ProtocolServer`, takes a line and returns a line, so a
 * Node program can also host the protocol over its own transport.
 */

export * from './engines.js';
export * from './server.js';
export * from './sweep.js';
