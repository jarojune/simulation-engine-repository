/** Helpers for the CLI tests: run `simengr` from source in a Node child process, through tsx. */

import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
const cli = fileURLToPath(new URL('./cli.ts', import.meta.url));

/** The command line that runs the CLI from source. */
export const cliCommand = (args: readonly string[]): [string, string[]] => [
  process.execPath,
  ['--import', tsx, cli, ...args],
];

export interface CliResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** Run `simengr <args>` to the end, with `input` on stdin. */
export function simengr(args: readonly string[], input = ''): CliResult {
  const [cmd, argv] = cliCommand(args);
  const r = spawnSync(cmd, argv, { input, encoding: 'utf8', maxBuffer: 1 << 28 });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/**
 * `simengr serve` as a child process: `request` sends one line and resolves with the reply to
 * it, matched by `id`; `end` closes stdin and resolves with the exit code.
 */
export function serveProcess(args: readonly string[] = []) {
  const [cmd, argv] = cliCommand(['serve', ...args]);
  const child = spawn(cmd, argv, { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map<unknown, (reply: Record<string, unknown>) => void>();
  const lines: string[] = [];
  let buffer = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    buffer += chunk;
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      lines.push(line);
      const reply = JSON.parse(line) as Record<string, unknown>;
      const done = waiting.get(reply.id);
      if (done) {
        waiting.delete(reply.id);
        done(reply);
      }
    }
  });
  const exited = new Promise<number | null>((resolve) => child.on('exit', (code) => resolve(code)));
  return {
    /** Every line written to stdout so far. */
    lines,
    /** Send a request (which must carry a unique `id`) and wait for its reply. */
    request(req: Record<string, unknown>): Promise<Record<string, unknown>> {
      return new Promise((resolve) => {
        waiting.set(req.id, resolve);
        child.stdin.write(JSON.stringify(req) + '\n');
      });
    },
    /** Write a raw line. */
    write(line: string): void {
      child.stdin.write(line + '\n');
    },
    end(): Promise<number | null> {
      child.stdin.end();
      return exited;
    },
  };
}
