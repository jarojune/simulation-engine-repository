#!/usr/bin/env node
/**
 * The `simengr` command (docs/protocol.md; docs/phase-4-plan.md, step 5).
 *
 *   simengr serve                  the protocol: JSON requests on stdin, replies on stdout
 *   simengr list [--json]          the engines served, or their full descriptions
 *   simengr replay <record>        replay a run record and compare every checkpoint
 *   simengr sweep <spec>           run a batch sweep, in parallel
 *
 * Every command takes `--engine <package or file>`, repeatable, to serve engines beside the
 * built-in ones (P4-D5). A file argument of `-` reads stdin.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { isEngineV2 } from '@simengr/kernel';
import { parseRunRecord, replay, sweepToCSV, sweepToJSON } from '@simengr/runtime';
import { loadEngines, resolveEngineModule } from './engines.js';
import { PROTOCOL_VERSION, ProtocolServer, toWire } from './server.js';
import { defaultJobs, parallelSweep, readSweepFile } from './sweep.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  name: string;
  version: string;
};

const USAGE = `simengr ${pkg.version}: run @simengr engines from any program (protocol ${PROTOCOL_VERSION})

Usage:
  simengr serve                        JSON requests on stdin, one per line; replies on stdout
  simengr list [--json]                the engines served, or their full descriptions as JSON
  simengr replay <record> [--json]     replay a run record; exit 1 if a checkpoint differs
  simengr sweep <spec> [--jobs <n>] [--csv] [--out <file>]
                                       run a batch sweep in parallel; JSON (default) or CSV
  simengr --version | --help

Options for every command:
  --engine <package or file>           also serve the engines this module exports (repeatable)

A <record> or <spec> of "-" is read from stdin. The protocol is in docs/protocol.md.
`;

/** Exit codes: 0 done, 1 a replay differed, 2 a usage or input error. */
class UsageError extends Error {}

interface Args {
  readonly command: string | undefined;
  readonly positional: string[];
  readonly engines: string[];
  readonly flags: Set<string>;
  readonly options: Map<string, string>;
}

const VALUE_OPTIONS = new Set(['--engine', '--jobs', '--out']);
const FLAGS = new Set(['--json', '--csv', '--help', '-h', '--version', '-v']);

function parseArgs(argv: readonly string[]): Args {
  const positional: string[] = [];
  const engines: string[] = [];
  const flags = new Set<string>();
  const options = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (VALUE_OPTIONS.has(a)) {
      const v = argv[++i];
      if (v === undefined) throw new UsageError(`${a} needs a value`);
      if (a === '--engine') engines.push(v);
      else options.set(a, v);
    } else if (FLAGS.has(a)) flags.add(a);
    else if (a.startsWith('--')) throw new UsageError(`Unknown option ${a}`);
    else positional.push(a);
  }
  return { command: positional.shift(), positional, engines, flags, options };
}

const readInput = (file: string) => readFileSync(file === '-' ? 0 : file, 'utf8');

function one(args: Args, what: string): string {
  if (args.positional.length !== 1)
    throw new UsageError(`simengr ${args.command} takes one ${what}`);
  return args.positional[0]!;
}

async function serve(server: ProtocolServer): Promise<void> {
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of lines) {
    if (line.trim() === '') continue;
    process.stdout.write(server.handleLine(line) + '\n');
  }
}

async function main(argv: readonly string[]): Promise<number> {
  const args = parseArgs(argv);
  if (args.flags.has('--version') || args.flags.has('-v')) {
    process.stdout.write(`${pkg.version}\n`);
    return 0;
  }
  if (args.flags.has('--help') || args.flags.has('-h') || !args.command) {
    process.stdout.write(USAGE);
    return args.command || args.flags.size ? 0 : 2;
  }
  const modules = args.engines.map((e) => resolveEngineModule(e));
  const engines = await loadEngines(modules);

  switch (args.command) {
    case 'serve': {
      if (args.positional.length) throw new UsageError('simengr serve takes no arguments');
      await serve(new ProtocolServer(engines, { name: pkg.name, version: pkg.version }));
      return 0;
    }
    case 'list': {
      if (args.positional.length) throw new UsageError('simengr list takes no arguments');
      if (args.flags.has('--json')) {
        // The same JSON as the protocol's `list` reply carries in its `result`.
        const server = new ProtocolServer(engines, { name: pkg.name, version: pkg.version });
        const reply = server.handle({ op: 'list' });
        if (!reply.ok) throw new Error(reply.error.message);
        process.stdout.write(toWire(reply.result) + '\n');
        return 0;
      }
      for (const e of Object.values(engines))
        process.stdout.write(`${e.id}\t${isEngineV2(e) ? e.manifest.version : '-'}\t${e.title}\n`);
      return 0;
    }
    case 'replay': {
      const record = parseRunRecord(readInput(one(args, 'run record')));
      const engine = engines[record.engine];
      if (!engine) throw new UsageError(`No engine "${record.engine}": pass --engine <package>`);
      const result = replay(engine, record);
      if (args.flags.has('--json')) {
        const { matched, compared, difference } = result;
        process.stdout.write(JSON.stringify({ matched, compared, difference }) + '\n');
      } else if (result.matched) {
        process.stdout.write(
          `Matched: ${record.engine} ${record.version}, ${result.compared} checkpoints over ${record.steps} steps, bit for bit.\n`,
        );
      } else {
        const d = result.difference!;
        process.stdout.write(
          d.key === null
            ? `Differs at step ${d.step}: one side has no checkpoint there.\n`
            : `Differs at step ${d.step}, observable ${d.key}: recorded ${String(d.recorded)}, replayed ${String(d.replayed)}.\n`,
        );
      }
      return result.matched ? 0 : 1;
    }
    case 'sweep': {
      let parsed: unknown;
      const text = readInput(one(args, 'sweep spec'));
      try {
        parsed = JSON.parse(text);
      } catch (e) {
        throw new UsageError(`The sweep spec is not JSON: ${(e as Error).message}`);
      }
      const { engine, spec } = readSweepFile(parsed);
      const jobsText = args.options.get('--jobs');
      const jobs = jobsText === undefined ? defaultJobs() : Number(jobsText);
      if (!Number.isInteger(jobs) || jobs < 1)
        throw new UsageError('--jobs must be a whole number, at least 1');
      const table = await parallelSweep(engines, engine, spec, { jobs, modules });
      const out = args.flags.has('--csv') ? sweepToCSV(table) : sweepToJSON(table) + '\n';
      const file = args.options.get('--out');
      if (file) writeFileSync(file, out);
      else process.stdout.write(out);
      return 0;
    }
    default:
      throw new UsageError(`Unknown command "${args.command}"`);
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (e: unknown) => {
    process.stderr.write(`simengr: ${e instanceof Error ? e.message : String(e)}\n`);
    if (e instanceof UsageError) process.stderr.write('Run simengr --help for usage.\n');
    process.exitCode = 2;
  },
);
